import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import { DEEP_LINKS_SERVER_ADDED } from '../../deepLinks/actions';
import { listen } from '../../store';
import { ADD_SERVER_VIEW_SERVER_ADDED } from '../../ui/actions';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import {
  isCacheOnlyIndexedDb,
  purgeWebClientCacheOnce,
  setupWebClientCachePurge,
  type PurgeState,
} from '../webClientCachePurge';

jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => '/tmp') },
  webContents: { fromId: jest.fn() },
}));

jest.mock('../../store', () => ({
  listen: jest.fn(),
}));

jest.mock('../../ui/main/serverView', () => ({
  getWebContentsByServerUrl: jest.fn(),
}));

const server = 'https://chat.example.com/';

const memoryState = (initial: PurgeState = {}) => {
  let state: PurgeState = { ...initial };
  return {
    readState: jest.fn(async () => ({ ...state })),
    writeState: jest.fn(async (next: PurgeState) => {
      state = { ...next };
    }),
    get: () => state,
  };
};

describe('isCacheOnlyIndexedDb', () => {
  it('accepts the localforage store cache and the Meteor import cache', () => {
    expect(
      isCacheOnlyIndexedDb(
        ['https://chat.example.com/', 'MeteorDynamicImportCache'],
        server
      )
    ).toBe(true);
  });

  it('accepts an origin with no IndexedDB database', () => {
    expect(isCacheOnlyIndexedDb([], server)).toBe(true);
  });

  it('rejects any other database, such as a future key store', () => {
    expect(
      isCacheOnlyIndexedDb(['https://chat.example.com/', 'e2ee-keys'], server)
    ).toBe(false);
  });

  it('rejects a cache name of another origin', () => {
    expect(isCacheOnlyIndexedDb(['https://evil.example.com/'], server)).toBe(
      false
    );
  });
});

