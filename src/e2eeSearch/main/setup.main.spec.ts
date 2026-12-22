import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
  SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED,
  SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
  SIDE_BAR_REMOVE_SERVER_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../../ui/actions';
import { E2EE_SEARCH_KEYCHAIN_UNAVAILABLE_ERROR_NAME } from '../keyStore';
import type { E2EESearchSettingsStore } from '../settingsStore';
import type * as SetupModule from '../setup';

const USER_DATA = path.join(path.sep, 'user-data');
const SERVER = 'https://chat.example.com/';
const WEBVIEW_ID = 7;

const mockHandlers = new Map<string, (...args: unknown[]) => unknown>();
const mockListeners = new Map<string, (action: unknown) => void>();
const mockState: {
  servers: { url: string; title?: string; webContentsId?: number }[];
} = { servers: [] };
const mockLimiter = {
  admit: jest.fn(
    (_serverDir: string, _userDir: string, open: () => Promise<unknown>) =>
      open()
  ),
  removeServer: jest.fn(async () => undefined),
  deleteUserIndex: jest.fn(async () => undefined),
  deleteUserIndexes: jest.fn(async () => undefined),
  clearServer: jest.fn(async () => undefined),
  deleteDisabledUserIndexes: jest.fn(async () => undefined),
  isBusy: jest.fn(() => false),
  idle: jest.fn(async () => undefined),
};
const mockHost = {
  open: jest.fn(async () => ({
    schemaVersion: 1,
    store: 'snapshot',
    fileStoreError: { name: 'Error', code: 'ERR_DLOPEN_FAILED' },
  })),
  close: jest.fn(async () => undefined),
  discard: jest.fn(async () => undefined),
  indexIds: jest.fn(() => []),
  call: jest.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
  hasUnsavedChanges: jest.fn(() => false),
  dispose: jest.fn(async () => undefined),
};
const mockStatsCalls: {
  limitOf: (indexId: string) => unknown;
  unavailable: ReadonlyMap<string, unknown>;
}[] = [];
// The reason that the next key load fails with, if any.
const mockKeyLoad: { unavailable?: string } = {};
const mockIpc: {
  endUserSession?: jest.Mock;
  isIndexOpen?: jest.Mock;
  deps?: { wipeIndex(indexId: string): Promise<void> };
} = {};
const mockSettings: {
  file?: string;
  readFails?: boolean;
  store?: E2EESearchSettingsStore;
} = {};

jest.mock('electron', () => ({
  app: {
    getPath: () => USER_DATA,
    getAppPath: () => USER_DATA,
    on: jest.fn(),
    exit: jest.fn(),
    isPackaged: false,
  },
  ipcMain: { handle: jest.fn() },
  safeStorage: {},
  session: { fromPartition: jest.fn() },
  utilityProcess: { fork: jest.fn() },
}));

jest.mock('../../ipc/main', () => ({
  handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
    mockHandlers.set(channel, handler);
  },
}));

jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: (type: string, listener: (action: unknown) => void) => {
    mockListeners.set(type, listener);
  },
  select: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../logging/scopes', () => ({
  loggers: {
    e2eeSearch: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  },
}));

jest.mock('../../navigation/main', () => ({ serializeCertificate: jest.fn() }));

jest.mock('../host', () => ({
  createSearchHost: () => mockHost,
  disposeBeforeQuit: jest.fn(async () => undefined),
}));

jest.mock('../lifecycle', () => ({
  ...jest.requireActual('../lifecycle'),
  createUserIndexLimiter: () => mockLimiter,
  collectIndexStats: async (options: (typeof mockStatsCalls)[number]) => {
    mockStatsCalls.push(options);
    return [];
  },
}));

jest.mock('../ownerKey', () => ({
  ...jest.requireActual('../ownerKey'),
  loadOwnedIndexKey: async () => {
    if (mockKeyLoad.unavailable) {
      const { E2EESearchKeychainUnavailableError } =
        jest.requireActual('../keyStore');
      throw new E2EESearchKeychainUnavailableError(mockKeyLoad.unavailable);
    }
    return { key: Buffer.alloc(32), reset: false };
  },
}));

jest.mock('../ipc', () => {
  const actual = jest.requireActual('../ipc');
  return {
    ...actual,
    createE2EESearchIpcHandler: (deps: (typeof mockIpc)['deps']) => {
      mockIpc.deps = deps;
      const handler = actual.createE2EESearchIpcHandler(deps);
      mockIpc.endUserSession = jest.fn(handler.endUserSession);
      mockIpc.isIndexOpen = jest.fn(handler.isIndexOpen);
      return Object.assign(handler, {
        endUserSession: mockIpc.endUserSession,
        isIndexOpen: mockIpc.isIndexOpen,
      });
    },
  };
});

