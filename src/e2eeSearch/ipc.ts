import { isExpectedError, markExpectedError } from '../logging/expectedErrors';
import type { OwnerKeyFingerprint } from './ownerKey';
import { SCHEMA_VERSION } from './schema';
import type {
  E2EESearchDoc,
  E2EESearchHit,
  E2EESearchIndexEvent,
  E2EESearchOpenResult,
  E2EESearchRecentPage,
  E2EESearchUnavailableReason,
} from './types';
import {
  E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
  E2EESearchInputError,
  validateDocs,
  validateIds,
  validateQuery,
  validateRecentQuery,
  validateRid,
  validateRoomState,
  validateScope,
} from './validate';
import type { WorkerMethod } from './workerProtocol';

export const E2EE_SEARCH_CHANNEL = 'e2ee-search/call';
export const E2EE_SEARCH_EVENT_CHANNEL = 'e2ee-search/event';
const E2EE_SEARCH_CAPABILITIES = Object.freeze({
  recentCursor: 1,
  lifecycleEvents: 1,
  close: 1,
} as const);

// The methods of `RocketChatDesktop.e2eeSearch`.
export const BRIDGE_METHODS = [
  'open',
  'upsert',
  'remove',
  'removeRoom',
  'listRooms',
  'search',
  'searchRecentPage',
  'getRoomState',
  'setRoomState',
  'stats',
  'wipe',
  'close',
] as const;

export type BridgeMethod = (typeof BRIDGE_METHODS)[number];

const isBridgeMethod = (value: unknown): value is BridgeMethod =>
  typeof value === 'string' &&
  (BRIDGE_METHODS as readonly string[]).includes(value);

// The part of an IPC sender that the handler reads.
export type E2EESearchSender = {
  id: number;
  once(event: 'destroyed', listener: () => void): unknown;
  on(event: 'did-navigate', listener: () => void): unknown;
  send?(channel: string, ...args: unknown[]): void;
};

// The part of an IPC event that the handler reads. The real event also
// carries the sender frame, which `resolveServerUrl` checks.
export type E2EESearchEvent = { sender: E2EESearchSender };

type IpcDeps = {
  // The server of the sender, from the main-process state. Undefined when
  // the sender is not the main frame of a known server webview.
  resolveServerUrl(event: E2EESearchEvent): string | undefined;
  // True only when the server says that the login session of the sender
  // belongs to `userId`. The page names the user, but a script on
  // the page cannot make the server accept the login token of another user.
  verifyUserId(
    event: E2EESearchEvent,
    serverUrl: string,
    userId: string
  ): Promise<boolean>;
  // The fingerprint of the E2EE public key that the server holds for the
  // user, on the login session of the sender. Null only when
  // the server says explicitly that it holds no key, and undefined when the
  // answer cannot tell. Called only after the server confirmed
  // the user.
  fetchOwnerKey(
    event: E2EESearchEvent,
    serverUrl: string,
    userId: string
  ): Promise<OwnerKeyFingerprint>;
  // `wrapKey` comes from the page. Without it, an index whose key is
  // wrapped by a wrap key does not open. `ownerKey` comes from the server:
  // an index of another E2EE key is replaced, and an unknown one (undefined)
  // deletes nothing.
  openIndex(
    serverUrl: string,
    userId: string,
    wrapKey?: Buffer,
    ownerKey?: OwnerKeyFingerprint
  ): Promise<{ indexId: string; result: E2EESearchOpenResult }>;
  call(
    indexId: string,
    method: WorkerMethod,
    ...args: unknown[]
  ): Promise<unknown>;
  close(indexId: string): Promise<void>;
  onIndexEvent?(
    indexId: string,
    listener: (event: E2EESearchIndexEvent) => void
  ): () => void;
  // Deletes the index (snapshot and key file) and closes it. A wipe of the
  // page comes here, not to the worker.
  wipeIndex(indexId: string): Promise<void>;
  // The index id of one user of one server, open or not.
  userIndexId(serverUrl: string, userId: string): string;
  // True when the user turned on E2EE search for this server. The page
  // cannot open an index of a user who did not opt in, or who opted out.
  isEnabled(serverUrl: string, userId: string): boolean | Promise<boolean>;
  // The rooms that the user chose to index. The index holds no other room.
  roomsOf(serverUrl: string, userId: string): string[] | Promise<string[]>;
  // An index opened or closed, or the page changed the state of a room.
  // Settings shows the indexing status of the open indexes.
  onStatusChange?(): void;
  // Gets the full error of a failed call, with the index id. It writes to
  // the main-process log, never to the page.
  logError(method: BridgeMethod, error: unknown): void;
  // A call before the index opens, or after it closes. The page makes such a
  // call at every start, so the handler calls this once per open cycle.
  logNotOpen(method: BridgeMethod): void;
  // Gets the error of an owner key fetch that failed while the open goes on.
  // It writes to the main-process log, never to the page.
  logOwnerKeyError(error: unknown): void;
  // A refused call, at most once per webview and REFUSED_LOG_INTERVAL_MS.
  // `method` is 'unknown' when the page sent no bridge method.
  logRefused?(method: string, error: unknown): void;
};