describe('purgeWebClientCacheOnce', () => {
  const guest = (
    names: string[],
    decrypted = false,
    origin = new URL(names[0] ?? server).origin
  ) => ({
    executeJavaScriptInIsolatedWorld: jest.fn(async () => ({
      origin,
      names,
      decrypted,
    })),
    reload: jest.fn(),
    session: { clearStorageData: jest.fn(async () => undefined) },
  });

  const run = (
    store: ReturnType<typeof memoryState>,
    wc: ReturnType<typeof guest>
  ) =>
    purgeWebClientCacheOnce(
      server,
      wc as any,
      store.readState,
      store.writeState
    );

  it('clears the IndexedDB of a clean cache-only origin and reloads', async () => {
    const store = memoryState();
    const wc = guest([server, 'MeteorDynamicImportCache']);
    await run(store, wc);
    expect(wc.session.clearStorageData).toHaveBeenCalledWith({
      origin: 'https://chat.example.com',
      storages: ['indexdb'],
    });
    expect(wc.reload).toHaveBeenCalledTimes(1);
    expect(store.get()).toEqual({ [server]: 'purged' });
  });

  it('does not clear when the page cannot read a cache database', async () => {
    const store = memoryState();
    // The real inspection runs against an IndexedDB whose open fails.
    const indexedDB = {
      databases: async () => [{ name: server }],
      open: () => {
        const request: { error: Error; onerror?: () => void } = {
          error: new Error('open failed'),
        };
        setTimeout(() => request.onerror?.());
        return request;
      },
    };
    const wc = {
      ...guest([server]),
      executeJavaScriptInIsolatedWorld: jest.fn(
        async (_worldId: number, [{ code }]: { code: string }[]) =>
          // eslint-disable-next-line no-new-func
          new Function('indexedDB', 'location', `return ${code}`)(indexedDB, {
            origin: 'https://chat.example.com',
          })
      ),
    };

    await expect(run(store, wc as any)).rejects.toThrow('open failed');
    expect(wc.session.clearStorageData).not.toHaveBeenCalled();
    expect(store.get()).toEqual({});
  });

  it('clears one time only', async () => {
    const store = memoryState();
    const wc = guest([server]);
    await run(store, wc);
    await run(store, wc);
    expect(wc.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(wc.reload).toHaveBeenCalledTimes(1);
  });

  it('does not clear when another database exists', async () => {
    const store = memoryState();
    const wc = guest([server, 'e2ee-keys']);
    await run(store, wc);
    expect(wc.session.clearStorageData).not.toHaveBeenCalled();
    expect(store.get()).toEqual({ [server]: 'blocked' });
  });

  it('waits while the web client still caches decrypted text', async () => {
    const store = memoryState();
    const wc = guest([server], true);
    await run(store, wc);
    expect(wc.session.clearStorageData).not.toHaveBeenCalled();
    expect(store.get()).toEqual({ [server]: 'waiting' });
  });

  it('clears again after an old web client wrote decrypted text', async () => {
    const store = memoryState({ [server]: 'purged' });
    await run(store, guest([server], true));
    expect(store.get()).toEqual({ [server]: 'waiting' });
    const wc = guest([server]);
    await run(store, wc);
    expect(wc.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(store.get()).toEqual({ [server]: 'purged' });
  });

  it('inspects a reused webview again after a purge whose state was saved', async () => {
    const store = memoryState();
    const wc = guest([server]);
    await run(store, wc);
    // A workspace reload keeps the webview, and it can load an old client.
    wc.executeJavaScriptInIsolatedWorld.mockResolvedValueOnce({
      origin: new URL(server).origin,
      names: [server],
      decrypted: true,
    });
    await run(store, wc);
    expect(store.get()).toEqual({ [server]: 'waiting' });
    await run(store, wc);
    expect(wc.session.clearStorageData).toHaveBeenCalledTimes(2);
    expect(store.get()).toEqual({ [server]: 'purged' });
  });

  it('ignores a malformed page result', async () => {
    const store = memoryState();
    const wc = {
      ...guest([]),
      executeJavaScriptInIsolatedWorld: jest.fn(async () => 'x'),
    };
    await run(store, wc as any);
    expect(wc.session.clearStorageData).not.toHaveBeenCalled();
    expect(store.writeState).not.toHaveBeenCalled();
  });

  it('keeps the entry of each server when two servers purge at the same time', async () => {
    const other = 'https://other.example.com/';
    const store = memoryState();
    await Promise.all([
      purgeWebClientCacheOnce(
        server,
        guest([server]) as any,
        store.readState,
        store.writeState
      ),
      purgeWebClientCacheOnce(
        other,
        guest([other]) as any,
        store.readState,
        store.writeState
      ),
    ]);
    expect(store.get()).toEqual({ [server]: 'purged', [other]: 'purged' });
  });

  it('leaves the server untouched while the webview shows a page of another origin', async () => {
    const store = memoryState();
    const wc = guest([], false, 'https://sso.example.com');
    await run(store, wc);
    expect(wc.session.clearStorageData).not.toHaveBeenCalled();
    expect(wc.reload).not.toHaveBeenCalled();
    expect(store.writeState).not.toHaveBeenCalled();
  });

  it('reloads after the clear even when the state write fails', async () => {
    const store = memoryState();
    store.writeState.mockRejectedValueOnce(new Error('disk full'));
    const wc = guest([server]);
    await expect(run(store, wc)).rejects.toThrow('disk full');
    expect(wc.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(wc.reload).toHaveBeenCalledTimes(1);
  });

  it('does not clear again after a reload when the state cannot be saved', async () => {
    const store = memoryState();
    store.writeState.mockRejectedValue(new Error('disk full'));
    const wc = guest([server]);
    await expect(run(store, wc)).rejects.toThrow('disk full');
    // The reload reports the server version again.
    await run(store, wc);
    expect(wc.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(wc.reload).toHaveBeenCalledTimes(1);
  });

  it('clears and reloads one time when two version updates arrive together', async () => {
    const store = memoryState();
    const wc = guest([server]);
    await Promise.all([run(store, wc), run(store, wc)]);
    expect(wc.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(wc.reload).toHaveBeenCalledTimes(1);
  });

  // A file read during a write reads as empty, which would purge again.
  it('does not read the state while another server writes it', async () => {
    const other = 'https://other.example.com/';
    let state: PurgeState = { [server]: 'purged' };
    let writing = false;
    let finishWrite: () => void = () => undefined;
    let writeStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      writeStarted = resolve;
    });
    const readState = jest.fn(async () => (writing ? {} : { ...state }));
    const writeState = jest.fn(async (next: PurgeState) => {
      writing = true;
      writeStarted();
      await new Promise<void>((resolve) => {
        finishWrite = resolve;
      });
      state = { ...next };
      writing = false;
    });

    const otherPurge = purgeWebClientCacheOnce(
      other,
      guest([other]) as any,
      readState,
      writeState
    );
    await started;
    const wc = guest([server]);
    const serverPurge = purgeWebClientCacheOnce(
      server,
      wc as any,
      readState,
      writeState
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    finishWrite();
    await Promise.all([otherPurge, serverPurge]);

    expect(wc.session.clearStorageData).not.toHaveBeenCalled();
    expect(state).toEqual({ [server]: 'purged', [other]: 'purged' });
  });
});

describe('setupWebClientCachePurge', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'cache-purge-'));
    jest.mocked(app.getPath).mockReturnValue(dir);
    jest.mocked(listen).mockClear();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const savedState = async (): Promise<PurgeState> => {
    const file = path.join(dir, 'web-client-cache-purge.json');
    for (let i = 0; i < 100; i++) {
      try {
        return JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        // eslint-disable-next-line no-await-in-loop -- waits for the write
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    }
    throw new Error('no state file');
  };

  it.each([ADD_SERVER_VIEW_SERVER_ADDED, DEEP_LINKS_SERVER_ADDED])(
    'marks a server added with %s as purged, so its first page does not reload',
    async (type) => {
      setupWebClientCachePurge();
      const calls = jest.mocked(listen).mock.calls as unknown as [
        unknown,
        (action: { payload: string }) => void,
      ][];
      const listener = calls.find(([action]) => action === type)?.[1];
      expect(listener).toBeDefined();

      listener?.({ payload: server });

      await expect(savedState()).resolves.toEqual({ [server]: 'purged' });
    }
  );

  const addedListener = () => {
    setupWebClientCachePurge();
    const calls = jest.mocked(listen).mock.calls as unknown as [
      unknown,
      (action: { payload: string }) => void,
    ][];
    return calls.find(
      ([action]) => action === ADD_SERVER_VIEW_SERVER_ADDED
    )?.[1] as (action: { payload: string }) => void;
  };

  // The writes run in order, so a later add shows that the first one ended.
  const savedStateAfter = async (
    listener: (action: { payload: string }) => void
  ): Promise<PurgeState> => {
    const later = 'https://later.example.com/';
    listener({ payload: later });
    for (let i = 0; i < 100; i++) {
      // eslint-disable-next-line no-await-in-loop -- waits for the write
      const state = await savedState();
      if (state[later]) return state;
      // eslint-disable-next-line no-await-in-loop -- waits for the write
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('no later write');
  };

  it('keeps a pending purge when the add form adds a server again', async () => {
    writeFileSync(
      path.join(dir, 'web-client-cache-purge.json'),
      JSON.stringify({ [server]: 'waiting' })
    );
    const listener = addedListener();

    listener({ payload: server });

    expect((await savedStateAfter(listener))[server]).toBe('waiting');
  });

  it('does not mark a server that already has a webview as purged', async () => {
    jest
      .mocked(getWebContentsByServerUrl)
      .mockReturnValueOnce({} as ReturnType<typeof getWebContentsByServerUrl>);
    const listener = addedListener();

    listener({ payload: server });

    expect((await savedStateAfter(listener))[server]).toBeUndefined();
  });
});
