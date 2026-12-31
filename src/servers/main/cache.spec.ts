import { EventEmitter } from 'events';
import { runInNewContext } from 'node:vm';

import type { WebContents } from 'electron';
import { webContents } from 'electron';

import { loggers } from '../../logging/scopes';
import { listen } from '../../store';
import type { RootAction } from '../../store/actions';
import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
  CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../../ui/actions';
import {
  getServerUrlByWebContentsId,
  getWebContentsByServerUrl,
} from '../../ui/main/serverView';
import { suspendImageAnimationViewers } from '../../ui/main/serverView/imageAnimation';
import {
  clearWebviewStorageDeletingLoginData,
  handleClearCacheDialog,
  handleUserLoggedOutDataClearing,
} from '../cache';

jest.mock('electron', () => ({
  webContents: { fromId: jest.fn() },
}));

jest.mock('../../logging/scopes', () => ({
  loggers: { e2eeSearch: { warn: jest.fn() } },
}));

jest.mock('../../store', () => ({ listen: jest.fn() }));

jest.mock('../../ui/main/serverView', () => ({
  getServerUrlByWebContentsId: jest.fn(),
  getWebContentsByServerUrl: jest.fn(),
}));

jest.mock('../../ui/main/serverView/imageAnimation', () => ({
  suspendImageAnimationViewers: jest.fn(() => () => undefined),
}));

const workspace = 'https://chat.example.com/';
const consentKey = (url = workspace, userId = 'u1') =>
  `E2EESearch_OptIn_v2_${JSON.stringify([url, userId])}`;
const syncTimeKey = (url = workspace, userId = 'u1') =>
  `E2EESearch_SyncedAt_v2_${JSON.stringify([url, userId])}`;
const preferencesKey = (url = workspace, userId = 'u1') =>
  `E2EESearch_Prefs_v2_${JSON.stringify([url, userId])}`;
const otherStorages = [
  'cookies',
  'indexdb',
  'filesystem',
  'shadercache',
  'serviceworkers',
  'cachestorage',
];

// Execute the production page script against storage with observable mutations.
const createMockWebContents = (
  initial: Record<string, string> = {},
  pageOrigin = 'https://chat.example.com'
) => {
  const localStorage = { ...initial };
  const order: string[] = [];
  const removeItem = jest.fn((key: string) => {
    delete localStorage[key];
  });
  const clear = jest.fn(() => {
    for (const key of Object.keys(localStorage)) removeItem(key);
  });
  const setItem = jest.fn((key: string, value: string) => {
    localStorage[key] = value;
  });
  Object.defineProperties(localStorage, {
    getItem: { value: (key: string) => localStorage[key] ?? null },
    removeItem: { value: removeItem },
    clear: { value: clear },
    setItem: { value: setItem },
  });
  const guest = Object.assign(new EventEmitter(), {
    id: 9,
    session: {
      clearCache: jest.fn().mockResolvedValue(undefined),
      clearStorageData: jest.fn().mockImplementation(async (options) => {
        order.push('clear');
        if (!options?.storages || options.storages.includes('localstorage')) {
          clear();
        }
      }),
    },
    reloadIgnoringCache: jest.fn(() => {
      order.push('reload');
    }),
    executeJavaScript: jest.fn(),
    executeJavaScriptInIsolatedWorld: jest
      .fn()
      .mockImplementation(async (_worldId: number, [{ code }]) => {
        order.push('localstorage');
        return runInNewContext(code, {
          localStorage,
          URL,
          location: { origin: pageOrigin },
        });
      }),
  }) as unknown as WebContents;
  return { guest, localStorage, removeItem, clear, setItem, order };
};

const mockListen = listen as unknown as jest.Mock<
  () => void,
  [string, (action: RootAction) => void]
>;
const mockGetWebContentsByServerUrl =
  getWebContentsByServerUrl as jest.MockedFunction<
    typeof getWebContentsByServerUrl
  >;
const mockGetServerUrlByWebContentsId =
  getServerUrlByWebContentsId as jest.MockedFunction<
    typeof getServerUrlByWebContentsId
  >;

const dispatchAction = async (type: string, payload: unknown) => {
  const [, listener] = mockListen.mock.calls.find(([t]) => t === type)!;
  await listener({ type, payload } as RootAction);
};

const dispatchUserLoggedIn = (userLoggedIn: boolean, url = workspace) =>
  dispatchAction(WEBVIEW_USER_LOGGED_IN, { url, userLoggedIn });

