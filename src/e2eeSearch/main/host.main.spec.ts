import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createSearchHost,
  disposeBeforeQuit,
  SAVE_DELAY_MS,
  WorkerExitedError,
} from '../host';
import type { SearchHost, WorkerTransport } from '../host';
import { SNAPSHOT_FILE_NAME } from '../snapshotStore';
import type { E2EESearchDoc, E2EESearchHit } from '../types';
import type {
  WorkerOpenArgs,
  WorkerRequest,
  WorkerResponse,
} from '../workerProtocol';
import { createFakeWorkers } from './fakeWorkers';

const NEEDLE = 'zanzibarquokka';

const docs = (count: number): E2EESearchDoc[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `m${i}`,
    rid: 'r1',
    uid: 'u1',
    username: 'ana',
    ts: 1000 + i,
    updatedAt: 1000 + i,
    kind: 'text' as const,
    body: i === 42 ? `the ${NEEDLE} hides here` : `ordinary message ${i}`,
  }));

const searchIds = async (host: SearchHost, indexId: string) =>
  (
    (await host.call(indexId, 'search', { text: NEEDLE })) as E2EESearchHit[]
  ).map((hit) => hit.id);

describe('E2EE search host', () => {
  let dir: string;
  let openArgs: WorkerOpenArgs;
  const indexId = 'server-a/user-1';

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'e2ee-host-'));
    openArgs = {
      userId: 'user-1',
      dir,
      indexKey: { key: randomBytes(32), reset: false },
    };
  });

  afterEach(() => {
    jest.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it('opens, upserts 100 docs and finds the needle', async () => {
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });

    await expect(host.open(indexId, openArgs)).resolves.toEqual({
      schemaVersion: expect.any(Number),
      store: 'snapshot',
    });
    await host.call(indexId, 'upsert', docs(100));

    expect(await searchIds(host, indexId)).toEqual(['m42']);
    expect(workers.spawned).toHaveLength(1);
    await host.dispose();
  });

  it('a second open of an index keeps the docs that are not saved yet', async () => {
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(100));

    // A page reload or a second webview of the same server opens again.
    await host.open(indexId, openArgs);

    expect(await searchIds(host, indexId)).toEqual(['m42']);
    await host.dispose();
  });

  it('restarts the worker after a crash and the next call succeeds', async () => {
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(100));
    await host.flush();

    workers.setStall(true);
    const inFlight = host.call(indexId, 'stats');
    workers.spawned[0].crash();
    await expect(inFlight).rejects.toBeInstanceOf(WorkerExitedError);

    workers.setStall(false);
    expect(await searchIds(host, indexId)).toEqual(['m42']);
    expect(workers.spawned).toHaveLength(2);
    await host.dispose();
  });

  it('saves 30 s after the last change, not before', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });
    await host.open(indexId, openArgs);
    const saves = () => workers.methods.filter((m) => m === 'save').length;

    await host.call(indexId, 'upsert', docs(10));
    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    await host.call(indexId, 'remove', ['m1']);
    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    expect(saves()).toBe(0);
    expect(host.hasUnsavedChanges()).toBe(true);

    await jest.advanceTimersByTimeAsync(1);
    expect(saves()).toBe(1);
    // A save that runs is not on disk yet.
    await host.flush();
    expect(saves()).toBe(1);
    expect(host.hasUnsavedChanges()).toBe(false);

    await host.call(indexId, 'search', { text: NEEDLE });
    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS * 2);
    expect(saves()).toBe(1);
    await host.dispose();
  });

  it('saves again after a failed save, on the normal schedule', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const workers = createFakeWorkers();
    let failingSaves = 2;
    let saves = 0;
    // A worker whose save fails, like a full disk.
    const spawn = (): WorkerTransport => {
      const transport = workers.spawn();
      const listeners: Array<(response: WorkerResponse) => void> = [];
      transport.onMessage((response) =>
        listeners.forEach((listener) => listener(response))
      );
      return {
        ...transport,
        onMessage: (listener) => listeners.push(listener),
        postMessage: (request) => {
          if (request.method === 'save') saves++;
          if (request.method !== 'save' || failingSaves === 0) {
            transport.postMessage(request);
            return;
          }
          failingSaves--;
          // The fake clock owns queueMicrotask, so the answer uses a promise.
          void Promise.resolve().then(() =>
            listeners.forEach((listener) =>
              listener({
                id: request.id,
                ok: false,
                error: { name: 'Error', message: 'disk full' },
              })
            )
          );
        },
      };
    };
    const onSaveError = jest.fn();
    const host = createSearchHost({ spawn, onSaveError });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(10));

    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await new Promise((resolve) => setImmediate(resolve));
    expect(saves).toBe(1);
    expect(onSaveError).toHaveBeenCalledTimes(1);
    expect(host.hasUnsavedChanges()).toBe(true);

    // The next change saves after the normal delay, not at once.
    await host.call(indexId, 'remove', ['m1']);
    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1);
    expect(saves).toBe(1);
    await jest.advanceTimersByTimeAsync(1);
    await new Promise((resolve) => setImmediate(resolve));
    expect(saves).toBe(2);
    expect(host.hasUnsavedChanges()).toBe(true);

    // With no new change, nothing retries in a loop. The quit save does.
    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS * 4);
    expect(saves).toBe(2);
    await host.flush();
    expect(saves).toBe(3);
    expect(host.hasUnsavedChanges()).toBe(false);

    // A close whose save fails rejects and keeps the index open with its
    // changes, so the next close saves them.
    failingSaves = 1;
    await host.call(indexId, 'upsert', docs(1));
    await expect(host.close(indexId)).rejects.toThrow();
    expect(saves).toBe(4);
    expect(host.indexIds()).toEqual([indexId]);
    expect(host.hasUnsavedChanges()).toBe(true);
    await host.close(indexId);
    expect(saves).toBe(5);
    expect(host.indexIds()).toEqual([]);
    expect(host.hasUnsavedChanges()).toBe(false);
    await host.dispose();
  });

  it('rejects a clear whose save fails and keeps the wipe unsaved', async () => {
    const workers = createFakeWorkers();
    const listeners: Array<(response: WorkerResponse) => void> = [];
    const spawn = (): WorkerTransport => {
      const transport = workers.spawn();
      transport.onMessage((response) =>
        listeners.forEach((listener) => listener(response))
      );
      return {
        ...transport,
        onMessage: (listener) => listeners.push(listener),
        postMessage: (request) => {
          if (request.method !== 'save') {
            transport.postMessage(request);
            return;
          }
          queueMicrotask(() =>
            listeners.forEach((listener) =>
              listener({
                id: request.id,
                ok: false,
                error: { name: 'Error', message: 'disk full' },
              })
            )
          );
        },
      };
    };
    const host = createSearchHost({ spawn, onSaveError: jest.fn() });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(10));
    const events: string[] = [];
    host.onIndexEvent(indexId, (event) => events.push(event.type));

    await expect(host.clear(indexId)).rejects.toThrow('not saved');

    expect(events).toContain('lost');
    expect(host.hasUnsavedChanges()).toBe(true);
    await host.discard(indexId);
    await host.dispose();
  });

  it('saves at most 60 s after the first change while changes keep coming', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const workers = createFakeWorkers();
    const start = Date.now();
    const saveTimes: number[] = [];
    let inFlight = 0;
    // Records when each save starts, and counts the requests that the worker
    // has not answered yet. The snapshot write is real I/O, so the fake clock
    // must not move while a request is in flight.
    const spawn = () => {
      const transport = workers.spawn();
      return {
        ...transport,
        postMessage: (request: Parameters<typeof transport.postMessage>[0]) => {
          inFlight++;
          if (request.method === 'save') saveTimes.push(Date.now() - start);
          transport.postMessage(request);
        },
        onMessage: (
          listener: Parameters<typeof transport.onMessage>[0]
        ): void =>
          transport.onMessage((response) => {
            inFlight--;
            listener(response);
          }),
      };
    };
    const host = createSearchHost({ spawn });
    await host.open(indexId, openArgs);
    const recordSaves = async () => {
      // The bound only stops a stuck save. A slow CI disk needs more than 1,000 turns.
      for (let i = 0; i < 100_000 && inFlight > 0; i++) {
        // eslint-disable-next-line no-await-in-loop -- waits for real I/O
        await new Promise((resolve) => setImmediate(resolve));
      }
    };

    // A backfill or a busy room: one upsert every 5 s for 5 minutes.
    for (let t = 0; t < 300_000; t += 5_000) {
      // eslint-disable-next-line no-await-in-loop -- the changes arrive in time order
      await host.call(indexId, 'upsert', docs(1));
      for (let step = 0; step < 5; step++) {
        // eslint-disable-next-line no-await-in-loop -- the clock moves in time order
        await jest.advanceTimersByTimeAsync(1_000);
        // eslint-disable-next-line no-await-in-loop -- waits for real I/O
        await recordSaves();
      }
    }
    await jest.advanceTimersByTimeAsync(SAVE_DELAY_MS);
    await recordSaves();

    expect(saveTimes[0]).toBeLessThanOrEqual(60_000);
    expect(saveTimes.length).toBeGreaterThanOrEqual(5);
    // Each save starts at most 60 s after the save before it.
    saveTimes.slice(1).forEach((time, i) => {
      expect(time - saveTimes[i]).toBeLessThanOrEqual(60_000);
    });
    expect(host.hasUnsavedChanges()).toBe(false);
    await host.dispose();
  });

  it('runs one save of an index at a time', async () => {
    const workers = createFakeWorkers();
    const held: Array<() => void> = [];
    let running = 0;
    let maxRunning = 0;
    // Holds each save response until the spec releases it.
    const spawn = () => {
      const transport = workers.spawn();
      const saveIds = new Set<number>();
      return {
        ...transport,
        postMessage: (request: Parameters<typeof transport.postMessage>[0]) => {
          if (request.method === 'save') {
            saveIds.add(request.id);
            running++;
            maxRunning = Math.max(maxRunning, running);
          }
          transport.postMessage(request);
        },
        onMessage: (
          listener: Parameters<typeof transport.onMessage>[0]
        ): void =>
          transport.onMessage((response) => {
            if (!saveIds.delete(response.id)) {
              listener(response);
              return;
            }
            held.push(() => {
              running--;
              listener(response);
            });
          }),
      };
    };
    const host = createSearchHost({ spawn });
    await host.open(indexId, openArgs);

    await host.call(indexId, 'upsert', docs(10));
    const first = host.flush();
    await new Promise((resolve) => setImmediate(resolve));
    await host.call(indexId, 'remove', ['m1']);
    const second = host.flush();
    let settled = false;
    const both = Promise.all([first, second]).then(() => {
      settled = true;
    });
    for (let i = 0; i < 400 && !settled; i++) {
      while (held.length) held.shift()?.();
      // eslint-disable-next-line no-await-in-loop -- releases each held save in turn
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    await both;

    expect(maxRunning).toBe(1);
    expect(workers.methods.filter((m) => m === 'save')).toHaveLength(2);
    expect(host.hasUnsavedChanges()).toBe(false);
    await host.dispose();
  });

  // A webview reload closes the old document's session and the new page
  // opens the same index at once, while the close still saves.
  it('an open during a close keeps the index open for the new session', async () => {
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(100));

    const closing = host.close(indexId);
    await host.open(indexId, openArgs);
    await closing;
    await host.call(indexId, 'upsert', [
      { ...docs(1)[0], id: 'n1', ts: 5000, body: 'the needle after reload' },
    ]);
    const after = (await host.call(indexId, 'search', {
      text: 'needle',
    })) as E2EESearchHit[];
    expect(after.map((hit) => hit.id)).toEqual(['n1']);

    await host.close(indexId);
    await host.open(indexId, openArgs);
    expect(await searchIds(host, indexId)).toEqual(['m42']);
    expect(((await host.call(indexId, 'stats')) as { docs: number }).docs).toBe(
      101
    );
    await host.dispose();
  });

  // Settings, "Clear local search index", while a page opens the index.
  it('a discard during an open leaves the index closed, also after a crash', async () => {
    const workers = createFakeWorkers();
    // The answer to the first call (the open) waits until the spec sends it.
    let held = false;
    let holdOpen: (answer: () => void) => void = () => undefined;
    const openAnswered = new Promise<() => void>((resolve) => {
      holdOpen = resolve;
    });
    const host = createSearchHost({
      spawn: () => {
        const transport = workers.spawn();
        return {
          ...transport,
          onMessage: (listener) =>
            transport.onMessage((response) => {
              if (held) {
                listener(response);
                return;
              }
              held = true;
              holdOpen(() => listener(response));
            }),
        };
      },
    });

    const opening = host.open(indexId, openArgs);
    const answerOpen = await openAnswered;
    const discarding = host.discard(indexId);
    await new Promise((resolve) => setImmediate(resolve));
    answerOpen();
    await opening;
    await discarding;

    expect(host.indexIds()).toEqual([]);
    workers.spawned[0].crash();
    const opensBefore = workers.methods.filter((m) => m === 'open').length;
    await host.call(indexId, 'stats').catch(() => undefined);
    expect(workers.methods.filter((m) => m === 'open')).toHaveLength(
      opensBefore
    );
    await host.dispose();
  });

  // The reopen after a crash shows the key copy that the host keeps.
  const spawnRecordingOpenKeys =
    (workers: ReturnType<typeof createFakeWorkers>, keys: Uint8Array[]) =>
    (): WorkerTransport => {
      const transport = workers.spawn();
      return {
        ...transport,
        postMessage: (request) => {
          if (request.method === 'open') {
            keys.push((request.args[0] as WorkerOpenArgs).indexKey.key);
          }
          transport.postMessage(request);
        },
      };
    };

  it('the reopen after a crash does not reset an index that a new key opened', async () => {
    const resets: unknown[] = [];
    const workers = createFakeWorkers();
    const host = createSearchHost({
      spawn: (): WorkerTransport => {
        const transport = workers.spawn();
        return {
          ...transport,
          postMessage: (request) => {
            if (request.method === 'open') {
              const { indexKey } = request.args[0] as WorkerOpenArgs;
              resets.push(indexKey.reset);
            }
            transport.postMessage(request);
          },
        };
      },
    });
    await host.open(indexId, {
      ...openArgs,
      indexKey: { key: randomBytes(32), reset: true },
    });
    await host.call(indexId, 'upsert', docs(100));
    await host.flush();

    workers.spawned[0].crash();

    expect(await searchIds(host, indexId)).toEqual(['m42']);
    expect(resets).toEqual([true, false]);
    await host.dispose();
  });

  it.each(['close', 'discard'] as const)(
    'zeroes its own copy of the index key on %s, and leaves the caller key',
    async (drop) => {
      const keys: Uint8Array[] = [];
      const workers = createFakeWorkers();
      const host = createSearchHost({
        spawn: spawnRecordingOpenKeys(workers, keys),
      });
      await host.open(indexId, openArgs);
      workers.spawned[0].crash();
      await host.call(indexId, 'stats');

      expect(keys).toHaveLength(2);
      const hostCopy = keys[1];
      expect(hostCopy).not.toBe(openArgs.indexKey.key);
      expect(hostCopy.some((byte) => byte !== 0)).toBe(true);

      await host[drop](indexId);

      expect(hostCopy.every((byte) => byte === 0)).toBe(true);
      expect(openArgs.indexKey.key.some((byte) => byte !== 0)).toBe(true);
      await host.dispose();
    }
  );

  it('a change that lands while the close saves reaches the snapshot', async () => {
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(100));

    const closing = host.close(indexId);
    // A call of the old document that was already in flight.
    const late = host.call(indexId, 'upsert', [
      { ...docs(1)[0], id: 'late', ts: 6000, body: 'the late needle' },
    ]);
    await expect(closing).resolves.toBeUndefined();
    await expect(late).resolves.toBeUndefined();

    // Another worker reads the snapshot on disk, not the index in memory.
    const reader = createSearchHost({ spawn: createFakeWorkers().spawn });
    await reader.open(indexId, openArgs);
    expect(
      (
        (await reader.call(indexId, 'search', {
          text: 'late',
        })) as E2EESearchHit[]
      ).map((hit) => hit.id)
    ).toEqual(['late']);
    expect(
      ((await reader.call(indexId, 'stats')) as { docs: number }).docs
    ).toBe(101);
    await reader.dispose();
    await host.dispose();
  });

  it('flushes unsaved changes before quit, encrypted, and a new worker reads them', async () => {
    const workers = createFakeWorkers();
    const host = createSearchHost({ spawn: workers.spawn });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(100));
    expect(host.hasUnsavedChanges()).toBe(true);

    await host.dispose();

    const file = path.join(dir, SNAPSHOT_FILE_NAME);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file).includes(NEEDLE)).toBe(false);
    expect(workers.spawned[0].killed).toBe(true);

    const next = createSearchHost({ spawn: workers.spawn });
    await next.open(indexId, openArgs);
    expect(await searchIds(next, indexId)).toEqual(['m42']);
    await next.dispose();
  });

  // A quit closes the windows before will-quit, and the end of
  // each webview closes its index, which starts the save. The quit must
  // still wait for that save before it stops the worker.
  it('waits on quit for a save that a closing webview started', async () => {
    const workers = createFakeWorkers();
    const heldSaves: Array<() => void> = [];
    let savesHeldAtKill: number | undefined;
    const spawn = (): WorkerTransport => {
      const transport = workers.spawn();
      return {
        ...transport,
        postMessage: (request) => {
          if (request.method === 'save') {
            heldSaves.push(() => transport.postMessage(request));
            return;
          }
          transport.postMessage(request);
        },
        kill: () => {
          savesHeldAtKill = heldSaves.length;
          transport.kill();
        },
      };
    };
    const onSaveError = jest.fn();
    const host = createSearchHost({ spawn, onSaveError });
    await host.open(indexId, openArgs);
    await host.call(indexId, 'upsert', docs(100));

    const closing = host.close(indexId).catch(() => undefined);
    for (let i = 0; i < 100 && heldSaves.length === 0; i++) {
      // eslint-disable-next-line no-await-in-loop -- waits until the close posts its save
      await new Promise((resolve) => setImmediate(resolve));
    }
    expect(heldSaves).toHaveLength(1);
    expect(host.hasUnsavedChanges()).toBe(true);

    const disposing = host.dispose();
    await new Promise((resolve) => setImmediate(resolve));
    heldSaves.shift()?.();
    await disposing;
    await closing;

    expect(savesHeldAtKill).toBe(0);
    expect(onSaveError).not.toHaveBeenCalled();
    const next = createSearchHost({ spawn: workers.spawn });
    await next.open(indexId, openArgs);
    expect(await searchIds(next, indexId)).toEqual(['m42']);
    await next.dispose();
  });

  describe('worker time across servers', () => {
    // A worker stand-in that answers only when the spec says so, so the spec
    // sees the order in which the host posts the calls.
    const createManualWorkers = (
      valueOf: (request: WorkerRequest) => unknown = (request) => request.method
    ) => {
      const posted: WorkerRequest[] = [];
      const answered = new Set<number>();
      const messageListeners: Array<(response: WorkerResponse) => void> = [];
      const exitListeners: Array<(code: number) => void> = [];
      const spawn = (): WorkerTransport => ({
        postMessage: (request) => posted.push(request),
        onMessage: (listener) => messageListeners.push(listener),
        onExit: (listener) => exitListeners.push(listener),
        kill: () => undefined,
      });
      const answerNext = async () => {
        const request = posted.find((r) => !answered.has(r.id));
        if (!request) throw new Error('no call waits for an answer');
        answered.add(request.id);
        messageListeners.forEach((listener) =>
          listener({ id: request.id, ok: true, value: valueOf(request) })
        );
        await new Promise((resolve) => setImmediate(resolve));
      };
      const crash = () => {
        posted.forEach((r) => answered.add(r.id));
        exitListeners.splice(0).forEach((listener) => listener(1));
        messageListeners.splice(0);
      };
      const waiting = () => posted.filter((r) => !answered.has(r.id)).length;
      return { spawn, posted, answerNext, crash, waiting };
    };

    const serverA = 'server-a/user-1';
    const serverB = 'server-b/user-1';

    it('a search from server B waits for at most 1 call of server A', async () => {
      const workers = createManualWorkers();
      const host = createSearchHost({ spawn: workers.spawn });

      const callsOfA = Array.from({ length: 32 }, (_, i) =>
        host.call(serverA, 'stats', i)
      );
      const searchOfB = host.call(serverB, 'search', { text: NEEDLE });

      const indexOfB = () =>
        workers.posted.findIndex((r) => r.indexId === serverB);
      for (let i = 0; i < 40 && indexOfB() === -1; i++) {
        // eslint-disable-next-line no-await-in-loop -- answers one call at a time
        await workers.answerNext();
      }

      const callsOfABeforeB = workers.posted
        .slice(0, indexOfB())
        .filter((r) => r.indexId === serverA).length;
      expect(callsOfABeforeB).toBeLessThanOrEqual(1);

      while (workers.waiting() > 0) {
        // eslint-disable-next-line no-await-in-loop -- answers the rest in order
        await workers.answerNext();
      }
      await expect(searchOfB).resolves.toBe('search');
      await expect(Promise.all(callsOfA)).resolves.toHaveLength(32);
      // Each server's own calls keep their order.
      expect(
        workers.posted
          .filter((r) => r.indexId === serverA)
          .map((r) => r.args[0])
      ).toEqual(Array.from({ length: 32 }, (_, i) => i));
    });

    it.each([
      ['snapshot', ['open', 'resetCheckpoints', 'stats']],
      ['file', ['open', 'stats']],
    ])(
      'after a crash, a %s index sends %j to the new worker',
      async (store, expected) => {
        jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
        const workers = createManualWorkers((request) =>
          request.method === 'open' ? { store } : request.method
        );
        const host = createSearchHost({ spawn: workers.spawn });
        const opening = host.open(serverA, openArgs);
        await new Promise((resolve) => setImmediate(resolve));
        await workers.answerNext();
        await opening;
        workers.crash();
        const before = workers.posted.length;

        const next = host.call(serverA, 'stats');
        for (let i = 0; i < 5 && workers.waiting() > 0; i++) {
          // eslint-disable-next-line no-await-in-loop -- answers the calls in order
          await workers.answerNext();
        }

        await expect(next).resolves.toBe('stats');
        expect(workers.posted.slice(before).map((r) => r.method)).toEqual(
          expected
        );
      }
    );

    it('a crash rejects the calls that wait in the host queue', async () => {
      const workers = createManualWorkers();
      const host = createSearchHost({ spawn: workers.spawn });

      const first = host.call(serverA, 'stats');
      const queuedA = host.call(serverA, 'stats');
      const queuedB = host.call(serverB, 'stats');
      workers.crash();

      await expect(first).rejects.toBeInstanceOf(WorkerExitedError);
      await expect(queuedA).rejects.toBeInstanceOf(WorkerExitedError);
      await expect(queuedB).rejects.toBeInstanceOf(WorkerExitedError);

      const next = host.call(serverB, 'stats');
      await workers.answerNext();
      await expect(next).resolves.toBe('stats');
    });
  });
});

// A quit waits for the last save only up to a limit. When the limit ends the
// wait first, the save is lost, and the caller must hear about it.
describe('disposeBeforeQuit', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('reports a timeout when the save does not end within the limit', async () => {
    const onTimeout = jest.fn();
    const done = jest.fn();
    void disposeBeforeQuit(
      { dispose: () => new Promise<void>(() => undefined) },
      5_000,
      onTimeout
    ).then(done);

    await jest.advanceTimersByTimeAsync(4_999);
    expect(done).not.toHaveBeenCalled();
    expect(onTimeout).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('reports no timeout when the save ends within the limit', async () => {
    const onTimeout = jest.fn();
    await disposeBeforeQuit(
      { dispose: () => Promise.resolve() },
      5_000,
      onTimeout
    );

    await jest.advanceTimersByTimeAsync(10_000);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
