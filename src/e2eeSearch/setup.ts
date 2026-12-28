import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { app, ipcMain, safeStorage, session, utilityProcess } from 'electron';
import type { IpcMainInvokeEvent, Session } from 'electron';

import { handle } from '../ipc/main';
import { markExpectedError } from '../logging/expectedErrors';
import { loggers } from '../logging/scopes';
import { serializeCertificate } from '../navigation/main';
import { dispatch, listen, select } from '../store';
import {
  CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
  E2EE_SEARCH_INDEX_STATS_UPDATED,
  E2EE_SEARCH_SETTINGS_VIEW_CHANGED,
  SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED,
  SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED,
  SETTINGS_WINDOW_SECTION_REQUESTED,
  SIDE_BAR_REMOVE_SERVER_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../ui/actions';
import {
  createDevTestKeySafeStorage,
  DEV_TEST_KEY_FILE_NAME,
} from './devTestKey';
import { summarizeError } from './errorSummary';
import { createSearchHost, disposeBeforeQuit } from './host';
import type { SearchHost, WorkerTransport } from './host';
import { indexLimitOf } from './indexLimit';
import type { IndexLimit } from './indexLimit';
import {
  createE2EESearchIpcHandler,
  E2EE_SEARCH_CHANNEL,
  e2eeSearchUnavailableResult,
} from './ipc';
import { isActuallyPackaged, selectAppKeySource } from './keySource';
import { createKeyStore, E2EESearchKeychainUnavailableError } from './keyStore';
import {
  collectIndexStats,
  createUserIndexLimiter,
  E2EESearchUserIndexLimitError,
  indexDirOf,
  serverDirName,
  serverDirsOf,
  userDirName,
} from './lifecycle';
import {
  E2EESearchOwnerKeyChangedError,
  fingerprintPublicKey,
  loadOwnedIndexKey,
} from './ownerKey';
import type { OwnerKeyFingerprint } from './ownerKey';
import { normalizeSettings, toRoomStatus } from './settings';
import {
  createE2EESearchSettingsBridge,
  E2EE_SEARCH_SETTINGS_CHANNEL,
} from './settingsBridge';
import { createE2EESearchSettingsStore } from './settingsStore';
import { isSettingsWindow, updateServerSettings } from './settingsUpdate';
import {
  createTrustedCertificateVerifyProc,
  createUserCheckFetch,
} from './trustedCertificate';
import type {
  E2EESearchOpenResult,
  E2EESearchRoomState,
  E2EESearchRoomStatus,
  E2EESearchServerSettings,
  E2EESearchIndexUnavailableReason,
} from './types';
import {
  fetchServerPublicKey,
  NO_KEY_RETRY_DELAYS_MS,
  readLoginTokenScript,
  verifyServerUserId,
} from './verifyUser';
import { workerEnvOf } from './workerEnv';
import type { WorkerOpenResult } from './workerProtocol';
import { writeFileAtomic } from './writeFileAtomic';

// A quit waits at most this long for the last snapshot.
const QUIT_SAVE_TIMEOUT_MS = 5_000;

const WORKER_FILE_NAME = 'e2eeSearchWorker.js';

const spawnUtilityWorker = (): WorkerTransport => {
  const child = utilityProcess.fork(
    path.join(app.getAppPath(), 'app', WORKER_FILE_NAME),
    [],
    {
      serviceName: 'Rocket.Chat E2EE Search',
      env: workerEnvOf(process.env, isActuallyPackaged),
    }
  );
  return {
    postMessage: (request) => child.postMessage(request),
    onMessage: (listener) => child.on('message', listener),
    onExit: (listener) => child.on('exit', listener),
    kill: () => {
      child.kill();
    },
  };
};

let host: SearchHost | undefined;

// For Settings: the limit of each index that the worker opened, and the
// reason of each index whose last open the keychain refused. The reasons
// only inform: each open asks the keychain again.
const indexLimits = new Map<string, IndexLimit>();
const unavailableIndexes = new Map<string, E2EESearchIndexUnavailableReason>();

// Settings shows no state of an index that is not open any more.
const forgetIndexState = (indexId: string) => {
  indexLimits.delete(indexId);
};

// Settings drops the refused opens of an index, or of every index under a
// folder, when a logout, an opt-out, a wipe or a clear ends them. The next
// open asks the keychain again.
const forgetUnavailable = (dir: string) => {
  for (const indexId of unavailableIndexes.keys()) {
    if (indexId === dir || indexId.startsWith(dir + path.sep)) {
      unavailableIndexes.delete(indexId);
    }
  }
};

export const getE2EESearchHost = (): SearchHost => {
  if (!host) {
    const created = createSearchHost({
      spawn: spawnUtilityWorker,
      onSaveError: (_indexId, error) =>
        loggers.e2eeSearch.warn('snapshot save failed', summarizeError(error)),
    });
    host = {
      ...created,
      close: (indexId) =>
        created.close(indexId).then(() => forgetIndexState(indexId)),
      discard: (indexId) =>
        created.discard(indexId).finally(() => forgetIndexState(indexId)),
    };
  }
  return host;
};

// The index folder: one folder for each server, with
// one sub-folder for each user.
const getIndexRootDir = (): string =>
  path.join(app.getPath('userData'), 'e2ee-search');

export const getServerIndexDir = (serverUrl: string): string =>
  path.join(getIndexRootDir(), serverDirName(serverUrl));

export const getIndexDir = (serverUrl: string, userId: string): string =>
  indexDirOf(getIndexRootDir(), serverUrl, userId);

// A dev build with ROCKETCHAT_E2EE_SEARCH_NO_KEYCHAIN=true never asks the
// keychain: the key store sees no encryption, so each open answers
// `unavailable`. QA uses it to see that state on macOS.
export const noKeychain: Parameters<typeof createKeyStore>[0]['safeStorage'] = {
  isAsyncEncryptionAvailable: async () => false,
  encryptStringAsync: () => Promise.reject(new Error('no keychain')),
  decryptStringAsync: () => Promise.reject(new Error('no keychain')),
  getSelectedStorageBackend: () => 'unknown',
};

// A dev build with ROCKETCHAT_E2EE_SEARCH_DEV_TEST_KEY=true wraps the index
// key with a random key in a file of the dev profile instead of the keychain
// (devTestKey.ts). The encrypted snapshot is still written.
// One instance for the app, so that two first opens cannot create two keys.
let devTestKeyStorage:
  | ReturnType<typeof createDevTestKeySafeStorage>
  | undefined;

const getSafeStorage = () => {
  // A build-time constant: rollup.config.mjs replaces the env read below
  // with `true` only in a development build. In a production build the
  // condition is a constant false, so rollup drops the dev key code and the
  // packaged app does not contain it. Without the replace (a spec), the value
  // is a string or undefined, never `true`, so the switches stay off.
  if ((process.env.E2EE_SEARCH_DEV_KEY_SWITCHES as unknown) === true) {
    switch (selectAppKeySource(process.env.NODE_ENV, process.env)) {
      case 'no-keychain':
        return noKeychain;
      case 'dev-test-key':
        devTestKeyStorage ??= createDevTestKeySafeStorage(
          path.join(app.getPath('userData'), DEV_TEST_KEY_FILE_NAME)
        );
        return devTestKeyStorage;
      default:
        break;
    }
  }
  return safeStorage;
};

// One limiter for the app: it keeps one plain user index for each server,
// and the sealed indexes next to it.
let userIndexLimiter: ReturnType<typeof createUserIndexLimiter> | undefined;
const getUserIndexLimiter = () => {
  userIndexLimiter ??= createUserIndexLimiter({
    host: {
      indexIds: () => getE2EESearchHost().indexIds(),
      discard: (indexId) => getE2EESearchHost().discard(indexId),
      close: (indexId) => getE2EESearchHost().close(indexId),
      clear: (indexId, onClosed) =>
        getE2EESearchHost().clear(indexId, onClosed),
    },
    // An index sealed by a wrap key survives a logout.
    isSealed: (indexDir) =>
      createKeyStore({
        dir: indexDir,
        safeStorage: getSafeStorage(),
      }).isSealed(),
    // The reducer removes the server before the removal listener runs.
    isServerKnown: (serverDir) =>
      select(({ servers }) => servers).some(
        ({ url }) => getServerIndexDir(url) === serverDir
      ),
  });
  return userIndexLimiter;
};

export const openE2EESearchIndex = async (
  serverUrl: string,
  userId: string,
  wrapKey?: Buffer,
  ownerKey?: OwnerKeyFingerprint
): Promise<{ indexId: string; result: E2EESearchOpenResult }> => {
  const dir = getIndexDir(serverUrl, userId);
  return getUserIndexLimiter()
    .admit(getServerIndexDir(serverUrl), userDirName(userId), async () => {
      // An index of an old E2EE key is replaced.
      // The wrap key is used once and not kept in memory.
      let indexKey;
      try {
        indexKey = await loadOwnedIndexKey({
          dir,
          ownerKey,
          host: getE2EESearchHost(),
          loadKey: () =>
            createKeyStore({ dir, safeStorage: getSafeStorage() }).load({
              wrapKey,
            }),
          onOwnerKeyChanged: () => {
            getE2EESearchHost().notifyIndexEvent(dir, { type: 'lost' });
            loggers.e2eeSearch.info(
              'index replaced',
              summarizeError(new E2EESearchOwnerKeyChangedError())
            );
          },
        });
      } catch (error) {
        if (!(error instanceof E2EESearchKeychainUnavailableError)) throw error;
        const { reason } = error;
        loggers.e2eeSearch.warn(
          'keychain cannot protect the index key, no index opened',
          { reason }
        );
        unavailableIndexes.set(dir, reason);
        return { indexId: dir, result: e2eeSearchUnavailableResult(reason) };
      } finally {
        wrapKey?.fill(0);
      }
      unavailableIndexes.delete(dir);
      // The worker and the host each keep their own copy of the index key,
      // so this one is zeroed when the open ends.
      const { store, fileStoreError, indexLost, ...result } =
        (await getE2EESearchHost()
          .open(dir, {
            userId,
            dir,
            indexKey,
          })
          .finally(() => indexKey.key.fill(0))) as WorkerOpenResult;
      if (fileStoreError) {
        loggers.e2eeSearch.warn(
          'file store did not open, using the snapshot store',
          summarizeError(fileStoreError)
        );
      }
      // `indexLost` marks an open that dropped the old index, for example at a
      // schema change, so a log shows why every room is indexed again.
      loggers.e2eeSearch.info('index opened', {
        store,
        ...(indexLost && { indexLost }),
      });
      const limit = indexLimitOf({ store, fileStoreError });
      indexLimits.set(dir, limit);
      return {
        indexId: dir,
        result: {
          ...result,
          store: limit.store,
          ...(limit.reason && { limitedReason: limit.reason }),
        },
      };
    })
    .catch((error: unknown) => {
      // The limit is a state that Settings explains, not an app failure.
      if (error instanceof E2EESearchUserIndexLimitError) {
        loggers.e2eeSearch.warn('no room for another user index');
        unavailableIndexes.set(dir, 'user-limit');
        throw markExpectedError(error);
      }
      throw error;
    });
};

// The server of a sender: only the main frame of a known server webview has
// one, and only while that frame shows a page of the server's origin.
const resolveServerUrl = ({
  sender,
  senderFrame,
}: IpcMainInvokeEvent): string | undefined => {
  if (sender.getType() !== 'webview') return undefined;
  if (!senderFrame || senderFrame !== sender.mainFrame) return undefined;
  const serverUrl = select(({ servers }) => servers).find(
    (server) => server.webContentsId === sender.id
  )?.url;
  if (!serverUrl) return undefined;
  try {
    return new URL(senderFrame.url).origin === new URL(serverUrl).origin
      ? serverUrl
      : undefined;
  } catch {
    return undefined;
  }
};

// Settings asks for stats on a timer, and a request can start before the
// last one ends. Only the latest request dispatches, so older stats that
// end later cannot replace newer ones.
let latestStatsRequest = 0;

const publishIndexStats = async (): Promise<void> => {
  latestStatsRequest += 1;
  const request = latestStatsRequest;
  try {
    const stats = await collectIndexStats({
      host: getE2EESearchHost(),
      rootDir: getIndexRootDir(),
      serverUrls: select(({ servers }) => servers).map(({ url }) => url),
      limitOf: (indexId) => indexLimits.get(indexId),
      unavailable: unavailableIndexes,
    });
    if (request !== latestStatsRequest) return;
    dispatch({ type: E2EE_SEARCH_INDEX_STATS_UPDATED, payload: stats });
  } catch (error) {
    loggers.e2eeSearch.warn('index stats failed', summarizeError(error));
  }
};

const trustedCertificatesOf = () =>
  select(({ trustedCertificates }) => trustedCertificates);

// An in-memory session for the user check of each host and port with a
// certificate that the user trusted (trustedCertificate.ts). Only these
// requests use it.
const trustedCertificateSessions = new Map<string, Session>();
const getTrustedCertificateSession = (host: string): Session => {
  let trustedSession = trustedCertificateSessions.get(host);
  if (!trustedSession) {
    trustedSession = session.fromPartition(
      `e2ee-search-trusted-certificate:${host}`
    );
    trustedSession.setCertificateVerifyProc(
      createTrustedCertificateVerifyProc({
        host,
        trustedCertificates: trustedCertificatesOf,
        serializeCertificate,
      })
    );
    trustedCertificateSessions.set(host, trustedSession);
  }
  return trustedSession;
};

// The login session of the sender webview, for the requests that ask the
// server about the user.
const serverRequestsOf = (event: IpcMainInvokeEvent, serverUrl: string) => {
  const { sender } = event;
  return {
    readLoginToken: () =>
      sender.executeJavaScript(readLoginTokenScript(serverUrl)),
    // The webview's own session first, so its proxy and client certificate
    // apply to the check.
    fetch: createUserCheckFetch({
      webviewFetch: (url, init) => sender.session.fetch(url, init),
      trustedFetch: (url, init) =>
        getTrustedCertificateSession(new URL(url).host).fetch(url, init),
      hasTrustedCertificate: (host) =>
        typeof trustedCertificatesOf()[host] === 'string',
    }),
  };
};

const getSettingsFile = (): string =>
  path.join(app.getPath('userData'), 'e2ee-search-settings.json');

const settingsStore = createE2EESearchSettingsStore({
  read: () =>
    readFile(getSettingsFile(), 'utf8').catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return undefined;
      throw error;
    }),
  write: async (contents) => {
    await writeFileAtomic(getSettingsFile(), contents);
  },
  onWriteError: (error) =>
    loggers.e2eeSearch.warn('settings save failed', summarizeError(error)),
});

