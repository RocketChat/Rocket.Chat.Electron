import { webContents, type WebContents } from 'electron';

import { listen } from '../store';
import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED,
  CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../ui/actions';
import {
  getServerUrlByWebContentsId,
  getWebContentsByServerUrl,
} from '../ui/main/serverView';
import { suspendImageAnimationViewers } from '../ui/main/serverView/imageAnimation';
import { decodeUrlUserInfo, getServerLoadUrl } from './common';
import type { Server } from './common';
import { reloadAfterStorageWipe } from './reloadAfterStorageWipe';

export const clearWebviewStorageKeepingLoginData = async (
  guestWebContents: WebContents
) => {
  if (!guestWebContents) return;
  await guestWebContents.session.clearCache();
  await guestWebContents.session.clearStorageData({
    storages: [
      'cookies',
      'indexdb',
      'filesystem',
      'shadercache',
      'serviceworkers',
      'cachestorage',
    ],
  });
  reloadAfterStorageWipe(guestWebContents);
};

export const clearWebviewStorageDeletingLoginData = async (
  guestWebContents: WebContents
) => {
  if (!guestWebContents) return;
  const resume = suspendImageAnimationViewers(guestWebContents.session);
  try {
    await guestWebContents.session.clearCache();
    await guestWebContents.session.clearStorageData();
    reloadAfterStorageWipe(guestWebContents);
  } finally {
    resume();
  }
};

const SERVER_LOGOUT_TIMEOUT_MS = 3000;

// The web client keeps its credentials under these keys on 8.x and 9.x, in
// sessionStorage when the server forgets the session on window close.
const READ_LOGIN_CREDENTIALS = `(() => {
  for (const storage of [localStorage, sessionStorage]) {
    const token = storage.getItem('Meteor.loginToken');
    const userId = storage.getItem('Meteor.userId');
    if (token && userId) return { token, userId };
  }
  return null;
})()`;

// A workspace URL saved without a trailing slash still keeps its subpath.
const getLogoutUrl = (serverUrl: string): string => {
  const base = new URL(getServerLoadUrl(serverUrl));
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  return new URL('api/v1/logout', base).toString();
};

// The logout URL has the origin of the workspace, so it can carry the
// workspace's own basic-auth credentials.
const getBasicAuthHeader = (serverUrl: string): Record<string, string> => {
  const { protocol, username, password } = new URL(serverUrl);
  // Never send a reusable password in clear text.
  if (protocol !== 'https:' || (!username && !password)) return {};
  const userInfo = `${decodeUrlUserInfo(username)}:${decodeUrlUserInfo(password)}`;
  return {
    Authorization: `Basic ${Buffer.from(userInfo).toString('base64')}`,
  };
};

// Ends the session on the server too, so that the deleted token stops working.
// Best effort: the server can be offline and the page can hang, and neither
// may keep the local login data from being deleted.
const logOutFromServer = async (
  guestWebContents: WebContents,
  serverUrl: string
): Promise<void> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_LOGOUT_TIMEOUT_MS);
  const aborted = new Promise<null>((resolve) =>
    controller.signal.addEventListener('abort', () => resolve(null), {
      once: true,
    })
  );
  try {
    const credentials: { token: string; userId: string } | null =
      await Promise.race([
        guestWebContents.executeJavaScript(READ_LOGIN_CREDENTIALS),
        aborted,
      ]);
    if (!credentials) return;
    const response = await guestWebContents.session.fetch(
      getLogoutUrl(serverUrl),
      {
        method: 'POST',
        headers: {
          'X-Auth-Token': credentials.token,
          'X-User-Id': credentials.userId,
          ...getBasicAuthHeader(serverUrl),
        },
        credentials: 'omit',
        // The token headers must never follow a redirect to another origin.
        redirect: 'error',
        cache: 'no-store',
        signal: controller.signal,
      }
    );
    if (!response.ok) {
      console.warn('[clearCache] server logout failed: HTTP', response.status);
    }
  } catch (error) {
    console.warn(
      '[clearCache] server logout failed:',
      error instanceof Error ? error.message : error
    );
  } finally {
    clearTimeout(timer);
  }
};

export const handleClearCacheDialog = () => {
  listen(CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED, async (action) => {
    const guestWebContents = webContents.fromId(action.payload);
    if (!guestWebContents) {
      return;
    }
    await clearWebviewStorageKeepingLoginData(guestWebContents);
  });

  listen(CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED, async (action) => {
    const guestWebContents = webContents.fromId(action.payload);
    if (!guestWebContents) {
      return;
    }
    const serverUrl = getServerUrlByWebContentsId(action.payload);
    if (serverUrl) {
      await logOutFromServer(guestWebContents, serverUrl);
    }
    await clearWebviewStorageDeletingLoginData(guestWebContents);
  });
};

const previousUserLoggedInByUrl = new Map<
  Server['url'],
  Server['userLoggedIn']
>();

export const handleUserLoggedOutDataClearing = (): void => {
  // "Delete login session" deletes the login data itself. The logout that the
  // page reports next is its result, and a second wipe and reload would hit
  // the login page while it connects to the server.
  listen(CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED, (action) => {
    for (const url of previousUserLoggedInByUrl.keys()) {
      if (getWebContentsByServerUrl(url)?.id === action.payload) {
        previousUserLoggedInByUrl.set(url, false);
      }
    }
  });

  listen(WEBVIEW_USER_LOGGED_IN, async (action) => {
    const { url, userLoggedIn } = action.payload;
    const wasLoggedIn = previousUserLoggedInByUrl.get(url);
    previousUserLoggedInByUrl.set(url, userLoggedIn);

    if (wasLoggedIn !== true || userLoggedIn !== false) {
      return;
    }

    const guestWebContents = getWebContentsByServerUrl(url);
    if (!guestWebContents) {
      return;
    }
    await clearWebviewStorageDeletingLoginData(guestWebContents);
  });
};