const mockSettingsBridge: { resendSettings?: jest.Mock } = {};

jest.mock('../settingsBridge', () => {
  const actual = jest.requireActual('../settingsBridge');
  return {
    ...actual,
    createE2EESearchSettingsBridge: (deps: unknown) => {
      const handler = actual.createE2EESearchSettingsBridge(deps);
      mockSettingsBridge.resendSettings = jest.fn(handler.resendSettings);
      return Object.assign(handler, {
        resendSettings: mockSettingsBridge.resendSettings,
      });
    },
  };
});

jest.mock('../settingsStore', () => {
  const actual = jest.requireActual('../settingsStore');
  return {
    createE2EESearchSettingsStore: () => {
      mockSettings.store = actual.createE2EESearchSettingsStore({
        read: async () => {
          if (mockSettings.readFails) throw new Error('EACCES');
          return mockSettings.file;
        },
        write: async () => undefined,
        onWriteError: () => undefined,
      });
      return mockSettings.store;
    },
  };
});

const settingsWindow = {
  getType: () => 'window',
  getURL: () => 'file:///app/settings-window.html',
};
const serverWebview = {
  getType: () => 'webview',
  getURL: () => SERVER,
};

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('setupE2EESearch', () => {
  let setup: typeof SetupModule;
  let serverDir: string;

  beforeEach(() => {
    jest.clearAllMocks();
    mockHandlers.clear();
    mockListeners.clear();
    mockStatsCalls.length = 0;
    delete mockKeyLoad.unavailable;
    mockSettings.readFails = false;
    mockState.servers = [{ url: SERVER, webContentsId: WEBVIEW_ID }];
    mockSettings.file = JSON.stringify({
      version: 1,
      servers: {
        [SERVER]: {
          currentUserId: 'u1',
          users: { u1: { enabled: true, rooms: ['r1'] } },
        },
      },
    });
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    setup = require('../setup');
    setup.setupE2EESearch();
    serverDir = setup.getServerIndexDir(SERVER);
  });

  const listener = (type: string) => {
    const found = mockListeners.get(type);
    if (!found) throw new Error(`no listener for ${type}`);
    return found;
  };

  it('refuses a settings read or change from a sender that is not the Settings window', async () => {
    const get = mockHandlers.get('e2ee-search-settings/get')!;
    const update = mockHandlers.get('e2ee-search-settings/update')!;

    await expect(get(serverWebview)).rejects.toThrow('not allowed');
    await expect(
      update(serverWebview, SERVER, 'u1', { enabled: false })
    ).rejects.toThrow('not allowed');
    expect(mockSettings.store!.get(SERVER, 'u1').enabled).toBe(true);

    await expect(get(settingsWindow)).resolves.toEqual([
      expect.objectContaining({ serverUrl: SERVER, userId: 'u1' }),
    ]);
  });

  it('deletes at start the indexes of the users whose search is off', async () => {
    await flush();

    expect(mockLimiter.deleteDisabledUserIndexes).toHaveBeenCalledWith(
      serverDir,
      expect.any(Function)
    );
    const [[, isEnabled]] = mockLimiter.deleteDisabledUserIndexes.mock
      .calls as unknown as [[string, (userDir: string) => boolean]];
    const { userDirName } = jest.requireActual('../lifecycle');
    expect(isEnabled(userDirName('u1'))).toBe(true);
    expect(isEnabled(userDirName('u2'))).toBe(false);
  });

  it('deletes no index at start when the settings file cannot be read', async () => {
    jest.clearAllMocks();
    mockSettings.readFails = true;
    jest.resetModules();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('../setup').setupE2EESearch();
    await flush();

    expect(mockLimiter.deleteDisabledUserIndexes).not.toHaveBeenCalled();
  });

  it('holds the quit until a queued index delete ends', async () => {
    await flush();
    const { app } = jest.requireMock('electron');
    const { disposeBeforeQuit } = jest.requireMock('../host');
    const willQuit = (app.on as jest.Mock).mock.calls.find(
      ([name]) => name === 'will-quit'
    )![1];
    mockLimiter.isBusy.mockReturnValueOnce(true);
    const event = { preventDefault: jest.fn() };

    willQuit(event);

    expect(event.preventDefault).toHaveBeenCalled();
    const [[pending]] = (disposeBeforeQuit as jest.Mock).mock.calls;
    await pending.dispose();
    // The deletes use the host, so the host goes only after them.
    expect(mockLimiter.idle.mock.invocationCallOrder[0]).toBeLessThan(
      mockHost.dispose.mock.invocationCallOrder[0]
    );
  });

  it('removes the opt-in, the rooms and the index at a clear cache with the search data', async () => {
    listener(CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED)({
      type: CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
      payload: WEBVIEW_ID,
    });
    await flush();

    expect(mockSettings.store!.get(SERVER, 'u1')).toMatchObject({
      enabled: false,
      rooms: [],
    });
    expect(mockSettings.store!.currentUserOf(SERVER)).toBeUndefined();
    expect(mockIpc.endUserSession).toHaveBeenCalledWith(SERVER);
    expect(mockLimiter.removeServer).toHaveBeenCalledWith(serverDir);
  });

  it('removes a room that Settings removed from the open index at once', async () => {
    const indexId = setup.getIndexDir(SERVER, 'u1');
    mockIpc.isIndexOpen!.mockImplementation((id) => id === indexId);
    // The answer of listRooms: the index holds r1.
    mockHost.call.mockResolvedValueOnce(['r1']);
    const update = mockHandlers.get('e2ee-search-settings/update')!;

    await update(settingsWindow, SERVER, 'u1', { removeRooms: ['r1'] });
    await flush();

    expect(mockHost.call).toHaveBeenCalledWith(indexId, 'removeRoom', 'r1');
  });

  it('deletes the index of an opt-out again at the next stats request after a failed delete', async () => {
    const update = mockHandlers.get('e2ee-search-settings/update')!;
    const indexId = setup.getIndexDir(SERVER, 'u1');
    mockLimiter.deleteUserIndex.mockRejectedValueOnce(new Error('EBUSY'));
    await update(settingsWindow, SERVER, 'u1', { enabled: false });
    expect(mockLimiter.deleteUserIndex).toHaveBeenCalledTimes(1);

    listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
      type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
    });
    await flush();
    expect(mockLimiter.deleteUserIndex).toHaveBeenCalledTimes(2);
    expect(mockLimiter.deleteUserIndex).toHaveBeenLastCalledWith(
      serverDir,
      indexId
    );

    // The delete worked, so the next request tries nothing.
    listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
      type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
    });
    await flush();
    expect(mockLimiter.deleteUserIndex).toHaveBeenCalledTimes(2);
  });

  it('removes the settings and the index of a removed server', async () => {
    listener(SIDE_BAR_REMOVE_SERVER_CLICKED)({
      type: SIDE_BAR_REMOVE_SERVER_CLICKED,
      payload: SERVER,
    });
    await flush();

    expect(mockSettings.store!.get(SERVER, 'u1').enabled).toBe(false);
    expect(mockLimiter.removeServer).toHaveBeenCalledWith(serverDir);
  });

  it('shows no limit of an index after it closes', async () => {
    const requestStats = async () => {
      listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
        type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
      });
      await flush();
      return mockStatsCalls[mockStatsCalls.length - 1];
    };
    const { indexId } = await setup.openE2EESearchIndex(SERVER, 'u1');

    const open = await requestStats();
    expect(open.limitOf(indexId)).toMatchObject({
      reason: 'native-module-unavailable',
    });

    await setup.getE2EESearchHost().close(indexId);

    const closed = await requestStats();
    expect(closed.limitOf(indexId)).toBeUndefined();
  });

  // A schema change drops the old index. The log must say so, because each
  // room then downloads its history again.
  it('logs an open that dropped the old index', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { loggers } = require('../../logging/scopes');
    mockHost.open.mockResolvedValueOnce({
      schemaVersion: 1,
      store: 'file',
      indexLost: true,
    } as never);

    await setup.openE2EESearchIndex(SERVER, 'u1');
    expect(loggers.e2eeSearch.info).toHaveBeenLastCalledWith('index opened', {
      store: 'file',
      indexLost: true,
    });

    await setup.openE2EESearchIndex(SERVER, 'u1');
    expect(loggers.e2eeSearch.info).toHaveBeenLastCalledWith('index opened', {
      store: 'snapshot',
    });
  });

  // The user fixes the keyring and reloads the workspace: the next open
  // asks the keychain again and opens the index.
  it('opens no index when the keychain is unavailable, and opens one on the next try', async () => {
    const requestStats = async () => {
      listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
        type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
      });
      await flush();
      return mockStatsCalls[mockStatsCalls.length - 1];
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { loggers } = require('../../logging/scopes');
    mockKeyLoad.unavailable = 'keychain-timeout';

    const refused = await setup.openE2EESearchIndex(SERVER, 'u1');
    expect(refused.result).toEqual({
      schemaVersion: expect.any(Number),
      unavailable: 'keychain-timeout',
    });
    expect(mockHost.open).not.toHaveBeenCalled();
    expect(loggers.e2eeSearch.warn).toHaveBeenCalledWith(
      'keychain cannot protect the index key, no index opened',
      { reason: 'keychain-timeout' }
    );
    expect((await requestStats()).unavailable.get(refused.indexId)).toBe(
      'keychain-timeout'
    );

    delete mockKeyLoad.unavailable;
    const opened = await setup.openE2EESearchIndex(SERVER, 'u1');
    expect(opened.result).not.toHaveProperty('unavailable');
    expect(mockHost.open).toHaveBeenCalledTimes(1);
    expect((await requestStats()).unavailable.has(opened.indexId)).toBe(false);
  });

  // A fifth user of a server is a state that Settings explains, so the log
  // gets no error.
  it('shows the user index limit in Settings and logs it at warn level', async () => {
    const { E2EESearchUserIndexLimitError } =
      jest.requireActual('../lifecycle');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { loggers } = require('../../logging/scopes');
    // The module of this test run, which setup also uses.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { isExpectedError } = require('../../logging/expectedErrors');
    mockLimiter.admit.mockRejectedValueOnce(
      new E2EESearchUserIndexLimitError()
    );

    const refused = await setup
      .openE2EESearchIndex(SERVER, 'u5')
      .catch((error: unknown) => error);
    listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
      type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
    });
    await flush();

    expect(isExpectedError(refused)).toBe(true);
    expect(loggers.e2eeSearch.warn).toHaveBeenCalledWith(
      'no room for another user index'
    );
    expect(loggers.e2eeSearch.error).not.toHaveBeenCalled();
    const { unavailable } = mockStatsCalls[mockStatsCalls.length - 1];
    expect(unavailable.get(setup.getIndexDir(SERVER, 'u5'))).toBe('user-limit');
  });

  // The next login asks the keychain again, so the warning of the old
  // session must not stay.
  it('forgets a refused open of the server when its user logs out', async () => {
    const otherServer = 'https://other.example.com/';
    mockKeyLoad.unavailable = 'basic-text-backend';
    const refused = await setup.openE2EESearchIndex(SERVER, 'u1');
    const other = await setup.openE2EESearchIndex(otherServer, 'u2');

    listener(WEBVIEW_USER_LOGGED_IN)({
      type: WEBVIEW_USER_LOGGED_IN,
      payload: { url: SERVER, userLoggedIn: false },
    });
    listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
      type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
    });
    await flush();

    const { unavailable } = mockStatsCalls[mockStatsCalls.length - 1];
    expect(unavailable.has(refused.indexId)).toBe(false);
    expect(unavailable.get(other.indexId)).toBe('basic-text-backend');
  });

  // Each of these ends the index, so its warning must go too.
  it.each([
    [
      'an opt-out',
      async () => {
        const update = mockHandlers.get('e2ee-search-settings/update')!;
        await update(settingsWindow, SERVER, 'u1', { enabled: false });
      },
    ],
    ['a wipe', () => mockIpc.deps!.wipeIndex(setup.getIndexDir(SERVER, 'u1'))],
    [
      'Clear local search index',
      () =>
        listener(SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED)({
          type: SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED,
        }),
    ],
  ])('forgets a refused open after %s', async (_label, end) => {
    mockKeyLoad.unavailable = 'no-encryption';
    const { indexId } = await setup.openE2EESearchIndex(SERVER, 'u1');

    await end();
    listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
      type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
    });
    await flush();

    const { unavailable } = mockStatsCalls[mockStatsCalls.length - 1];
    expect(unavailable.has(indexId)).toBe(false);
  });

  // A page whose open the user index limit refused tries again when its
  // settings come again.
  it('sends the settings to the pages again after Clear local search index', async () => {
    listener(SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED)({
      type: SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED,
    });
    // The clear works on real files, which can take more than one turn.
    const deadline = Date.now() + 4000;
    while (
      !mockSettingsBridge.resendSettings?.mock.calls.length &&
      Date.now() < deadline
    ) {
      // eslint-disable-next-line no-await-in-loop
      await flush();
    }

    expect(mockSettingsBridge.resendSettings).toHaveBeenCalledTimes(1);
  });

  // QA uses the dev switch to see the refused state on macOS.
  it('gives no key with the dev switch that simulates a missing keychain', async () => {
    const { createKeyStore } = jest.requireActual('../keyStore');
    const dir = await mkdtemp(path.join(tmpdir(), 'e2ee-no-keychain-'));
    try {
      await expect(
        createKeyStore({ dir, safeStorage: setup.noKeychain }).load()
      ).rejects.toMatchObject({
        name: E2EE_SEARCH_KEYCHAIN_UNAVAILABLE_ERROR_NAME,
        reason: 'no-encryption',
      });
      expect(await readdir(dir)).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
