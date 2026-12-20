// The contract of `RocketChatDesktop.e2eeSearch`. Keep it in sync with the
// types in `@rocket.chat/desktop-api`.

type E2EESearchDocKind = 'text' | 'file' | 'attachment';

export type E2EESearchDoc = {
  id: string;
  rid: string;
  tmid?: string;
  uid: string;
  username: string;
  ts: number;
  updatedAt: number;
  kind: E2EESearchDocKind;
  body: string;
};

export type E2EESearchQuery = {
  text: string;
  rid?: string;
  uid?: string;
  // The author by username, without case. A client that knows no user id for a
  // username filters with it, so the username never goes to the server.
  username?: string;
  from?: number;
  to?: number;
  order?: 'relevance' | 'recent';
  limit?: number;
};

export type E2EESearchHit = {
  id: string;
  rid: string;
  tmid?: string;
  // The web client shows the author of each hit without a server request.
  uid: string;
  username: string;
  ts: number;
  // HTML: the message text is escaped, and only <mark> tags are added.
  snippet: string;
};

export type E2EESearchRecentCursor = { ts: number; id: string };

export type E2EESearchRecentQuery = Omit<E2EESearchQuery, 'order'> & {
  cursor?: E2EESearchRecentCursor;
};

export type E2EESearchRecentPage = {
  hits: E2EESearchHit[];
  nextCursor?: E2EESearchRecentCursor;
};

export type E2EESearchIndexEvent = { type: 'lost' } | { type: 'changed' };

type E2EESearchCapabilities = {
  recentCursor: 1;
  lifecycleEvents: 1;
  close: 1;
};

export type E2EESearchRoomState = {
  lastUpdate?: number;
  backfillCursor?: string;
  // The messages that the backfill indexed up to `backfillCursor`, so the
  // per-room message limit holds across restarts.
  backfillCount?: number;
  backfillDone: boolean;
  // Set with `backfillDone` when the backfill stopped at the history depth or
  // the message limit, not at the first message of the room: the time (epoch
  // ms) of the oldest indexed message.
  limitedSince?: number;
  // The limit that stopped the backfill, set with `limitedSince`. The web
  // client reopens the room when the user raises that limit.
  limitedBy?: E2EESearchHistoryLimit;
};

export type E2EESearchHistoryLimit =
  | { maxAgeMs: number }
  | { maxMessages: number };

export type E2EESearchStats = { docs: number; bytes: number; rooms: number };

// One server in Settings. `docs` is undefined when no index of the server is
// open. `serverUrl` is undefined for a folder of a server that is gone.
export type E2EESearchServerIndexStats = {
  serverUrl?: string;
  users: number;
  docs?: number;
  bytesOnDisk: number;
  // From the open indexes of the server. `snapshot` when any of them runs on
  // the snapshot store. `limitedReason` says why an index is limited.
  store?: 'file' | 'snapshot';
  limitedReason?: 'native-module-unavailable';
  // The last open of a user of the server was refused for this reason.
  unavailable?: E2EESearchIndexUnavailableReason;
};

// Settings also shows an open that the limit of user indexes per server
// refused. The page gets that refusal as an error, not as a reason.
export type E2EESearchIndexUnavailableReason =
  | E2EESearchUnavailableReason
  | 'user-limit';

export type E2EESearchUnavailableReason =
  | 'no-encryption'
  | 'basic-text-backend'
  | 'keychain-timeout'
  // The keychain wrapped the key with Chromium's hard-coded password (Linux
  // `v10`), for example after the user cancelled the keyring prompt.
  | 'hard-coded-wrap';

export type E2EESearchOpenResult = {
  schemaVersion: number;
  store?: 'file' | 'snapshot';
  limitedReason?: 'native-module-unavailable';
  capabilities?: E2EESearchCapabilities;
  // True when the open had no wrap key, and the server holds an
  // E2EE key for the user or cannot tell. No index opened and nothing was
  // written. An open with the wrap key (after E2EE unlock) opens the sealed
  // index.
  locked?: true;
  // No index opened, nothing was written and nothing is kept in memory,
  // because the OS keychain cannot protect the index key.
  unavailable?: E2EESearchUnavailableReason;
};

