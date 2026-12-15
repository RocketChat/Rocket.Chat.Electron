import type { E2EESearchIndexEvent } from './types';
import { MUTATING_METHODS } from './workerProtocol';
import type {
  WorkerMethod,
  WorkerOpenArgs,
  WorkerRequest,
  WorkerResponse,
  WorkerOpenResult,
} from './workerProtocol';

// The design debounces snapshot writes by 30 s after the last change.
export const SAVE_DELAY_MS = 30_000;
// Under steady traffic (a backfill, a busy room) the debounce never ends, so
// a save also runs at most this long after the first unsaved change.
const SAVE_MAX_WAIT_MS = 60_000;

export type WorkerTransport = {
  postMessage(request: WorkerRequest): void;
  onMessage(listener: (response: WorkerResponse) => void): void;
  onExit(listener: (code: number) => void): void;
  kill(): void;
};

export class WorkerExitedError extends Error {
  constructor(code: number) {
    super(`E2EE search worker exited with code ${code}`);
    this.name = 'WorkerExitedError';
  }
}

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

type Queued = Pending & { method: WorkerMethod; args: unknown[] };

type HostOptions = {
  spawn: () => WorkerTransport;
  saveDelayMs?: number;
  saveMaxWaitMs?: number;
  onSaveError?: (indexId: string, error: unknown) => void;
};

export type SearchHost = {
  open(indexId: string, args: WorkerOpenArgs): Promise<unknown>;
  call(
    indexId: string,
    method: WorkerMethod,
    ...args: unknown[]
  ): Promise<unknown>;
  close(indexId: string): Promise<void>;
  // Closes the index and drops its unsaved changes. It waits for a running
  // save, so the caller can delete the folder after it.
  discard(indexId: string): Promise<void>;
  clear(indexId: string, onClosed?: () => Promise<void>): Promise<void>;
  onIndexEvent(
    indexId: string,
    listener: (event: E2EESearchIndexEvent) => void
  ): () => void;
  notifyIndexEvent(indexId: string, event: E2EESearchIndexEvent): void;
  indexIds(): string[];
  hasUnsavedChanges(): boolean;
  // Saves every changed index now. The app calls it before quit.
  flush(): Promise<void>;
  dispose(): Promise<void>;
};

// The host keeps its own copy of the index key to open the index again
// after a worker crash, and zeroes that copy when it drops the index. The
// caller keeps and zeroes its own key. The reopen must not reset the index
// again: the new key is already in `key.bin`, and a reset would delete what
// the index got since this open.
const ownCopyOf = (args: WorkerOpenArgs): WorkerOpenArgs => ({
  ...args,
  indexKey: { key: Buffer.from(args.indexKey.key), reset: false },
});

const zeroKeyOf = (args: WorkerOpenArgs | undefined): void => {
  args?.indexKey.key.fill(0);
};

