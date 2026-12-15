import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { app, type Session, type WebContents } from 'electron';

import { DEEP_LINKS_SERVER_ADDED } from '../deepLinks/actions';
import { writeFileAtomic } from '../e2eeSearch/writeFileAtomic';
import { loggers } from '../logging/scopes';
import { listen } from '../store';
import {
  ADD_SERVER_VIEW_SERVER_ADDED,
  WEBVIEW_SERVER_VERSION_UPDATED,
} from '../ui/actions';
import { getWebContentsByServerUrl } from '../ui/main/serverView';

// Old web clients wrote decrypted E2EE last messages into their IndexedDB
// store cache. Chromium keeps the old bytes in its LevelDB files after the
// page overwrites or deletes them, and only a main-process clear removes
// them. The clear runs one time per server, only when the origin's
// IndexedDB holds nothing but caches that the web client rebuilds, and only
// when the web client no longer writes decrypted text into that cache.

export type PurgeState = Record<string, 'blocked' | 'waiting' | 'purged'>;

type ReadState = () => Promise<PurgeState>;
type WriteState = (state: PurgeState) => Promise<void>;

const ISOLATED_WORLD_ID = 1031;
const METEOR_IMPORT_CACHE = 'MeteorDynamicImportCache';

const originOf = (url: string): string | undefined => {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
};

// localforage names its database after `document.baseURI`.
export const isCacheOnlyIndexedDb = (
  names: string[],
  serverUrl: string
): boolean => {
  const serverOrigin = originOf(serverUrl);
  return names.every(
    (name) =>
      name === METEOR_IMPORT_CACHE ||
      (serverOrigin !== undefined && originOf(name) === serverOrigin)
  );
};

const statePath = (): string =>
  join(app.getPath('userData'), 'web-client-cache-purge.json');

const readStateFile: ReadState = async () => {
  try {
    return JSON.parse(await readFile(statePath(), 'utf8')) as PurgeState;
  } catch {
    return {};
  }
};

// A crash during the write must not leave half a file, which reads as no
// state and purges every server again.
const writeStateFile: WriteState = async (state) => {
  await writeFileAtomic(statePath(), JSON.stringify(state));
};

// Runs in an isolated world of the server page. It opens only databases
// that already exist, and it returns the page origin, the database names and
// whether a cached room or subscription still holds a decrypted E2EE last
// message (an old web client writes those again, so a purge would not last).
// A database that it cannot read fails the inspection, so no purge runs.
// No message text leaves the page.
const INSPECT_SCRIPT = `(async () => {
  const names = (await indexedDB.databases()).map((db) => db.name);
  const isDecrypted = (record) =>
    !!record && typeof record === 'object' && !!record.lastMessage &&
    record.lastMessage.t === 'e2e' && record.lastMessage.e2e === 'done';
  const readAll = (name) => new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('keyvaluepairs')) { db.close(); resolve([]); return; }
      const all = db.transaction('keyvaluepairs', 'readonly').objectStore('keyvaluepairs').getAll();
      all.onerror = () => { db.close(); reject(all.error); };
      all.onsuccess = () => { db.close(); resolve(all.result); };
    };
  });
  let decrypted = false;
  for (const name of names) {
    if (name === location.origin + '/' || name.startsWith(location.origin + '/')) {
      const values = await readAll(name);
      decrypted = decrypted || values.some((value) =>
        !!value && Array.isArray(value.records) && value.records.some(isDecrypted));
    }
  }
  return { origin: location.origin, names, decrypted };
})()`;

export type WebClientDatabases = {
  origin: string;
  names: string[];
  decrypted: boolean;
};

// `undefined` means: purge now.
export const nextPurgeState = (
  current: PurgeState[string] | undefined,
  { names, decrypted }: WebClientDatabases,
  serverUrl: string
): PurgeState[string] | undefined => {
  if (!isCacheOnlyIndexedDb(names, serverUrl)) {
    return 'blocked';
  }
  if (decrypted) {
    return 'waiting';
  }
  return current === 'purged' ? 'purged' : undefined;
};

const isWebClientDatabases = (value: unknown): value is WebClientDatabases =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as WebClientDatabases).origin === 'string' &&
  Array.isArray((value as WebClientDatabases).names) &&
  (value as WebClientDatabases).names.every((n) => typeof n === 'string') &&
  typeof (value as WebClientDatabases).decrypted === 'boolean';

type GuestWebContents = Pick<
  WebContents,
  'executeJavaScriptInIsolatedWorld' | 'reload'
> & { session: Pick<Session, 'clearStorageData'> };

