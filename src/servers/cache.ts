import { webContents, type WebContents } from 'electron';

import { summarizeError } from '../e2eeSearch/errorSummary';
import { loggers } from '../logging/scopes';
import { listen } from '../store';
import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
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

// The clears that also remove the search data of a session, so a clear that
// keeps the catch-up times does not write them back while or after one runs.
const searchDataRemovals = new WeakMap<
  object,
  { started: number; running: number }
>();

// Logging out must end every login in the partition, including an SSO page or
// an embedded app on another origin, so the whole session storage goes. The
// workspace catch-up times survive when the page can hand them over.
export const clearWebviewStorageDeletingLoginData = async (
  guestWebContents: WebContents,
  keepSearchMetadataForWorkspace?: string
) => {
  if (!guestWebContents) return;
  const { session } = guestWebContents;
  const removals = searchDataRemovals.get(session) ?? {
    started: 0,
    running: 0,
  };
  searchDataRemovals.set(session, removals);
  const removing = keepSearchMetadataForWorkspace === undefined;
  if (removing) {
    removals.started += 1;
    removals.running += 1;
  }
  const removalsAtStart = removals.started;
  const removalRanAtStart = removals.running > (removing ? 1 : 0);
  const resume = suspendImageAnimationViewers(session);
  try {
    await clearDeletingLoginData(
      guestWebContents,
      keepSearchMetadataForWorkspace,
      () => !removalRanAtStart && removals.started === removalsAtStart
    );
  } finally {
    if (removing) removals.running -= 1;
    resume();
  }
};

const clearDeletingLoginData = async (
  guestWebContents: WebContents,
  keepSearchMetadataForWorkspace: string | undefined,
  mayRestore: () => boolean
) => {
  await guestWebContents.session.clearCache();
  const workspace =
    keepSearchMetadataForWorkspace === undefined
      ? undefined
      : canonicalWorkspace(keepSearchMetadataForWorkspace);
  let kept: SyncTime[] = [];
  if (workspace) {
    try {
      kept = await readSearchIndexMetadata(guestWebContents, workspace);
    } catch (error) {
      warnMetadataNotKept(error);
    }
  }
  await guestWebContents.session.clearStorageData();
  if (workspace && kept.length > 0 && mayRestore()) {
    try {
      await runInWorkspacePage(
        guestWebContents,
        `(() => {
    if (location.origin !== ${JSON.stringify(new URL(workspace).origin)}) {
      throw new Error('wrong origin');
    }
    for (const [key, value] of ${JSON.stringify(kept)}) {
      localStorage.setItem(key, value);
    }
  })()`
      );
    } catch (error) {
      warnMetadataNotKept(error);
    }
  }
  reloadAfterStorageWipe(guestWebContents);
};

const warnMetadataNotKept = (error: unknown): void => {
  loggers.e2eeSearch.warn(
    'local search metadata not kept after a login data clear',
    summarizeError(error)
  );
};

// Match the web client's workspace identity, not a route within the workspace.
const canonicalWorkspace = (workspaceUrl: string): string | undefined => {
  try {
    const url = new URL(workspaceUrl);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return undefined;
    }
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url.href;
  } catch {
    return undefined;
  }
};

const PAGE_SCRIPT_TIMEOUT_MS = 3_000;
// Page code cannot replace the storage functions of an isolated world, and the
// world still shares the page's storage.
const SEARCH_METADATA_WORLD_ID = 1032;

const runInWorkspacePage = async (
  guestWebContents: WebContents,
  code: string
): Promise<unknown> => {
  // Electron holds the script while the page loads, so a stuck page never answers.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('local storage script timed out')),
      PAGE_SCRIPT_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([
      guestWebContents.executeJavaScriptInIsolatedWorld(
        SEARCH_METADATA_WORLD_ID,
        [{ code }]
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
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

type SyncTime = [key: string, value: string];

const SYNC_TIME_PREFIX = 'E2EESearch_SyncedAt_v2_';
const MAX_KEPT_SYNC_TIMES = 100;
const MAX_SYNC_TIME_KEY_LENGTH = 2_048;
const MAX_SYNC_TIME_VALUE_LENGTH = 64;

// The page result is untrusted: keep only a positive time scoped to exactly
// this workspace and a user.
const isSyncTimeOf =
  (workspace: string) =>
  (entry: unknown): entry is SyncTime => {
    if (!Array.isArray(entry) || entry.length !== 2) return false;
    const [key, value]: unknown[] = entry;
    if (
      typeof key !== 'string' ||
      typeof value !== 'string' ||
      key.length > MAX_SYNC_TIME_KEY_LENGTH ||
      value.length > MAX_SYNC_TIME_VALUE_LENGTH ||
      !key.startsWith(SYNC_TIME_PREFIX)
    ) {
      return false;
    }
    const suffix = key.slice(SYNC_TIME_PREFIX.length);
    try {
      const scope: unknown = JSON.parse(suffix);
      if (
        !Array.isArray(scope) ||
        scope.length !== 2 ||
        scope[0] !== workspace ||
        typeof scope[1] !== 'string' ||
        !scope[1] ||
        JSON.stringify(scope) !== suffix
      ) {
        return false;
      }
    } catch {
      return false;
    }
    const time = Number(value);
    return Number.isFinite(time) && time > 0;
  };

// Keep the valid catch-up times of this workspace. The retained sealed index
// needs them, so the next open does not index every room again.
// A page on another origin, such as an SSO page, holds no workspace metadata.
const readSearchIndexMetadata = async (
  guestWebContents: WebContents,
  workspace: string
): Promise<SyncTime[]> => {
  const result = await runInWorkspacePage(
    guestWebContents,
    `(() => {
    if (location.origin !== ${JSON.stringify(new URL(workspace).origin)}) {
      throw new Error('wrong origin');
    }
    const prefix = ${JSON.stringify(SYNC_TIME_PREFIX)};
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(prefix))
      .map((key) => [key, localStorage.getItem(key)]);
  })()`
  );
  if (!Array.isArray(result)) return [];
  return result.filter(isSyncTimeOf(workspace)).slice(0, MAX_KEPT_SYNC_TIMES);
};

export const handleClearCacheDialog = () => {
  listen(CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED, async (action) => {
    const guestWebContents = webContents.fromId(action.payload);
    if (!guestWebContents) {
      return;
    }
    await clearWebviewStorageKeepingLoginData(guestWebContents);
  });

  // The local search opt-in stays, like on a logout, unless the user also
  // chose to remove the search data.
  listen(CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED, async (action) => {
    const guestWebContents = webContents.fromId(action.payload);
    if (!guestWebContents) {
      return;
    }
    const serverUrl = getServerUrlByWebContentsId(action.payload);
    if (serverUrl) {
      await logOutFromServer(guestWebContents, serverUrl);
    }
    await clearWebviewStorageDeletingLoginData(guestWebContents, serverUrl);
  });

  // The user also asked to remove the local search data, so no catch-up time
  // of the workspace stays.
  listen(
    CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
    async (action) => {
      const guestWebContents = webContents.fromId(action.payload);
      if (!guestWebContents) {
        return;
      }
      const serverUrl = getServerUrlByWebContentsId(action.payload);
      if (serverUrl) {
        await logOutFromServer(guestWebContents, serverUrl);
      }
      await clearWebviewStorageDeletingLoginData(guestWebContents);
    }
  );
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
    await clearWebviewStorageDeletingLoginData(guestWebContents, url);
  });
};