export type E2EESearchScope = {
  userId: string;
  // 32 bytes that the web client derives from the user's
  // E2EE private key, never the private key itself. With it, the index opens
  // only with the same key. A server without the web-client change sends none.
  wrapKey?: Uint8Array;
};

// The user's choices for the local search on this device, for one server.
// The desktop app keeps them, and Settings changes them. The server never
// receives them.
export type E2EESearchSettings = {
  // The opt-in. While it is false, the web client opens no index.
  enabled: boolean;
  // The encrypted rooms that the user chose to index. No other room is
  // indexed.
  rooms: string[];
  // How far back the history of a room is indexed. 0 indexes only new
  // messages.
  backfillMonths: number;
  // The backfill of a room stops after this many messages. 0 sets no limit.
  maxMessagesPerRoom: number;
  // Messages per history request.
  pageSize: number;
  // The wait between two history requests.
  pauseSeconds: number;
  // The first wait after a rate limit or a server error.
  backoffMinSeconds: number;
  // The longest wait after rate limits or server errors.
  backoffMaxSeconds: number;
};

// An encrypted room of the user, as the web client names it.
export type E2EESearchRoomInfo = { rid: string; name: string };

// The settings of one server, as the Settings window shows them. `userId` is
// undefined until a user of the server signs in.
export type E2EESearchServerSettings = {
  serverUrl: string;
  title: string;
  userId?: string;
  settings: E2EESearchSettings;
  // Undefined until the workspace sends its rooms in this app session.
  rooms?: E2EESearchRoomInfo[];
  // The indexing status of each indexed room. Undefined while no page has
  // the index open, because only an open index can be read.
  roomStatus?: Record<string, E2EESearchRoomStatus>;
};

// A change from Settings. Rooms change by addition and removal.
export type E2EESearchSettingsPatch = Partial<
  Omit<E2EESearchSettings, 'rooms'>
> & { addRooms?: string[]; removeRooms?: string[] };

// `since`: the index holds every message of the room sent after this time.
// `limitedSince`: the backfill is done, but older messages are past the
// history limit.
export type E2EESearchRoomStatus =
  | { done: true; limitedSince?: number }
  | { done: false; since?: number };

export type SearchIndexBackend = {
  open(scope: E2EESearchScope): Promise<E2EESearchOpenResult>;
  upsert(docs: E2EESearchDoc[]): Promise<void>;
  remove(ids: string[]): Promise<void>;
  removeRoom(rid: string): Promise<void>;
  // The rooms that have rows in the index. The web client removes the rooms
  // that the user left while the index was closed.
  listRooms(): Promise<string[]>;
  search(query: E2EESearchQuery): Promise<E2EESearchHit[]>;
  searchRecentPage(query: E2EESearchRecentQuery): Promise<E2EESearchRecentPage>;
  onIndexEvent(listener: (event: E2EESearchIndexEvent) => void): () => void;
  getRoomState(rid: string): Promise<E2EESearchRoomState | undefined>;
  setRoomState(rid: string, state: E2EESearchRoomState): Promise<void>;
  stats(): Promise<E2EESearchStats>;
  // With a scope and no open index (E2EE locked), the server-confirmed
  // user's index is deleted.
  wipe(scope?: { userId: string }): Promise<void>;
  // The web client calls it at logout. The index closes and stays on disk.
  // The web client must check that the method exists, because an older
  // desktop app does not have it.
  close(): Promise<void>;
  // The server confirms the user, and the document binds to that user. Works
  // while the index is closed or locked.
  getSettings(userId: string): Promise<E2EESearchSettings>;
  // Valid after `getSettings` in the same document. Fires when the user
  // changes the settings in the desktop app.
  onSettingsChange(
    listener: (settings: E2EESearchSettings) => void
  ): () => void;
  // "Index this room" in the search of a room.
  indexRoom(rid: string): Promise<E2EESearchSettings>;
  // The encrypted rooms of the user. The main process keeps them in memory.
  setRoomNames(rooms: E2EESearchRoomInfo[]): Promise<void>;
  // Opens the local search section of the Settings window.
  openSettings(): Promise<void>;
};