// Purges of two servers share one state file. Each read and each
// read-modify-write waits for the write before it, so no server reads a file
// that another server is writing, or drops the other's entry.
let stateWrites: Promise<void> = Promise.resolve();
const readServerStates = (readState: ReadState): Promise<PurgeState> => {
  const read = stateWrites.then(readState);
  stateWrites = read.then(
    () => undefined,
    () => undefined
  );
  return read;
};
const setServerState = (
  readState: ReadState,
  writeState: WriteState,
  serverUrl: string,
  value: PurgeState[string],
  { keepExisting = false }: { keepExisting?: boolean } = {}
): Promise<void> => {
  const write = stateWrites.then(async () => {
    const state = await readState();
    if (keepExisting && state[serverUrl] !== undefined) return;
    await writeState({ ...state, [serverUrl]: value });
  });
  stateWrites = write.catch(() => undefined);
  return write;
};

// A clear issued before the page uses its partition left the bytes on disk in
// the app, so the clear runs on the live session and the page reloads.
const purge = async (
  serverUrl: string,
  origin: string,
  guestWebContents: GuestWebContents,
  readState: ReadState,
  writeState: WriteState
): Promise<void> => {
  const result: unknown =
    await guestWebContents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [
      { code: INSPECT_SCRIPT },
    ]);
  // A page of another origin, such as an SSO page, tells nothing about the
  // server's databases.
  if (!isWebClientDatabases(result) || result.origin !== origin) {
    return;
  }

  const state = await readServerStates(readState);
  const next = nextPurgeState(state[serverUrl], result, serverUrl);
  if (next === 'blocked') {
    loggers.servers.warn(
      'IndexedDB has a database that is not a cache; old cache bytes kept',
      { serverUrl, databases: result.names.length }
    );
  }
  if (next === undefined) {
    await guestWebContents.session.clearStorageData({
      origin,
      storages: ['indexdb'],
    });
    try {
      await setServerState(readState, writeState, serverUrl, 'purged');
    } catch (error) {
      purgedWebviews.add(guestWebContents);
      throw error;
    } finally {
      // A page that keeps running without its database crashes later.
      guestWebContents.reload();
    }
    return;
  }
  if (state[serverUrl] !== next) {
    await setServerState(readState, writeState, serverUrl, next);
  }
};

// Each page load reports the server version more than one time. One purge per
// server at a time, so the page does not lose its database twice.
const purgesInProgress = new Set<string>();
// A purge whose state could not be saved still reloads the page. The next
// load of that webview must not purge again, or a state file that cannot be
// written reloads the page without end.
const purgedWebviews = new WeakSet<GuestWebContents>();

export const purgeWebClientCacheOnce = async (
  serverUrl: string,
  guestWebContents: GuestWebContents,
  readState: ReadState,
  writeState: WriteState
): Promise<void> => {
  const origin = originOf(serverUrl);
  if (
    !origin ||
    purgesInProgress.has(serverUrl) ||
    purgedWebviews.has(guestWebContents)
  ) {
    return;
  }
  purgesInProgress.add(serverUrl);
  try {
    await purge(serverUrl, origin, guestWebContents, readState, writeState);
  } finally {
    purgesInProgress.delete(serverUrl);
  }
};

export const setupWebClientCachePurge = (): void => {
  // A server added now has no cache of an old web client: the removal of a
  // server clears its storage. So its first page does not need a purge, or
  // the reload that comes with it. The add form also accepts a server that is
  // already in the app, so a server with a webview or a saved entry keeps its
  // pending purge.
  const markAdded = ({ payload: url }: { payload: string }) => {
    if (getWebContentsByServerUrl(url)) return;
    setServerState(readStateFile, writeStateFile, url, 'purged', {
      keepExisting: true,
    }).catch((error: unknown) =>
      loggers.servers.warn('Old IndexedDB cache state not saved', error)
    );
  };
  listen(ADD_SERVER_VIEW_SERVER_ADDED, markAdded);
  listen(DEEP_LINKS_SERVER_ADDED, markAdded);

  listen(WEBVIEW_SERVER_VERSION_UPDATED, async ({ payload: { url } }) => {
    const guestWebContents = getWebContentsByServerUrl(url);
    if (!guestWebContents || guestWebContents.isDestroyed()) {
      return;
    }
    try {
      await purgeWebClientCacheOnce(
        url,
        guestWebContents,
        readStateFile,
        writeStateFile
      );
    } catch (error) {
      loggers.servers.warn('Old IndexedDB cache purge failed', error);
    }
  });
};
