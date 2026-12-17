import { EventEmitter } from 'events';

import type { WebContents } from 'electron';
import { webContents } from 'electron';

import { listen } from '../../store';
import type { RootAction } from '../../store/actions';
import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../../ui/actions';
import {
  getServerUrlByWebContentsId,
  getWebContentsByServerUrl,
} from '../../ui/main/serverView';
import { suspendImageAnimationViewers } from '../../ui/main/serverView/imageAnimation';
import {
  handleClearCacheDialog,
  handleUserLoggedOutDataClearing,
} from '../cache';

jest.mock('electron', () => ({
  webContents: {
    fromId: jest.fn(),
  },
}));

jest.mock('../../store', () => ({
  listen: jest.fn(),
}));

jest.mock('../../ui/main/serverView', () => ({
  getWebContentsByServerUrl: jest.fn(),
  getServerUrlByWebContentsId: jest.fn(),
}));

jest.mock('../../ui/main/serverView/imageAnimation', () => ({
  suspendImageAnimationViewers: jest.fn(() => () => undefined),
}));

describe('servers/cache handleUserLoggedOutDataClearing', () => {
  const mockListen = listen as unknown as jest.Mock<
    () => void,
    [string, (action: RootAction) => void]
  >;
  const mockGetWebContentsByServerUrl =
    getWebContentsByServerUrl as jest.MockedFunction<
      typeof getWebContentsByServerUrl
    >;

  const url = 'https://open.rocket.chat/';

  const createMockWebContents = (): WebContents =>
    Object.assign(new EventEmitter(), {
      session: {
        clearCache: jest.fn().mockResolvedValue(undefined),
        clearStorageData: jest.fn().mockResolvedValue(undefined),
      },
      reloadIgnoringCache: jest.fn(),
    }) as unknown as WebContents;

  const dispatchUserLoggedIn = async (userLoggedIn: boolean) => {
    const [, listener] = mockListen.mock.calls.find(
      ([type]) => type === WEBVIEW_USER_LOGGED_IN
    )!;
    await listener({
      type: WEBVIEW_USER_LOGGED_IN,
      payload: { url, userLoggedIn },
    } as any);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    handleUserLoggedOutDataClearing();
  });

  it('clears webview storage on a logged-in -> logged-out transition', async () => {
    const mockWebContents = createMockWebContents();
    mockGetWebContentsByServerUrl.mockReturnValue(mockWebContents);

    await dispatchUserLoggedIn(true);
    await dispatchUserLoggedIn(false);

    expect(mockGetWebContentsByServerUrl).toHaveBeenCalledWith(url);
    expect(suspendImageAnimationViewers).toHaveBeenCalledWith(
      mockWebContents.session
    );
    expect(
      (suspendImageAnimationViewers as jest.Mock).mock.invocationCallOrder[0]
    ).toBeLessThan(
      (mockWebContents.session.clearCache as jest.Mock).mock
        .invocationCallOrder[0]
    );
    expect(mockWebContents.session.clearCache).toHaveBeenCalled();
    expect(mockWebContents.session.clearStorageData).toHaveBeenCalledWith();
    expect(mockWebContents.reloadIgnoringCache).toHaveBeenCalled();
  });

  it('does not clear on the initial logged-out state at startup/attach', async () => {
    const mockWebContents = createMockWebContents();
    mockGetWebContentsByServerUrl.mockReturnValue(mockWebContents);

    await dispatchUserLoggedIn(false);

    expect(mockGetWebContentsByServerUrl).not.toHaveBeenCalled();
    expect(mockWebContents.session.clearStorageData).not.toHaveBeenCalled();
  });

  it('does not clear on a logged-out -> logged-in transition', async () => {
    const mockWebContents = createMockWebContents();
    mockGetWebContentsByServerUrl.mockReturnValue(mockWebContents);

    await dispatchUserLoggedIn(false);
    await dispatchUserLoggedIn(true);

    expect(mockGetWebContentsByServerUrl).not.toHaveBeenCalled();
    expect(mockWebContents.session.clearStorageData).not.toHaveBeenCalled();
  });

  it('is a safe no-op when no webContents is found for the url', async () => {
    mockGetWebContentsByServerUrl.mockReturnValue(undefined);

    await dispatchUserLoggedIn(true);
    await expect(dispatchUserLoggedIn(false)).resolves.not.toThrow();

    expect(mockGetWebContentsByServerUrl).toHaveBeenCalledWith(url);
  });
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