type Session = {
  serverUrl: string;
  indexId: string;
  unsubscribe?: () => void;
};

const validateArgs = (method: BridgeMethod, args: unknown[]): unknown[] => {
  switch (method) {
    case 'upsert':
      return [validateDocs(args[0])];
    case 'remove':
      return [validateIds(args[0])];
    case 'removeRoom':
    case 'getRoomState':
      return [validateRid(args[0])];
    case 'search':
      return [validateQuery(args[0])];
    case 'searchRecentPage':
      return [validateRecentQuery(args[0])];
    case 'setRoomState':
      return [validateRid(args[0]), validateRoomState(args[1])];
    default:
      return [];
  }
};

// The errors that the page can read: their messages name no path, no index
// id and no user. The worker sends errors back as name and message only.
const PAGE_ERROR_NAMES = new Set([
  'E2EESearchInputError',
  // The page learns only that its wrap key does not open the index.
  E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
  'E2EESearchQuotaError',
]);

export const E2EE_SEARCH_GENERIC_ERROR = 'E2EE search call failed';

// The calls that one webview can have in flight at a time. All
// servers share one worker, so a page that sends calls without a limit
// would make the search of every other server wait behind them.
export const MAX_CALLS_IN_FLIGHT_PER_WEBVIEW = 32;

// A page can send refused calls without a limit, so the log gets one line
// per webview in this time.
export const REFUSED_LOG_INTERVAL_MS = 60_000;

// Electron logs each rejected call at error level with its stack. A
// refused call is not an app failure, and a failure was logged where it
// happened, so the rejection is marked expected and gets a short line.
export const createRefusedCallLog = (
  isMethod: (value: unknown) => boolean,
  log?: (method: string, error: unknown) => void
) => {
  const loggedAt = new Map<number, number>();
  return {
    refuse(senderId: number, method: unknown, error: unknown) {
      if (!(error instanceof Error) || isExpectedError(error)) return;
      markExpectedError(error);
      const now = Date.now();
      const last = loggedAt.get(senderId);
      if (last !== undefined && now - last < REFUSED_LOG_INTERVAL_MS) return;
      loggedAt.set(senderId, now);
      log?.(isMethod(method) ? String(method) : 'unknown', error);
    },
    forget: (senderId: number) => {
      loggedAt.delete(senderId);
    },
  };
};

// Other errors (worker, SQLite, file system, keychain) can carry the index
// folder, which names the userData path and the server hash.
const toPageError = (
  deps: IpcDeps,
  method: BridgeMethod,
  error: unknown
): Error => {
  if (error instanceof Error && PAGE_ERROR_NAMES.has(error.name)) return error;
  // The code that threw an expected error logged it.
  if (isExpectedError(error)) {
    return markExpectedError(new Error(E2EE_SEARCH_GENERIC_ERROR));
  }
  deps.logError(method, error);
  return new Error(E2EE_SEARCH_GENERIC_ERROR);
};