// The status of the indexed rooms of one user, read from the index that a
// page holds open. Undefined when no page holds it open, or a read fails.
const roomStatusOf = async (
  serverUrl: string,
  userId: string,
  rids: string[],
  isIndexOpen: (indexId: string) => boolean
): Promise<Record<string, E2EESearchRoomStatus> | undefined> => {
  const indexId = getIndexDir(serverUrl, userId);
  if (rids.length === 0 || !isIndexOpen(indexId)) return undefined;
  try {
    // shortcut: one worker call per room; batch them in the worker if users
    // index hundreds of rooms.
    const states = await Promise.all(
      rids.map(
        (rid) =>
          getE2EESearchHost().call(indexId, 'getRoomState', rid) as Promise<
            E2EESearchRoomState | undefined
          >
      )
    );
    return Object.fromEntries(
      rids.map((rid, i) => [rid, toRoomStatus(states[i])])
    );
  } catch (error) {
    loggers.e2eeSearch.warn('room status read failed', summarizeError(error));
    return undefined;
  }
};

const settingsViewOf = (
  isIndexOpen: (indexId: string) => boolean
): Promise<E2EESearchServerSettings[]> =>
  Promise.all(
    select(({ servers }) => servers).map(async ({ url, title }) => {
      const userId = settingsStore.currentUserOf(url);
      if (userId === undefined) {
        return {
          serverUrl: url,
          title: title || url,
          settings: normalizeSettings(undefined),
        };
      }
      const settings = settingsStore.get(url, userId);
      const roomStatus = settings.enabled
        ? await roomStatusOf(url, userId, settings.rooms, isIndexOpen)
        : undefined;
      return {
        serverUrl: url,
        title: title || url,
        userId,
        settings,
        rooms: settingsStore.roomNamesOf(url, userId),
        ...(roomStatus && { roomStatus }),
      };
    })
  );

