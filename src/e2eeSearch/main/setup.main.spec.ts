import path from 'node:path';

import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
  SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
  SIDE_BAR_REMOVE_SERVER_CLICKED,
} from '../../ui/actions';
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
};
const mockHost = {
  open: jest.fn(async () => ({
    schemaVersion: 1,
    encryptedAtRest: false,
    store: 'snapshot',
  })),
  close: jest.fn(async () => undefined),
  discard: jest.fn(async () => undefined),
  indexIds: jest.fn(() => []),
  call: jest.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
};
const mockStatsCalls: {
  limitOf: (indexId: string) => unknown;
  isEncryptedAtRest: (indexId: string) => unknown;
}[] = [];
const mockIpc: { endUserSession?: jest.Mock; isIndexOpen?: jest.Mock } = {};
const mockSettings: { file?: string; store?: E2EESearchSettingsStore } = {};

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
  disposeBeforeQuit: jest.fn(),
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
  loadOwnedIndexKey: async () => ({
    persistent: false,
    reason: 'keychain-timeout',
    key: Buffer.alloc(32),
  }),
}));

jest.mock('../ipc', () => {
  const actual = jest.requireActual('../ipc');
  return {
    ...actual,
    createE2EESearchIpcHandler: (deps: unknown) => {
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

jest.mock('../settingsStore', () => {
  const actual = jest.requireActual('../settingsStore');
  return {
    createE2EESearchSettingsStore: () => {
      mockSettings.store = actual.createE2EESearchSettingsStore({
        read: async () => mockSettings.file,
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

  it('removes the settings and the index of a removed server', async () => {
    listener(SIDE_BAR_REMOVE_SERVER_CLICKED)({
      type: SIDE_BAR_REMOVE_SERVER_CLICKED,
      payload: SERVER,
    });
    await flush();

    expect(mockSettings.store!.get(SERVER, 'u1').enabled).toBe(false);
    expect(mockLimiter.removeServer).toHaveBeenCalledWith(serverDir);
  });

  it('shows no at-rest state or limit of an index after it closes', async () => {
    const requestStats = async () => {
      listener(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED)({
        type: SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
      });
      await flush();
      return mockStatsCalls[mockStatsCalls.length - 1];
    };
    const { indexId } = await setup.openE2EESearchIndex(SERVER, 'u1');

    const open = await requestStats();
    expect(open.isEncryptedAtRest(indexId)).toBe(false);
    expect(open.limitOf(indexId)).toMatchObject({ reason: 'keychain-timeout' });

    await setup.getE2EESearchHost().close(indexId);

    const closed = await requestStats();
    expect(closed.isEncryptedAtRest(indexId)).toBeUndefined();
    expect(closed.limitOf(indexId)).toBeUndefined();
  });
});