// The wrap key that the page sent. IPC gives main its own copy
// of the bytes, so main zeroes it when the call ends, on every path.
const zeroPageWrapKey = (scope: unknown) => {
  if (typeof scope !== 'object' || scope === null) return;
  const { wrapKey } = scope as { wrapKey?: unknown };
  if (wrapKey instanceof Uint8Array) wrapKey.fill(0);
};

// The answer to an open with no wrap key for a user whose server
// holds an E2EE key, or cannot tell. No index is open.
export const E2EE_SEARCH_LOCKED_RESULT: E2EESearchOpenResult = Object.freeze({
  schemaVersion: SCHEMA_VERSION,
  locked: true,
});

// The answer to an open that the OS keychain cannot protect. No index is
// open, and the next open asks the keychain again.
export const e2eeSearchUnavailableResult = (
  unavailable: E2EESearchUnavailableReason
): E2EESearchOpenResult =>
  Object.freeze({ schemaVersion: SCHEMA_VERSION, unavailable });

export const E2EE_SEARCH_LOCKED_ERROR = 'E2EE search index is locked';

const E2EE_SEARCH_OFF_ERROR = 'E2EE search is off for this user';

const VOID_METHODS = new Set<BridgeMethod>([
  'upsert',
  'remove',
  'removeRoom',
  'setRoomState',
  'wipe',
]);