// Settings reads its whole view again at each change, so a page that
// changes room state or names in a loop reaches it at most once per this
// interval. The last change always reaches it.
const VIEW_CHANGE_INTERVAL_MS = 250;
let viewChangeTimer: ReturnType<typeof setTimeout> | undefined;
const notifyViewChanged = () => {
  viewChangeTimer ??= setTimeout(() => {
    viewChangeTimer = undefined;
    dispatch({ type: E2EE_SEARCH_SETTINGS_VIEW_CHANGED });
  }, VIEW_CHANGE_INTERVAL_MS);
};

export const setupE2EESearch = (): void => {
  const settingsLoaded = settingsStore.load().then(
    () => true,
    (error: unknown) => {
      loggers.e2eeSearch.warn('settings load failed', summarizeError(error));
      return false;
    }
  );

  // A quit or a crash can stop the delete of an opt-out, so each start
  // deletes the index of every user whose search is off. Unread settings
  // say nothing about the users, so the sweep then waits for the next start.
  void settingsLoaded.then((loaded) => {
    if (!loaded) return;
    const limiter = getUserIndexLimiter();
    void Promise.all(
      select(({ servers }) => servers).map(({ url }) => {
        const enabledUserDirs = new Set(
          settingsStore.enabledUsersOf(url).map(userDirName)
        );
        return limiter.deleteDisabledUserIndexes(
          getServerIndexDir(url),
          (userDir) => enabledUserDirs.has(userDir)
        );
      })
    )
      .catch((error: unknown) =>
        loggers.e2eeSearch.warn(
          'index delete failed at start',
          summarizeError(error)
        )
      )
      .finally(publishIndexStats);
  });
  const handleCall = createE2EESearchIpcHandler({
    resolveServerUrl: (event) => resolveServerUrl(event as IpcMainInvokeEvent),
    verifyUserId: (event, serverUrl, userId) =>
      verifyServerUserId(
        serverRequestsOf(event as IpcMainInvokeEvent, serverUrl),
        serverUrl,
        userId
      ),
    fetchOwnerKey: async (event, serverUrl, userId) => {
      const publicKey = await fetchServerPublicKey(
        {
          ...serverRequestsOf(event as IpcMainInvokeEvent, serverUrl),
          noKeyRetryDelaysMs: NO_KEY_RETRY_DELAYS_MS,
        },
        serverUrl,
        userId
      );
      // Only an explicit null of the server means "no key".
      return typeof publicKey === 'string'
        ? fingerprintPublicKey(publicKey)
        : publicKey;
    },
    openIndex: openE2EESearchIndex,
    call: (indexId, method, ...args) =>
      getE2EESearchHost().call(indexId, method, ...args),
    close: (indexId) => getE2EESearchHost().close(indexId),
    onIndexEvent: (indexId, listener) =>
      getE2EESearchHost().onIndexEvent(indexId, listener),
    wipeIndex: (indexId) => {
      forgetUnavailable(indexId);
      return getUserIndexLimiter()
        .deleteUserIndex(path.dirname(indexId), indexId)
        .finally(publishIndexStats);
    },
    userIndexId: getIndexDir,
    isEnabled: async (serverUrl, userId) => {
      await settingsLoaded;
      return settingsStore.get(serverUrl, userId).enabled;
    },
    roomsOf: async (serverUrl, userId) => {
      await settingsLoaded;
      return settingsStore.get(serverUrl, userId).rooms;
    },
    logError: (method, error) =>
      loggers.e2eeSearch.error(
        `bridge call ${method} failed`,
        summarizeError(error)
      ),
    logNotOpen: (method) =>
      loggers.e2eeSearch.warn(`bridge call ${method} before the index is open`),
    logRefused: (method, error) =>
      loggers.e2eeSearch.warn(
        `bridge call ${method} refused`,
        summarizeError(error)
      ),
    logOwnerKeyError: (error) =>
      loggers.e2eeSearch.warn('owner key fetch failed', summarizeError(error)),
    onStatusChange: notifyViewChanged,
  });
  ipcMain.handle(E2EE_SEARCH_CHANNEL, (event, method, ...args) =>
    handleCall(event, method, ...args)
  );

  const handleSettingsCall = createE2EESearchSettingsBridge({
    resolveServerUrl: (event) => resolveServerUrl(event as IpcMainInvokeEvent),
    verifyUserId: (event, serverUrl, userId) =>
      verifyServerUserId(
        serverRequestsOf(event as IpcMainInvokeEvent, serverUrl),
        serverUrl,
        userId
      ),
    store: settingsStore,
    openSettings: () =>
      dispatch({
        type: SETTINGS_WINDOW_SECTION_REQUESTED,
        payload: 'localSearch',
      }),
    logError: (method, error) =>
      loggers.e2eeSearch.error(
        `bridge call ${method} failed`,
        summarizeError(error)
      ),
    logRefused: (method, error) =>
      loggers.e2eeSearch.warn(
        `bridge call ${method} refused`,
        summarizeError(error)
      ),
  });
  ipcMain.handle(
    E2EE_SEARCH_SETTINGS_CHANNEL,
    async (event, method, ...args) => {
      await settingsLoaded;
      return handleSettingsCall(event, method, ...args);
    }
  );

  settingsStore.onViewChange(notifyViewChanged);

  // A room removed in Settings leaves an open index at once, not only at
  // the next open.
  settingsStore.onChange(({ serverUrl, userId, settings }) => {
    const indexId = getIndexDir(serverUrl, userId);
    if (!settings.enabled || !handleCall.isIndexOpen(indexId)) return;
    void handleCall
      .removeUnchosenRooms(indexId, serverUrl, userId)
      .catch((error: unknown) =>
        loggers.e2eeSearch.warn('room removal failed', summarizeError(error))
      );
  });

  handle('e2ee-search-settings/get', async (webContents) => {
    if (!isSettingsWindow(webContents)) throw new Error('not allowed');
    await settingsLoaded;
    return settingsViewOf(handleCall.isIndexOpen);
  });

  // Opt-outs whose index delete failed. Each stats request of Settings tries
  // the delete again while the search of the user stays off.
  const failedOptOuts = new Map<string, { url: string; userId: string }>();
  const deleteOptedOutIndex = (url: string, userId: string) => {
    const indexId = getIndexDir(url, userId);
    forgetUnavailable(indexId);
    return getUserIndexLimiter()
      .deleteUserIndex(path.dirname(indexId), indexId)
      .then(
        () => {
          failedOptOuts.delete(indexId);
        },
        (error: unknown) => {
          failedOptOuts.set(indexId, { url, userId });
          loggers.e2eeSearch.warn(
            'index delete failed after an opt-out',
            summarizeError(error)
          );
        }
      )
      .finally(publishIndexStats);
  };
  const retryFailedOptOuts = () => {
    for (const [indexId, { url, userId }] of failedOptOuts) {
      if (settingsStore.get(url, userId).enabled) {
        failedOptOuts.delete(indexId);
      } else {
        void deleteOptedOutIndex(url, userId);
      }
    }
  };

  handle(
    'e2ee-search-settings/update',
    async (webContents, serverUrl, userId, patch) => {
      if (!isSettingsWindow(webContents)) throw new Error('not allowed');
      await settingsLoaded;
      return updateServerSettings(
        {
          store: settingsStore,
          endUserSession: handleCall.endUserSession,
          deleteUserIndex: deleteOptedOutIndex,
        },
        serverUrl,
        userId,
        patch
      );
    }
  );

  listen(SIDE_BAR_REMOVE_SERVER_CLICKED, ({ payload: serverUrl }) => {
    void settingsLoaded.then(() => settingsStore.removeServer(serverUrl));
    // Through the limiter, so an open of the server that waits or
    // runs cannot write the folder again after the delete.
    getUserIndexLimiter()
      .removeServer(getServerIndexDir(serverUrl))
      .catch((error) =>
        loggers.e2eeSearch.warn(
          'index delete failed for a removed server',
          summarizeError(error)
        )
      )
      .finally(publishIndexStats);
  });

  // Clear cache, "Delete login session" with the search data box checked:
  // every index of the server goes, the sealed ones too. Through the
  // limiter, so an open that waits or runs cannot write the folder again.
  listen(
    CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED,
    ({ payload: webContentsId }) => {
      const serverUrl = select(({ servers }) => servers).find(
        (server) => server.webContentsId === webContentsId
      )?.url;
      if (!serverUrl) return;
      // The opt-in and the room list go too, so the next login does not
      // index again. A live page loses its session and must open again,
      // which the removed opt-in refuses.
      handleCall.endUserSession(serverUrl);
      handleSettingsCall.endUserSession(serverUrl);
      void settingsLoaded.then(() => settingsStore.removeServer(serverUrl));
      getUserIndexLimiter()
        .removeServer(getServerIndexDir(serverUrl))
        .catch((error) =>
          loggers.e2eeSearch.warn(
            'index delete failed for a clear cache',
            summarizeError(error)
          )
        )
        .finally(publishIndexStats);
    }
  );

  // A logout deletes the index of the user, unless a wrap key sealed it.
  // Like the login data clear
  // (`handleUserLoggedOutDataClearing`), only a change from logged in to
  // logged out counts. The page sends this signal, so the delete on the next
  // confirmed open of another user is the main guard, not this one.
  const userLoggedInByUrl = new Map<string, boolean | undefined>();
  listen(WEBVIEW_USER_LOGGED_IN, ({ payload: { url, userLoggedIn } }) => {
    const wasLoggedIn = userLoggedInByUrl.get(url);
    userLoggedInByUrl.set(url, userLoggedIn);
    // The next user of the same page must open again. A close of an
    // index that is not open does nothing, so every logout counts here.
    if (userLoggedIn === false) {
      handleCall.endUserSession(url);
      handleSettingsCall.endUserSession(url);
      forgetUnavailable(getServerIndexDir(url));
    }
    if (wasLoggedIn !== true || userLoggedIn !== false) return;
    getUserIndexLimiter()
      .deleteUserIndexes(getServerIndexDir(url))
      .catch((error) =>
        loggers.e2eeSearch.warn(
          'index delete failed after a logout',
          summarizeError(error)
        )
      )
      .finally(publishIndexStats);
  });

  listen(SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED, () => {
    forgetUnavailable(getIndexRootDir());
    // Through the limiter, one server at a time, so an open that waits or
    // runs cannot write the folder again after the clear.
    const limiter = getUserIndexLimiter();
    serverDirsOf(getE2EESearchHost().indexIds(), getIndexRootDir())
      .then((serverDirs) =>
        Promise.all(
          serverDirs.map((serverDir) => limiter.clearServer(serverDir))
        )
      )
      .catch((error) =>
        loggers.e2eeSearch.warn('index clear failed', summarizeError(error))
      )
      .finally(() => {
        handleSettingsCall.resendSettings();
        return publishIndexStats();
      });
  });

  listen(SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED, () => {
    retryFailedOptOuts();
    void publishIndexStats();
  });

  // will-quit runs after the windows close. When an index has unsaved changes,
  // a settings change is not on disk yet (an opt-out must survive the quit),
  // or an index delete is queued (an opt-out must leave no file), hold the
  // quit until all are done, then finish it with app.exit, because a second
  // app.quit() would run every quit listener again.
  app.on('will-quit', (event) => {
    if (
      !host?.hasUnsavedChanges() &&
      !settingsStore.hasPendingWrite() &&
      !userIndexLimiter?.isBusy()
    ) {
      void host?.dispose();
      return;
    }
    event.preventDefault();
    const pending = {
      // The deletes use the host, so the host goes only after them.
      dispose: async () => {
        await userIndexLimiter?.idle();
        const current = host;
        host = undefined;
        await Promise.all([current?.dispose(), settingsStore.flush()]);
      },
    };
    void disposeBeforeQuit(pending, QUIT_SAVE_TIMEOUT_MS, () =>
      loggers.e2eeSearch.warn('quit did not wait for the last index save', {
        timeoutMs: QUIT_SAVE_TIMEOUT_MS,
      })
    ).finally(() => app.exit(0));
  });
};