const logOut = async (guest: WebContents, url = workspace) => {
  mockGetWebContentsByServerUrl.mockReturnValue(guest);
  await dispatchUserLoggedIn(true, url);
  await dispatchUserLoggedIn(false, url);
};

describe('servers/cache handleUserLoggedOutDataClearing', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockGetWebContentsByServerUrl.mockReturnValue(undefined);
    handleUserLoggedOutDataClearing();
    await dispatchUserLoggedIn(false);
    mockGetWebContentsByServerUrl.mockClear();
  });

  it('clears login storage and reloads on a logged-in to logged-out transition', async () => {
    const { guest, localStorage } = createMockWebContents({
      'Meteor.loginToken': 'secret',
    });

    await logOut(guest);

    expect(mockGetWebContentsByServerUrl).toHaveBeenCalledWith(workspace);
    expect(localStorage).toEqual({});
    expect(guest.session.clearCache).toHaveBeenCalledTimes(1);
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });

  it('does not clear on the initial logged-out state at startup or attach', async () => {
    const { guest } = createMockWebContents();
    mockGetWebContentsByServerUrl.mockReturnValue(guest);

    // The first event of a workspace that no test sent before.
    await dispatchUserLoggedIn(false, 'https://first.example.com/');

    expect(mockGetWebContentsByServerUrl).not.toHaveBeenCalled();
    expect(guest.session.clearStorageData).not.toHaveBeenCalled();
  });

  it('does not clear on a logged-out to logged-in transition', async () => {
    await dispatchUserLoggedIn(true);
    expect(mockGetWebContentsByServerUrl).not.toHaveBeenCalled();
  });

  it('does nothing when no webContents is found for the workspace', async () => {
    await dispatchUserLoggedIn(true);
    await expect(dispatchUserLoggedIn(false)).resolves.not.toThrow();
    expect(mockGetWebContentsByServerUrl).toHaveBeenCalledWith(workspace);
  });

  it('clears every origin of the partition and writes the scoped catch-up times back', async () => {
    const retained = {
      [syncTimeKey()]: '1234',
      [syncTimeKey(workspace, 'u2_[]"')]: '5678.5',
      [syncTimeKey(workspace, 'a'.repeat(129))]: '1',
    };
    const { guest, localStorage, clear, setItem, order } =
      createMockWebContents({ ...retained, 'Meteor.loginToken': 'secret' });

    await logOut(guest);

    expect(localStorage).toEqual(retained);
    expect(guest.session.clearStorageData).toHaveBeenCalledTimes(1);
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(setItem).toHaveBeenCalledTimes(3);
    for (const [key, value] of Object.entries(retained)) {
      expect(setItem).toHaveBeenCalledWith(key, value);
    }
    expect(order).toEqual(['localstorage', 'clear', 'localstorage', 'reload']);
  });

  it('writes no catch-up times back when a removal of the search data ran during the logout clear', async () => {
    const { guest, localStorage } = createMockWebContents({
      [syncTimeKey()]: '1234',
    });
    const clearStorageData = guest.session.clearStorageData as jest.Mock;
    const clearNow = clearStorageData.getMockImplementation()!;
    let releaseLogoutClear = () => undefined as void;
    clearStorageData.mockImplementationOnce(async (options) => {
      await new Promise<void>((resolve) => {
        releaseLogoutClear = resolve;
      });
      return clearNow(options);
    });

    const loggingOut = clearWebviewStorageDeletingLoginData(guest, workspace);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await clearWebviewStorageDeletingLoginData(guest);
    releaseLogoutClear();
    await loggingOut;

    expect(localStorage).toEqual({});
  });

  it('writes no catch-up times back when a removal of the search data started before the logout clear', async () => {
    const { guest, localStorage } = createMockWebContents({
      [syncTimeKey()]: '1234',
    });
    const clearStorageData = guest.session.clearStorageData as jest.Mock;
    const clearNow = clearStorageData.getMockImplementation()!;
    const releases: (() => void)[] = [];
    clearStorageData.mockImplementation(async (options) => {
      await new Promise<void>((resolve) => {
        releases.push(resolve);
      });
      return clearNow(options);
    });
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

    const removing = clearWebviewStorageDeletingLoginData(guest);
    await tick();
    const loggingOut = clearWebviewStorageDeletingLoginData(guest, workspace);
    await tick();
    expect(releases).toHaveLength(2);
    // The removal wipes first, then the logout clear ends.
    releases[0]();
    await removing;
    releases[1]();
    await loggingOut;

    expect(localStorage).toEqual({});
  });

  it('reads and writes the catch-up times in an isolated world, out of reach of page code', async () => {
    const { guest } = createMockWebContents({
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });

    await logOut(guest);

    expect(guest.executeJavaScript).not.toHaveBeenCalled();
    const isolated = guest.executeJavaScriptInIsolatedWorld as jest.Mock;
    expect(isolated).toHaveBeenCalledTimes(2);
    for (const [worldId] of isolated.mock.calls) {
      expect(worldId).toBeGreaterThan(0);
    }
  });

  it('writes back only valid catch-up times from the page result, up to a limit', async () => {
    const { guest, localStorage } = createMockWebContents();
    const valid = Array.from({ length: 150 }, (_, i): [string, string] => [
      syncTimeKey(workspace, `u${i}`),
      '1234',
    ]);
    const isolated = guest.executeJavaScriptInIsolatedWorld as jest.Mock;
    isolated.mockResolvedValueOnce([
      ['Meteor.loginToken', 'secret'],
      [syncTimeKey(workspace, 'bad-value'), 1234],
      [42, '1234'],
      [syncTimeKey(workspace, 'long-value'), '1'.repeat(100)],
      [syncTimeKey('https://other.example/'), '1234'],
      [syncTimeKey(workspace, 'extra'), '1234', 'extra'],
      [`${syncTimeKey(workspace, 'long-key')}${' '.repeat(5_000)}`, '1234'],
      'junk',
      ...valid,
    ]);

    await logOut(guest);

    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(localStorage).toEqual(Object.fromEntries(valid.slice(0, 100)));
  });

  it('ignores a page result that is not a list', async () => {
    const { guest, localStorage } = createMockWebContents({
      'Meteor.loginToken': 'secret',
    });
    (guest.executeJavaScriptInIsolatedWorld as jest.Mock).mockResolvedValueOnce(
      { [syncTimeKey()]: '1234' }
    );

    await logOut(guest);

    expect(localStorage).toEqual({});
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });

  it('still clears and reloads when the catch-up times cannot be written back', async () => {
    const { guest, localStorage } = createMockWebContents({
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });
    const isolated = guest.executeJavaScriptInIsolatedWorld as jest.Mock;
    const read = isolated.getMockImplementation()!;
    isolated
      .mockImplementationOnce(read)
      .mockRejectedValueOnce(new TypeError('page gone'));

    await logOut(guest);

    expect(localStorage).toEqual({});
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(loggers.e2eeSearch.warn).toHaveBeenCalledWith(
      'local search metadata not kept after a login data clear',
      { name: 'TypeError' }
    );
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });

  it('does not retain legacy, malformed, noncanonical, or unrelated metadata', async () => {
    const invalidScopes: unknown[] = [
      [workspace, ''],
      [workspace, 42],
      [workspace],
      [workspace, 'u1', 'extra'],
      { workspace, userId: 'u1' },
      null,
      ['https://CHAT.EXAMPLE.COM:443/', 'u1'],
      ['https://chat.example.com', 'u1'],
      ['https://user:secret@chat.example.com/', 'u1'],
      [`${workspace}?workspace=other`, 'u1'],
      [`${workspace}#other`, 'u1'],
      ['file:///workspace/', 'u1'],
      ['/workspace/', 'u1'],
      ['https://other.example/', 'u1'],
      [`${workspace}other/`, 'u1'],
      ['http://chat.example.com/', 'u1'],
    ];
    const entries: Record<string, string> = {
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
      'E2EESearch_OptIn_u1': 'true',
      'E2EESearch_SyncedAt_u1': '1234',
      'E2EESearch_SyncedAt_v2_bad': '1234',
      [`E2EESearch_SyncedAt_v2_[ "${workspace}", "u1" ]`]: '1234',
    };
    for (const scope of invalidScopes) {
      entries[`E2EESearch_SyncedAt_v2_${JSON.stringify(scope)}`] = '1234';
    }
    const { guest, localStorage } = createMockWebContents(entries);

    await logOut(guest);

    expect(localStorage).toEqual({ [syncTimeKey()]: '1234' });
  });

  it('removes the search preferences (chosen rooms and pace) of the workspace', async () => {
    const preferences = JSON.stringify({ rooms: ['r1'], pauseSeconds: 3 });
    const { guest, localStorage } = createMockWebContents({
      [preferencesKey()]: preferences,
      [preferencesKey('https://other.example/')]: preferences,
      'E2EESearch_Prefs_v2_bad': preferences,
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });

    await logOut(guest);

    expect(localStorage).toEqual({ [syncTimeKey()]: '1234' });
  });

  it('removes the consent of the workspace', async () => {
    const { guest, localStorage } = createMockWebContents({
      [consentKey()]: 'true',
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });

    await logOut(guest);

    expect(localStorage).toEqual({ [syncTimeKey()]: '1234' });
  });

  it.each(['0', '-1', 'NaN', 'Infinity', '-Infinity', '', ' ', '1234ms'])(
    'removes a catch-up time with the invalid value %j',
    async (value) => {
      const { guest, localStorage } = createMockWebContents({
        [syncTimeKey()]: value,
      });
      await logOut(guest);
      expect(localStorage).toEqual({});
    }
  );

  it('uses the canonical workspace root, not the current page path', async () => {
    const current = 'https://chat.example/a/';
    const retained = {
      [syncTimeKey(current)]: '1234',
    };
    const { guest, localStorage } = createMockWebContents(
      {
        ...retained,
        [syncTimeKey('https://chat.example/b/')]: '5678',
        [syncTimeKey('https://chat.example/a/settings/')]: '5678',
      },
      'https://chat.example'
    );

    await logOut(guest, 'https://CHAT.EXAMPLE:443/a');

    expect(localStorage).toEqual(retained);
  });

  it.each([
    '',
    '/workspace/',
    'file:///workspace/',
    'https://user:secret@chat.example.com/',
    `${workspace}?workspace=other`,
    `${workspace}#other`,
  ])('retains no metadata for an ambiguous workspace %j', async (url) => {
    const { guest, localStorage } = createMockWebContents({
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });
    await logOut(guest, url);
    expect(localStorage).toEqual({});
  });

  it('ends the login session when selective local storage removal fails', async () => {
    const { guest, localStorage } = createMockWebContents({
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });
    (guest.executeJavaScriptInIsolatedWorld as jest.Mock).mockRejectedValue(
      new TypeError('page gone')
    );

    await logOut(guest);

    expect(localStorage).toEqual({});
    expect(loggers.e2eeSearch.warn).toHaveBeenCalledWith(
      'local search metadata not kept after a login data clear',
      { name: 'TypeError' }
    );
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });

  it('clears all storage and reloads when the page never answers the metadata clear', async () => {
    jest.useFakeTimers();
    try {
      const { guest, localStorage } = createMockWebContents({
        [syncTimeKey()]: '1234',
        'Meteor.loginToken': 'secret',
      });
      (guest.executeJavaScriptInIsolatedWorld as jest.Mock).mockReturnValue(
        new Promise(() => undefined)
      );

      const loggingOut = logOut(guest);
      await jest.advanceTimersByTimeAsync(3_000);
      await loggingOut;

      expect(localStorage).toEqual({});
      expect(guest.session.clearStorageData).toHaveBeenCalledWith();
      expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('clears all storage when the page is not on the workspace origin', async () => {
    const { guest, localStorage } = createMockWebContents(
      {
        [syncTimeKey()]: '1234',
        'Meteor.loginToken': 'secret',
      },
      'https://sso.example.com'
    );

    await logOut(guest);

    expect(localStorage).toEqual({});
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });
});

describe('servers/cache handleClearCacheDialog', () => {
  const mockFromId = webContents.fromId as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetServerUrlByWebContentsId.mockReturnValue(workspace);
    handleClearCacheDialog();
  });

  it('retains scoped search metadata when it deletes login data', async () => {
    const retained = {
      [syncTimeKey()]: '1234',
    };
    const { guest, localStorage, setItem } = createMockWebContents({
      ...retained,
      'Meteor.loginToken': 'secret',
    });
    mockFromId.mockReturnValue(guest);

    await dispatchAction(CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED, 9);

    expect(mockFromId).toHaveBeenCalledWith(9);
    expect(mockGetServerUrlByWebContentsId).toHaveBeenCalledWith(9);
    expect(localStorage).toEqual(retained);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
    expect(suspendImageAnimationViewers).toHaveBeenCalledWith(guest.session);
    expect(
      (suspendImageAnimationViewers as jest.Mock).mock.invocationCallOrder[0]
    ).toBeLessThan(
      (guest.session.clearCache as jest.Mock).mock.invocationCallOrder[0]
    );
  });

  it('does not infer the workspace from another page on the same origin', async () => {
    const current = 'https://chat.example/a/';
    const { guest, localStorage } = createMockWebContents(
      {
        [syncTimeKey(current)]: '1234',
        [syncTimeKey('https://chat.example/b/')]: '5678',
        'Meteor.loginToken': 'secret',
      },
      'https://chat.example'
    );
    mockFromId.mockReturnValue(guest);
    mockGetServerUrlByWebContentsId.mockReturnValue(
      'https://CHAT.EXAMPLE:443/a'
    );

    await dispatchAction(CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED, 9);

    expect(localStorage).toEqual({ [syncTimeKey(current)]: '1234' });
  });

  it('clears login data without retaining metadata if the workspace is unknown', async () => {
    const { guest, localStorage } = createMockWebContents({
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    });
    mockFromId.mockReturnValue(guest);
    mockGetServerUrlByWebContentsId.mockReturnValue(undefined);

    await dispatchAction(CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED, 9);

    expect(localStorage).toEqual({});
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });

  it('removes all metadata when the user also requests search-data removal', async () => {
    const { guest, localStorage, order } = createMockWebContents({
      [consentKey()]: 'true',
      [syncTimeKey()]: '1234',
      [consentKey('https://chat.example/b/')]: 'true',
      'E2EESearch_OptIn_u1': 'true',
      'Meteor.loginToken': 'secret',
    });
    mockFromId.mockReturnValue(guest);

    await dispatchAction(
      CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
      9
    );

    expect(localStorage).toEqual({});
    expect(order).toEqual(['clear', 'reload']);
    expect(guest.session.clearStorageData).toHaveBeenCalledWith();
    expect(guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });

  it('leaves login data and search metadata unchanged when it keeps login data', async () => {
    const retained = {
      [syncTimeKey()]: '1234',
      'Meteor.loginToken': 'secret',
    };
    const { guest, localStorage } = createMockWebContents(retained);
    mockFromId.mockReturnValue(guest);

    await dispatchAction(CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED, 9);

    expect(localStorage).toEqual(retained);
    expect(guest.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
    expect(guest.session.clearStorageData).toHaveBeenCalledWith({
      storages: otherStorages,
    });
    expect(guest.reloadIgnoringCache).toHaveBeenCalledTimes(1);
  });

  it.each([
    CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED,
    CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
    CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
  ])(
    'does nothing if the webContents no longer exists for %s',
    async (type) => {
      mockFromId.mockReturnValue(undefined);
      await expect(dispatchAction(type, 9)).resolves.not.toThrow();
      expect(mockGetServerUrlByWebContentsId).not.toHaveBeenCalled();
    }
  );
});

describe('servers/cache handleClearCacheDialog delete login data', () => {
  const mockListen = listen as unknown as jest.Mock<
    () => void,
    [string, (action: RootAction) => Promise<void>]
  >;
  const url = 'https://open.rocket.chat/';
  const webContentsId = 7;
  let calls: string[];

  const createMockWebContents = ({
    executeJavaScript = jest
      .fn()
      .mockResolvedValue({ token: 'secret-token', userId: 'user-id' }),
    fetch = jest.fn().mockResolvedValue({ ok: true }),
  }: {
    executeJavaScript?: jest.Mock;
    fetch?: jest.Mock;
  } = {}): WebContents =>
    Object.assign(new EventEmitter(), {
      executeJavaScript,
      session: {
        fetch: jest.fn((...args) => {
          calls.push('fetch');
          return fetch(...args);
        }),
        clearCache: jest.fn(async () => {
          calls.push('clearCache');
        }),
        clearStorageData: jest.fn(async () => {
          calls.push('clearStorageData');
        }),
      },
      reloadIgnoringCache: jest.fn(),
    }) as unknown as WebContents;

  const clickDeleteLoginData = () => {
    const [, listener] = mockListen.mock.calls.find(
      ([type]) => type === CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED
    )!;
    return listener({
      type: CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
      payload: webContentsId,
    } as any);
  };

  const useWebContents = (guest: WebContents) => {
    (webContents.fromId as jest.Mock).mockReturnValue(guest);
    (getServerUrlByWebContentsId as jest.Mock).mockReturnValue(url);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    calls = [];
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    handleClearCacheDialog();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('logs out on the server before it deletes the local login data', async () => {
    const guest = createMockWebContents();
    useWebContents(guest);

    await clickDeleteLoginData();

    expect(getServerUrlByWebContentsId).toHaveBeenCalledWith(webContentsId);
    expect(guest.session.fetch).toHaveBeenCalledWith(
      'https://open.rocket.chat/api/v1/logout',
      expect.objectContaining({
        method: 'POST',
        headers: { 'X-Auth-Token': 'secret-token', 'X-User-Id': 'user-id' },
        credentials: 'omit',
        redirect: 'error',
      })
    );
    expect(calls).toEqual(['fetch', 'clearCache', 'clearStorageData']);
    expect(guest.reloadIgnoringCache).toHaveBeenCalled();
  });

  it('keeps the subpath and the basic-auth credentials of the workspace', async () => {
    const guest = createMockWebContents();
    (webContents.fromId as jest.Mock).mockReturnValue(guest);
    (getServerUrlByWebContentsId as jest.Mock).mockReturnValue(
      'https://us%40er:p%3Ass@host.example/chat'
    );

    await clickDeleteLoginData();

    expect(guest.session.fetch).toHaveBeenCalledWith(
      'https://host.example/chat/api/v1/logout',
      expect.objectContaining({
        headers: {
          'X-Auth-Token': 'secret-token',
          'X-User-Id': 'user-id',
          'Authorization': `Basic ${Buffer.from('us@er:p:ss').toString('base64')}`,
        },
      })
    );
  });

  it('does not send basic-auth credentials to a plain http workspace', async () => {
    const guest = createMockWebContents();
    (webContents.fromId as jest.Mock).mockReturnValue(guest);
    (getServerUrlByWebContentsId as jest.Mock).mockReturnValue(
      'http://user:pass@host.example/'
    );

    await clickDeleteLoginData();

    expect(guest.session.fetch).toHaveBeenCalledWith(
      'http://host.example/api/v1/logout',
      expect.objectContaining({
        headers: { 'X-Auth-Token': 'secret-token', 'X-User-Id': 'user-id' },
      })
    );
  });

  it('logs a logout that the server rejects and still deletes the local login data', async () => {
    const guest = createMockWebContents({
      fetch: jest.fn().mockResolvedValue({ ok: false, status: 500 }),
    });
    useWebContents(guest);

    await clickDeleteLoginData();

    expect(console.warn).toHaveBeenCalledWith(
      '[clearCache] server logout failed: HTTP',
      500
    );
    expect(calls).toEqual(['fetch', 'clearCache', 'clearStorageData']);
  });

  it('deletes the local login data when the server logout fails', async () => {
    const guest = createMockWebContents({
      fetch: jest
        .fn()
        .mockRejectedValue(new Error('net::ERR_INTERNET_DISCONNECTED')),
    });
    useWebContents(guest);

    await expect(clickDeleteLoginData()).resolves.toBeUndefined();

    expect(calls).toEqual(['fetch', 'clearCache', 'clearStorageData']);
    expect(guest.reloadIgnoringCache).toHaveBeenCalled();
    expect(
      JSON.stringify((console.warn as jest.Mock).mock.calls)
    ).not.toContain('secret-token');
  });

  it('deletes the local login data when the server logout times out', async () => {
    jest.useFakeTimers();
    const guest = createMockWebContents({
      fetch: jest.fn(
        (_url: string, { signal }: { signal: AbortSignal }) =>
          new Promise((_resolve, reject) =>
            signal.addEventListener('abort', () =>
              reject(new Error('The operation was aborted.'))
            )
          )
      ),
    });
    useWebContents(guest);

    const done = clickDeleteLoginData();
    await jest.advanceTimersByTimeAsync(3000);
    await done;

    expect(calls).toEqual(['fetch', 'clearCache', 'clearStorageData']);
  });

  it('deletes the local login data when the page does not answer', async () => {
    jest.useFakeTimers();
    const guest = createMockWebContents({
      executeJavaScript: jest.fn(() => new Promise(() => undefined)),
    });
    useWebContents(guest);

    const done = clickDeleteLoginData();
    await jest.advanceTimersByTimeAsync(3000);
    await done;

    expect(guest.session.fetch).not.toHaveBeenCalled();
    expect(calls).toEqual(['clearCache', 'clearStorageData']);
  });
});