// Runs in the main process for each bridge call. The server comes from the
// sender, never from the page, so one server cannot reach the index of
// another server: each server and user has its own index id (folder).
export const createE2EESearchIpcHandler = (deps: IpcDeps) => {
  const sessions = new Map<number, Session>();
  const refusedCalls = createRefusedCallLog(isBridgeMethod, deps.logRefused);
  // The index of a page close that could not save it. The index stays open,
  // so the next close of the page tries again.
  const failedCloses = new Map<number, Session>();
  // The webviews whose last open returned `locked`. Their calls
  // fail with the locked error until an open with the wrap key.
  const lockedSenders = new Set<number>();
  // The webviews whose not-open call is already logged in this open cycle.
  const notOpenLogged = new Set<number>();
  // The user id that each document opened. A script on the page cannot
  // switch the document to the index of another user: only an open that the
  // server confirms for the page's login token can. A navigation or a reload
  // starts a new document, which can bind again.
  const boundUserIds = new Map<number, string>();
  // Each write to `boundUserIds` gives the binding of the document a new
  // version. An open or a wipe compares it with the version at its start,
  // because a switch to C and back to A makes the bound user match again.
  // The versions come from one counter, so a webview id that comes back
  // cannot get an old version.
  const bindingVersions = new Map<number, number>();
  let bindingWrites = 0;
  const bindUser = (senderId: number, userId: string) => {
    boundUserIds.set(senderId, userId);
    bindingVersions.set(senderId, ++bindingWrites);
  };
  const unbindUser = (senderId: number) => {
    boundUserIds.delete(senderId);
    bindingVersions.set(senderId, ++bindingWrites);
  };

  // Each set holds an id only while its webview lives, or while an open of
  // a destroyed webview is still in flight.
  const watched = new Set<number>();
  const destroyed = new Set<number>();
  const pendingOpens = new Map<number, number>();
  // One token for each document of a live webview. A navigation gives the
  // webview a new token, so an open that started in the old document
  // cannot give its index to the new one.
  const documents = new Map<number, object>();
  const documentOf = (senderId: number) => {
    let token = documents.get(senderId);
    if (!token) {
      token = {};
      documents.set(senderId, token);
    }
    return token;
  };
  // A destroyed webview has no token: the `destroyed` set handles it.
  const isStale = (senderId: number, token: object) =>
    documents.has(senderId) && documents.get(senderId) !== token;
  // A confirmed open of another user took the document while this open
  // ran. A destroyed webview has no binding: the `destroyed` set handles it.
  const lostBinding = (senderId: number, userId: string) => {
    const bound = boundUserIds.get(senderId);
    return bound !== undefined && bound !== userId;
  };

  // True while a page has the index open. Only then can main read it.
  const isIndexOpen = (indexId: string) =>
    [...sessions.values()].some((session) => session.indexId === indexId);

  // Ends the session of the webview, for any server or only for `serverUrl`,
  // and starts a new open cycle. Returns the ended session. The caller
  // decides what happens to its index.
  const detachSession = (senderId: number, serverUrl?: string) => {
    notOpenLogged.delete(senderId);
    lockedSenders.delete(senderId);
    const session = sessions.get(senderId);
    if (!session) return undefined;
    if (serverUrl !== undefined && session.serverUrl !== serverUrl) {
      return undefined;
    }
    sessions.delete(senderId);
    session.unsubscribe?.();
    deps.onStatusChange?.();
    return session;
  };

  const closeSession = (senderId: number) => {
    const session = detachSession(senderId);
    if (session && !isIndexOpen(session.indexId)) {
      void deps.close(session.indexId).catch(() => undefined);
    }
  };

  // A session belongs to one document. A reload, a navigation or the end of
  // the webview closes it, so the next page must call open again.
  const watch = (sender: E2EESearchSender) => {
    if (watched.has(sender.id)) return;
    watched.add(sender.id);
    sender.on('did-navigate', () => {
      documents.set(sender.id, {});
      unbindUser(sender.id);
      closeSession(sender.id);
    });
    sender.once('destroyed', () => {
      watched.delete(sender.id);
      documents.delete(sender.id);
      senderServers.delete(sender.id);
      if (pendingOpens.has(sender.id)) destroyed.add(sender.id);
      boundUserIds.delete(sender.id);
      bindingVersions.delete(sender.id);
      failedCloses.delete(sender.id);
      refusedCalls.forget(sender.id);
      closeSession(sender.id);
    });
  };

  // The server of each webview that called open, so a logout signal of a
  // server reaches its documents.
  const senderServers = new Map<number, string>();

  // The web client can log a user out and another user in without a
  // navigation. A logout then ends the document's session like a reload
  // does: the index closes, the user binding goes, and an open in flight
  // for the old user gets no session.
  const endUserSession = (serverUrl: string) => {
    for (const [senderId, url] of senderServers) {
      if (url !== serverUrl) continue;
      if (documents.has(senderId)) documents.set(senderId, {});
      unbindUser(senderId);
      closeSession(senderId);
    }
  };

  // An E2E key reset while E2EE is locked. The page has no wrap
  // key, so no index is open, but the new E2E key cannot open the old index
  // and no file of it must stay. The server must confirm the user, like an
  // open does, and the document binds to that user. The
  // page gets no more power than an open and a wipe with the right key: it
  // can delete only the index of its own logged-in user.
  const wipeClosedIndex = async (
    event: E2EESearchEvent,
    serverUrl: string,
    scope: unknown
  ): Promise<undefined> => {
    const { sender } = event;
    const { userId, wrapKey } = validateScope(scope);
    // A wipe does not use the wrap key.
    wrapKey?.fill(0);
    watch(sender);
    const token = documentOf(sender.id);
    // A user that differs from the bound user can only come from a login of
    // another user on the same document (`loginWithToken`). As for an open,
    // the server must confirm that user before the wipe switches the
    // document.
    const bindingAtStart = bindingVersions.get(sender.id);
    let owned: boolean | 'failed';
    try {
      owned = (await deps.verifyUserId(event, serverUrl, userId)) === true;
    } catch (error) {
      deps.logError('wipe', error);
      owned = 'failed';
    }
    // An open or a wipe that the server confirmed changed the binding while
    // this check ran. The answer can be older than that login, so the wipe
    // must not take the document back. A document that went away while the
    // check ran has no token any more, and gets no wipe either.
    if (
      documents.get(sender.id) !== token ||
      bindingVersions.get(sender.id) !== bindingAtStart
    ) {
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    if (owned !== true) {
      throw new Error(
        owned === 'failed'
          ? E2EE_SEARCH_GENERIC_ERROR
          : 'E2EE search index refused: the login session is missing, expired or of another user'
      );
    }
    const current = boundUserIds.get(sender.id);
    bindUser(sender.id, userId);
    if (current !== undefined && current !== userId) {
      // The server confirmed that the document now belongs to `userId`. The
      // session of the other user ends like at a logout: its index closes
      // (the worker zeroes the key), and an open in flight for that user
      // gets no session (`lostBinding`).
      closeSession(sender.id);
    }
    senderServers.set(sender.id, serverUrl);
    await deps
      .wipeIndex(deps.userIndexId(serverUrl, userId))
      .catch((error: unknown) => {
        throw toPageError(deps, 'wipe', error);
      });
    return undefined;
  };

  // The web client logs out. The index of this webview closes with a save
  // and stays on disk, and the call returns when the worker closed it. An
  // open in flight gets no session, like after a logout signal. The user
  // binding stays: only a navigation or the desktop logout signal ends it.
  const closeIndex = async (
    sender: E2EESearchSender,
    serverUrl: string
  ): Promise<undefined> => {
    watch(sender);
    if (documents.has(sender.id)) documents.set(sender.id, {});
    const failed = failedCloses.get(sender.id);
    failedCloses.delete(sender.id);
    const session =
      detachSession(sender.id, serverUrl) ??
      (failed?.serverUrl === serverUrl ? failed : undefined);
    if (!session || isIndexOpen(session.indexId)) return undefined;
    await deps.close(session.indexId).catch((error: unknown) => {
      failedCloses.set(sender.id, session);
      throw toPageError(deps, 'close', error);
    });
    return undefined;
  };

  // A wipe with a user scope deletes the open index only when the scope
  // names the user of that index. A scope of another user (a login with no
  // logout) goes through the server check, and never deletes the open index
  // of the bound user.
  const wipesOpenIndex = (
    senderId: number,
    serverUrl: string,
    scope: unknown
  ) => {
    const session = sessions.get(senderId);
    const scopedUserId =
      typeof scope === 'object' && scope !== null
        ? (scope as { userId?: unknown }).userId
        : undefined;
    return (
      session !== undefined &&
      session.serverUrl === serverUrl &&
      scopedUserId === boundUserIds.get(senderId)
    );
  };

  // Removes from the index the rooms that the user no longer chose in Settings.
  const removeUnchosenRooms = async (
    indexId: string,
    serverUrl: string,
    userId: string
  ) => {
    const chosen = new Set(await deps.roomsOf(serverUrl, userId));
    const indexed = (await deps.call(indexId, 'listRooms')) as string[];
    await Promise.all(
      indexed
        .filter((rid) => !chosen.has(rid))
        .map((rid) => deps.call(indexId, 'removeRoom', rid))
    );
  };

  // The page writes only the rooms that the user chose in Settings.
  const chosenRoomsOf = async (senderId: number, serverUrl: string) => {
    const userId = boundUserIds.get(senderId);
    return new Set(
      userId === undefined ? [] : await deps.roomsOf(serverUrl, userId)
    );
  };

  // The calls of each webview that have not returned yet.
  const callsInFlight = new Map<number, number>();

  const handleCall = async (
    event: E2EESearchEvent,
    serverUrl: string,
    method: BridgeMethod,
    args: unknown[]
  ): Promise<unknown> => {
    const { sender } = event;
    if (method === 'open') {
      const { userId, wrapKey } = validateScope(args[0]);
      watch(sender);
      senderServers.set(sender.id, serverUrl);
      if (typeof args[1] === 'string') documents.set(sender.id, {});
      const token = documentOf(sender.id);
      const boundUserId = boundUserIds.get(sender.id);
      // The web client can log another user in on the same document with no
      // logout (`loginWithToken`). The open of that user switches the
      // document only after the server confirms the user. Until then, the
      // binding and the session of the bound user stay.
      const switchesUser = boundUserId !== undefined && boundUserId !== userId;
      // Bind before the open finishes, so two opens cannot race.
      const newBinding = boundUserId === undefined;
      if (newBinding) bindUser(sender.id, userId);
      const bindingAtStart = bindingVersions.get(sender.id);
      pendingOpens.set(sender.id, (pendingOpens.get(sender.id) ?? 0) + 1);
      try {
        let owned: boolean | 'failed';
        try {
          owned = (await deps.verifyUserId(event, serverUrl, userId)) === true;
        } catch (error) {
          deps.logError(method, error);
          owned = 'failed';
        }
        // The old document is gone, and the new one keeps its own binding.
        if (isStale(sender.id, token)) {
          throw new Error(E2EE_SEARCH_GENERIC_ERROR);
        }
        if (owned !== true) {
          // A refused claim does not bind the document, so the real user
          // can still open. A confirmed switch can bind another user while
          // this check runs, and that binding stays.
          if (newBinding && boundUserIds.get(sender.id) === userId) {
            unbindUser(sender.id);
          }
          throw new Error(
            owned === 'failed'
              ? E2EE_SEARCH_GENERIC_ERROR
              : 'E2EE search index refused: the login session is missing, expired or of another user'
          );
        }
        // An open or a wipe that the server confirmed bound another user
        // while this check ran. The answer can be older than that login, so
        // this open must not take the document back.
        if (
          bindingVersions.get(sender.id) !== bindingAtStart &&
          lostBinding(sender.id, userId)
        ) {
          throw new Error(E2EE_SEARCH_GENERIC_ERROR);
        }
        if (switchesUser && boundUserIds.get(sender.id) !== userId) {
          // The server confirmed that the document now belongs to `userId`.
          // The document ends the session of the other user like a logout
          // does: its index closes (the worker zeroes the key), and an open
          // in flight for that user gets no session (`lostBinding`). A
          // reload gives the page the same power, so the switch gives it no
          // more.
          bindUser(sender.id, userId);
          closeSession(sender.id);
        }
        // The page opens at every start, so a user who is not opted in is
        // an expected state, not a failure.
        if (!(await deps.isEnabled(serverUrl, userId))) {
          throw markExpectedError(new Error(E2EE_SEARCH_OFF_ERROR));
        }
        // A server that cannot tell the key only leaves the open as it was
        // before the key check: nothing is deleted.
        const ownerKey = await deps
          .fetchOwnerKey(event, serverUrl, userId)
          .catch((error: unknown) => {
            deps.logOwnerKeyError(error);
            return undefined;
          });
        if (isStale(sender.id, token) || lostBinding(sender.id, userId)) {
          throw new Error(E2EE_SEARCH_GENERIC_ERROR);
        }
        // The index of a user with an E2EE key opens only sealed
        // by the wrap key. The server, not the page, tells whether the user
        // has a key, and an unknown answer counts as a key (fail closed).
        // Before E2EE unlock the page has no wrap key, so no index opens, no
        // key file is made and no index file is written. A key file that is
        // not sealed yet is sealed at the next open with the wrap key
        // (keyStore.ts).
        if (!wrapKey && ownerKey !== null) {
          if (isStale(sender.id, token) || lostBinding(sender.id, userId)) {
            throw new Error(E2EE_SEARCH_GENERIC_ERROR);
          }
          closeSession(sender.id);
          if (!destroyed.has(sender.id)) lockedSenders.add(sender.id);
          return E2EE_SEARCH_LOCKED_RESULT;
        }
        const { indexId, result } = await deps
          .openIndex(serverUrl, userId, wrapKey, ownerKey)
          .catch((error: unknown) => {
            throw toPageError(deps, method, error);
          });
        // No index opened, so the data calls fail as for no open index.
        if (result.unavailable) {
          if (isStale(sender.id, token) || lostBinding(sender.id, userId)) {
            throw new Error(E2EE_SEARCH_GENERIC_ERROR);
          }
          closeSession(sender.id);
          return result;
        }
        // An opt-out that deleted the index while it opened must not leave
        // the index open, or its folder on disk.
        if (!(await deps.isEnabled(serverUrl, userId))) {
          await deps
            .wipeIndex(indexId)
            .catch((error: unknown) => deps.logError(method, error));
          throw markExpectedError(new Error(E2EE_SEARCH_OFF_ERROR));
        }
        // A room removed in Settings while no page held the index open
        // still has rows. A failed removal does not stop the open.
        await removeUnchosenRooms(indexId, serverUrl, userId).catch(
          (error: unknown) => deps.logError(method, error)
        );
        if (isStale(sender.id, token) || lostBinding(sender.id, userId)) {
          if (!isIndexOpen(indexId)) {
            await deps.close(indexId).catch(() => undefined);
          }
          throw new Error(E2EE_SEARCH_GENERIC_ERROR);
        }
        const previous = sessions.get(sender.id);
        previous?.unsubscribe?.();
        if (previous && previous.indexId !== indexId) {
          await deps.close(previous.indexId).catch(() => undefined);
        }
        const session: Session = { serverUrl, indexId };
        sessions.set(sender.id, session);
        deps.onStatusChange?.();
        const eventToken = args[1];
        const supportsEvents =
          typeof eventToken === 'string' &&
          /^[a-f0-9]{32}$/.test(eventToken) &&
          typeof sender.send === 'function' &&
          typeof deps.onIndexEvent === 'function';
        if (supportsEvents) {
          session.unsubscribe = deps.onIndexEvent!(indexId, (indexEvent) => {
            if (
              sessions.get(sender.id) !== session ||
              isStale(sender.id, token) ||
              destroyed.has(sender.id)
            )
              return;
            sender.send?.(E2EE_SEARCH_EVENT_CHANNEL, eventToken, indexEvent);
          });
        }
        lockedSenders.delete(sender.id);
        // The webview can end while the index opens.
        if (destroyed.has(sender.id)) closeSession(sender.id);
        return supportsEvents
          ? { ...result, capabilities: E2EE_SEARCH_CAPABILITIES }
          : result;
      } finally {
        // The open used the wrap key once, or did not reach the
        // index. Either way, no copy stays in memory.
        wrapKey?.fill(0);
        const pending = (pendingOpens.get(sender.id) ?? 1) - 1;
        if (pending > 0) {
          pendingOpens.set(sender.id, pending);
        } else {
          pendingOpens.delete(sender.id);
          destroyed.delete(sender.id);
        }
      }
    }

    const session = sessions.get(sender.id);
    if (method === 'close') return closeIndex(sender, serverUrl);
    if (
      method === 'wipe' &&
      args[0] !== undefined &&
      !wipesOpenIndex(sender.id, serverUrl, args[0])
    ) {
      return wipeClosedIndex(event, serverUrl, args[0]);
    }
    if (!session || session.serverUrl !== serverUrl) {
      // The expected state is logged here, once per open cycle. Electron
      // would log the rejection with its stack, so the console skips it.
      watch(sender);
      if (!notOpenLogged.has(sender.id)) {
        notOpenLogged.add(sender.id);
        deps.logNotOpen(method);
      }
      throw markExpectedError(
        new Error(
          lockedSenders.has(sender.id)
            ? E2EE_SEARCH_LOCKED_ERROR
            : 'E2EE search index is not open'
        )
      );
    }
    if (method === 'wipe') {
      // The page that opened the index can already remove every row of it.
      // The key file goes too, so after an E2E key reset the new wrap key
      // opens a new index. The user binding stays, and the page can open
      // the same user again.
      detachSession(sender.id);
      await deps.wipeIndex(session.indexId).catch((error: unknown) => {
        throw toPageError(deps, method, error);
      });
      return undefined;
    }
    let callArgs = validateArgs(method, args);
    if (method === 'upsert') {
      const chosen = await chosenRoomsOf(sender.id, serverUrl);
      callArgs = [
        (callArgs[0] as E2EESearchDoc[]).filter(({ rid }) => chosen.has(rid)),
      ];
      if ((callArgs[0] as E2EESearchDoc[]).length === 0) return undefined;
    }
    // A room removed in Settings keeps its rows until a removal succeeds, so
    // the query gets the chosen rooms and fills its limit from them only.
    if (method === 'search' || method === 'searchRecentPage') {
      callArgs = [
        ...callArgs,
        [...(await chosenRoomsOf(sender.id, serverUrl))],
      ];
    }
    // The progress of a removed room would skip the docs that upsert
    // dropped, if the user adds the room again.
    if (
      method === 'setRoomState' &&
      !(await chosenRoomsOf(sender.id, serverUrl)).has(callArgs[0] as string)
    ) {
      return undefined;
    }
    const value = await deps
      .call(session.indexId, method, ...callArgs)
      .catch((error: unknown) => {
        throw toPageError(deps, method, error);
      });
    if (method === 'setRoomState' || method === 'removeRoom') {
      deps.onStatusChange?.();
    }
    if (VOID_METHODS.has(method)) return undefined;
    // A switch to another user, a logout or a navigation can end the session
    // while the call runs. The answer comes from the index of that session,
    // so the page, which can belong to another user now, does not get it.
    if (sessions.get(sender.id) !== session) {
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    // Settings can remove a room while the query runs, so no answer shows a
    // room that is not chosen now.
    if (method !== 'search' && method !== 'searchRecentPage') return value;
    const chosen = await chosenRoomsOf(sender.id, serverUrl);
    if (sessions.get(sender.id) !== session) {
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    const isChosen = ({ rid }: E2EESearchHit) => chosen.has(rid);
    if (method === 'search') return (value as E2EESearchHit[]).filter(isChosen);
    const page = value as E2EESearchRecentPage;
    return { ...page, hits: page.hits.filter(isChosen) };
  };

  const handleEvent = async (
    event: E2EESearchEvent,
    method: unknown,
    ...args: unknown[]
  ): Promise<unknown> => {
    if (!isBridgeMethod(method)) {
      throw new E2EESearchInputError('unknown E2EE search method');
    }
    const serverUrl = deps.resolveServerUrl(event);
    if (!serverUrl) {
      throw new Error('E2EE search is available only to server webviews');
    }
    const senderId = event.sender.id;
    const inFlight = callsInFlight.get(senderId) ?? 0;
    if (inFlight >= MAX_CALLS_IN_FLIGHT_PER_WEBVIEW) {
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    callsInFlight.set(senderId, inFlight + 1);
    try {
      return await handleCall(event, serverUrl, method, args);
    } finally {
      const left = (callsInFlight.get(senderId) ?? 1) - 1;
      if (left > 0) callsInFlight.set(senderId, left);
      else callsInFlight.delete(senderId);
    }
  };

  const handleEventAndZeroWrapKey = async (
    event: E2EESearchEvent,
    method: unknown,
    ...args: unknown[]
  ): Promise<unknown> => {
    try {
      return await handleEvent(event, method, ...args);
    } catch (error) {
      refusedCalls.refuse(event.sender.id, method, error);
      throw error;
    } finally {
      zeroPageWrapKey(args[0]);
    }
  };

  return Object.assign(handleEventAndZeroWrapKey, {
    endUserSession,
    isIndexOpen,
    removeUnchosenRooms,
  });
};