// Runs in the main process. It starts the worker on the first call, and it
// starts a new worker after a crash: the next call opens each index again
// from its last snapshot. Changes after the last snapshot are lost, which is
// safe because the index is a cache that the web client fills again.
export const createSearchHost = ({
  spawn,
  saveDelayMs = SAVE_DELAY_MS,
  saveMaxWaitMs = SAVE_MAX_WAIT_MS,
  onSaveError,
}: HostOptions): SearchHost => {
  let worker: WorkerTransport | undefined;
  let nextId = 1;
  const pending = new Map<number, Pending>();
  // Each index has at most one call in the worker. The others wait here, so
  // a server that sends many calls cannot put the calls of another server
  // at the end of the worker's queue.
  const queued = new Map<string, Queued[]>();
  const busy = new Set<string>();
  const openArgs = new Map<string, WorkerOpenArgs>();
  const needsOpen = new Set<string>();
  const recovering = new Map<string, Promise<void>>();
  const dirty = new Set<string>();
  const dirtySince = new Map<string, number>();
  const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const saving = new Map<string, Promise<boolean>>();
  // The open and close calls of one index run in order. A reload closes the
  // old document's session while the new page opens the same index, and a
  // close that finishes after that open would drop the new session's index.
  const lifecycle = new Map<string, Promise<unknown>>();
  const listeners = new Map<
    string,
    Set<(event: E2EESearchIndexEvent) => void>
  >();
  const lostIndexes = new Set<string>();
  const notifyIndexEvent = (indexId: string, event: E2EESearchIndexEvent) => {
    if (event.type === 'lost') lostIndexes.add(indexId);
    for (const listener of listeners.get(indexId) ?? []) listener(event);
  };
  const checkOpenResult = (indexId: string, value: unknown) => {
    if ((value as WorkerOpenResult).indexLost) {
      notifyIndexEvent(indexId, { type: 'lost' });
    }
  };
  // A snapshot index lost every change after its last save, so each room
  // must be crawled again. The file store keeps every committed change.
  const resetAfterCrash = async (indexId: string, value: unknown) => {
    if ((value as WorkerOpenResult).store === 'file') return;
    await send(indexId, 'resetCheckpoints', []);
    scheduleSave(indexId);
  };

  const inOrder = <T>(indexId: string, task: () => Promise<T>): Promise<T> => {
    const next = (lifecycle.get(indexId) ?? Promise.resolve()).then(task, task);
    const tail = next.catch(() => undefined);
    lifecycle.set(indexId, tail);
    void tail.then(() => {
      if (lifecycle.get(indexId) === tail) lifecycle.delete(indexId);
    });
    return next;
  };

  const start = (): WorkerTransport => {
    if (worker) return worker;
    const current = spawn();
    worker = current;
    current.onMessage((response) => {
      const call = pending.get(response.id);
      if (!call) return;
      pending.delete(response.id);
      if (response.ok) {
        call.resolve(response.value);
        return;
      }
      const error = new Error(response.error.message);
      error.name = response.error.name;
      call.reject(error);
    });
    current.onExit((code) => {
      if (worker !== current) return;
      worker = undefined;
      for (const indexId of openArgs.keys()) {
        needsOpen.add(indexId);
        notifyIndexEvent(indexId, { type: 'lost' });
      }
      failAll(new WorkerExitedError(code));
    });
    return current;
  };

  // A waiting call skipped the reopen check, so a new worker must not get
  // it: it fails like the calls that were in the worker.
  const failAll = (error: Error) => {
    const failed = [...pending.values(), ...[...queued.values()].flat()];
    pending.clear();
    queued.clear();
    busy.clear();
    for (const call of failed) call.reject(error);
  };

  const post = (indexId: string, call: Queued) => {
    const id = nextId++;
    pending.set(id, call);
    start().postMessage({ id, indexId, method: call.method, args: call.args });
  };

  const postNext = (indexId: string) => {
    if (busy.has(indexId)) return;
    const queue = queued.get(indexId);
    const next = queue?.shift();
    if (!queue || !next) return;
    if (queue.length === 0) queued.delete(indexId);
    busy.add(indexId);
    const done = () => {
      busy.delete(indexId);
      postNext(indexId);
    };
    post(indexId, {
      ...next,
      resolve: (value) => {
        done();
        next.resolve(value);
      },
      reject: (error) => {
        done();
        next.reject(error);
      },
    });
  };

  const send = (
    indexId: string,
    method: WorkerMethod,
    args: unknown[]
  ): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const call: Queued = { method, args, resolve, reject };
      // Only the host starts a save, one at a time per index. The worker
      // waits for the disk during a save, so the calls of the same index
      // can run in that time, as they did before the queue.
      if (method === 'save') {
        post(indexId, call);
        return;
      }
      const queue = queued.get(indexId) ?? [];
      queue.push(call);
      queued.set(indexId, queue);
      postNext(indexId);
    });

  const cancelSave = (indexId: string) => {
    clearTimeout(saveTimers.get(indexId));
    saveTimers.delete(indexId);
  };

  const markClean = (indexId: string) => {
    dirty.delete(indexId);
    dirtySince.delete(indexId);
  };

  const markDirty = (indexId: string) => {
    if (!dirty.has(indexId)) dirtySince.set(indexId, Date.now());
    dirty.add(indexId);
  };

  // False when the save failed.
  const save = async (indexId: string): Promise<boolean> => {
    cancelSave(indexId);
    // One save of an index at a time: a second save waits for the first.
    for (let running = saving.get(indexId); running; ) {
      // eslint-disable-next-line no-await-in-loop -- waits for the save that runs now
      await running;
      running = saving.get(indexId);
    }
    if (!dirty.has(indexId)) return true;
    markClean(indexId);
    const running = call(indexId, 'save').then(
      () => true,
      (error) => {
        onSaveError?.(indexId, error);
        // The next scheduled save or the quit save tries again. A discarded
        // or closed index has nothing left to save.
        if (openArgs.has(indexId)) markDirty(indexId);
        return false;
      }
    );
    saving.set(indexId, running);
    try {
      return await running;
    } finally {
      if (saving.get(indexId) === running) saving.delete(indexId);
    }
  };

  const scheduleSave = (indexId: string) => {
    markDirty(indexId);
    const now = Date.now();
    const deadline = (dirtySince.get(indexId) ?? now) + saveMaxWaitMs;
    clearTimeout(saveTimers.get(indexId));
    saveTimers.set(
      indexId,
      setTimeout(
        () => {
          void save(indexId);
        },
        Math.max(0, Math.min(saveDelayMs, deadline - now))
      )
    );
  };

  async function call(
    indexId: string,
    method: WorkerMethod,
    ...args: unknown[]
  ): Promise<unknown> {
    if (needsOpen.has(indexId)) {
      let recovery = recovering.get(indexId);
      if (!recovery) {
        recovery = (async () => {
          const reopen = openArgs.get(indexId);
          if (reopen) {
            const value = await send(indexId, 'open', [reopen]);
            checkOpenResult(indexId, value);
            await resetAfterCrash(indexId, value);
          }
          needsOpen.delete(indexId);
        })();
        recovering.set(indexId, recovery);
      }
      try {
        await recovery;
      } finally {
        if (recovering.get(indexId) === recovery) recovering.delete(indexId);
      }
    }
    const value = await send(indexId, method, args);
    if (MUTATING_METHODS.has(method)) {
      scheduleSave(indexId);
      notifyIndexEvent(indexId, { type: 'changed' });
    }
    return value;
  }

  // A running save counts too: its index is clean in `dirty`, but its
  // changes are not on disk yet.
  const unsavedIndexIds = () => new Set([...dirty, ...saving.keys()]);

  const flush = async () => {
    await Promise.all([...unsavedIndexIds()].map(save));
  };

  return {
    open: (indexId, args) =>
      inOrder(indexId, async () => {
        const value = await send(indexId, 'open', [args]);
        checkOpenResult(indexId, value);
        if (needsOpen.has(indexId)) await resetAfterCrash(indexId, value);
        const previous = openArgs.get(indexId);
        openArgs.set(indexId, ownCopyOf(args));
        // A reopen that read the old copy was queued before this open, so
        // the worker already has it.
        zeroKeyOf(previous);
        needsOpen.delete(indexId);
        return value;
      }),

    call,

    close: (indexId) =>
      inOrder(indexId, async () => {
        // A call that was in flight can change the index while the save
        // runs, so save again until nothing is left to save.
        let saved: boolean;
        do {
          // eslint-disable-next-line no-await-in-loop -- saves the changes that came in during the last save
          saved = await save(indexId);
        } while (saved && dirty.has(indexId));
        // The index stays open with its changes, so the next close, the next
        // save or the quit save writes them.
        if (!saved) throw new Error('E2EE search index close was not saved');
        markClean(indexId);
        const args = openArgs.get(indexId);
        openArgs.delete(indexId);
        needsOpen.delete(indexId);
        try {
          if (worker) await send(indexId, 'close', []);
        } finally {
          // A reopen queued before the close was posted before it.
          zeroKeyOf(args);
          lostIndexes.delete(indexId);
        }
      }),

    // An open in flight would add the index back after the discard.
    discard: (indexId) =>
      inOrder(indexId, async () => {
        cancelSave(indexId);
        markClean(indexId);
        notifyIndexEvent(indexId, { type: 'lost' });
        const args = openArgs.get(indexId);
        openArgs.delete(indexId);
        needsOpen.delete(indexId);
        await saving.get(indexId);
        if (worker) await send(indexId, 'close', []).catch(() => undefined);
        zeroKeyOf(args);
      }),

    clear: (indexId, onClosed) =>
      inOrder(indexId, async () => {
        if (!openArgs.has(indexId)) {
          await onClosed?.();
          return;
        }
        await call(indexId, 'wipe');
        const saved = await save(indexId);
        notifyIndexEvent(indexId, { type: 'lost' });
        // The old snapshot is still on disk. The index stays unsaved, so the
        // next save or the quit save writes the wipe.
        if (!saved) throw new Error('E2EE search index clear was not saved');
      }),

    onIndexEvent(indexId, listener) {
      const callbacks = listeners.get(indexId) ?? new Set();
      callbacks.add(listener);
      listeners.set(indexId, callbacks);
      if (lostIndexes.has(indexId)) {
        queueMicrotask(() => {
          if (callbacks.has(listener)) listener({ type: 'lost' });
        });
      }
      return () => {
        callbacks.delete(listener);
        if (callbacks.size === 0) listeners.delete(indexId);
      };
    },

    notifyIndexEvent,

    indexIds: () => [...openArgs.keys()],

    hasUnsavedChanges: () => unsavedIndexIds().size > 0,

    flush,

    async dispose() {
      await flush();
      const current = worker;
      worker = undefined;
      current?.kill();
      failAll(new WorkerExitedError(0));
      listeners.clear();
      lostIndexes.clear();
    },
  };
};

// A quit waits at most `timeoutMs` for the last save. When the limit ends the
// wait first, the save is lost, and `onTimeout` runs so that the log shows it.
export const disposeBeforeQuit = (
  host: Pick<SearchHost, 'dispose'>,
  timeoutMs: number,
  onTimeout: () => void
): Promise<void> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      onTimeout();
      resolve();
    }, timeoutMs);
  });
  return Promise.race([host.dispose(), timeout]).finally(() =>
    clearTimeout(timer)
  );
};
