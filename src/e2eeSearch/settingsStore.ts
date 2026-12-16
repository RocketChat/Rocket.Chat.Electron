import { normalizeSettings } from './settings';
import type { E2EESearchRoomInfo, E2EESearchSettings } from './types';

type ServerEntry = {
  // The last user of the server that the server confirmed. Settings shows
  // the settings of this user.
  currentUserId?: string;
  users: Record<string, E2EESearchSettings>;
};

type StoredFile = {
  version: 1;
  servers: Record<string, ServerEntry>;
};

type SettingsChange = {
  serverUrl: string;
  userId: string;
  settings: E2EESearchSettings;
};

type StoreDeps = {
  // Undefined when the file does not exist.
  read(): Promise<string | undefined>;
  write(contents: string): Promise<void>;
  onWriteError(error: unknown): void;
};

// Reads only own keys, so a key like "constructor" is not a stored entry.
const own = <T>(record: Record<string, T>, key: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined;

const parseFile = (raw: string | undefined): Record<string, ServerEntry> => {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  const servers =
    typeof value === 'object' && value !== null
      ? (value as { servers?: unknown }).servers
      : undefined;
  if (typeof servers !== 'object' || servers === null) return {};
  const result: Record<string, ServerEntry> = {};
  for (const [serverUrl, entry] of Object.entries(servers)) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { currentUserId, users } = entry as Record<string, unknown>;
    // No prototype, so a user id like "__proto__" stays an own entry.
    const parsedUsers: Record<string, E2EESearchSettings> = Object.create(null);
    if (typeof users === 'object' && users !== null) {
      for (const [userId, settings] of Object.entries(users)) {
        parsedUsers[userId] = normalizeSettings(settings);
      }
    }
    result[serverUrl] = {
      ...(typeof currentUserId === 'string' && { currentUserId }),
      users: parsedUsers,
    };
  }
  return result;
};

const settingsIn = (
  servers: Record<string, ServerEntry>,
  serverUrl: string,
  userId: string
): E2EESearchSettings => {
  const users = own(servers, serverUrl)?.users;
  return (users && own(users, userId)) ?? normalizeSettings(undefined);
};

// The local search settings of every server and user on this device. Only the
// main process holds them. The room names stay in memory, never on disk.
export const createE2EESearchSettingsStore = (deps: StoreDeps) => {
  let servers: Record<string, ServerEntry> = {};
  const roomNames = new Map<string, E2EESearchRoomInfo[]>();
  const listeners = new Set<(change: SettingsChange) => void>();
  const viewListeners = new Set<() => void>();
  // Writes run one after the other, so an older write cannot end last.
  let writes: Promise<void> = Promise.resolve();
  // A write that has not started. Later changes join it, so a page that
  // changes settings in a loop cannot queue writes without bound.
  let queued: Promise<void> | undefined;
  // A file that could not be read can hold the settings of other servers, so
  // a write first reads it again and keeps what it holds. While that read
  // fails, nothing is written.
  let readFailed = false;
  // The servers removed while the file was not read. A later read must not
  // bring them back.
  const removedWhileUnread = new Set<string>();
  // Writes that have not ended, so the quit can wait for them.
  let pendingWrites = 0;
  // The last write failed, so the file can hold older settings, such as
  // search still on after an opt-out. The flush of the quit writes again.
  let writeFailed = false;

  const namesKey = (serverUrl: string, userId: string) =>
    JSON.stringify([serverUrl, userId]);

  const notifyView = () => {
    for (const listener of [...viewListeners]) listener();
  };

  // The changes of this session win over the file, user by user.
  const mergeIntoFile = (
    file: Record<string, ServerEntry>
  ): Record<string, ServerEntry> => {
    const merged = { ...file };
    for (const serverUrl of removedWhileUnread) delete merged[serverUrl];
    for (const [serverUrl, entry] of Object.entries(servers)) {
      const stored = own(merged, serverUrl);
      const currentUserId = entry.currentUserId ?? stored?.currentUserId;
      merged[serverUrl] = {
        ...(currentUserId !== undefined && { currentUserId }),
        users: { ...stored?.users, ...entry.users },
      };
    }
    return merged;
  };

  const persist = (): Promise<void> => {
    if (!queued) {
      pendingWrites += 1;
      queued = writes
        .then(async () => {
          queued = undefined;
          if (readFailed) {
            const unread = servers;
            servers = mergeIntoFile(parseFile(await deps.read()));
            readFailed = false;
            removedWhileUnread.clear();
            // The pages of a user whose settings the file brings back get
            // them, like after a change.
            for (const [serverUrl, { users }] of Object.entries(servers)) {
              for (const [userId, settings] of Object.entries(users)) {
                const previous = settingsIn(unread, serverUrl, userId);
                if (JSON.stringify(previous) === JSON.stringify(settings)) {
                  continue;
                }
                for (const listener of [...listeners]) {
                  listener({ serverUrl, userId, settings });
                }
              }
            }
            notifyView();
          }
          await deps.write(
            JSON.stringify({ version: 1, servers } as StoredFile)
          );
          writeFailed = false;
        })
        .catch((error: unknown) => {
          writeFailed = true;
          deps.onWriteError(error);
        })
        .finally(() => {
          pendingWrites -= 1;
        });
      writes = queued;
    }
    return queued;
  };

  const get = (serverUrl: string, userId: string): E2EESearchSettings =>
    settingsIn(servers, serverUrl, userId);

  return {
    async load(): Promise<void> {
      try {
        servers = parseFile(await deps.read());
      } catch (error) {
        readFailed = true;
        throw error;
      }
    },

    get,

    enabledUsersOf(serverUrl: string): string[] {
      const users = own(servers, serverUrl)?.users ?? {};
      return Object.keys(users).filter((userId) => own(users, userId)?.enabled);
    },

    update(
      serverUrl: string,
      userId: string,
      update: (current: E2EESearchSettings) => E2EESearchSettings
    ): E2EESearchSettings {
      const current = get(serverUrl, userId);
      const settings = normalizeSettings(update(current));
      if (JSON.stringify(settings) === JSON.stringify(current)) return current;
      const entry = own(servers, serverUrl) ?? { users: {} };
      servers = {
        ...servers,
        [serverUrl]: {
          ...entry,
          users: { ...entry.users, [userId]: settings },
        },
      };
      void persist();
      for (const listener of [...listeners]) {
        listener({ serverUrl, userId, settings });
      }
      notifyView();
      return settings;
    },

    setCurrentUser(serverUrl: string, userId: string): void {
      const entry = own(servers, serverUrl) ?? { users: {} };
      if (entry.currentUserId === userId && own(servers, serverUrl)) return;
      servers = {
        ...servers,
        [serverUrl]: { ...entry, currentUserId: userId },
      };
      void persist();
      notifyView();
    },

    currentUserOf(serverUrl: string): string | undefined {
      return own(servers, serverUrl)?.currentUserId;
    },

    setRoomNames(
      serverUrl: string,
      userId: string,
      rooms: E2EESearchRoomInfo[]
    ): void {
      const key = namesKey(serverUrl, userId);
      if (JSON.stringify(roomNames.get(key)) === JSON.stringify(rooms)) return;
      roomNames.set(key, rooms);
      notifyView();
    },

    roomNamesOf(
      serverUrl: string,
      userId: string
    ): E2EESearchRoomInfo[] | undefined {
      return roomNames.get(namesKey(serverUrl, userId));
    },

    removeServer(serverUrl: string): void {
      for (const key of [...roomNames.keys()]) {
        if ((JSON.parse(key) as string[])[0] === serverUrl) {
          roomNames.delete(key);
        }
      }
      if (readFailed) removedWhileUnread.add(serverUrl);
      else if (!own(servers, serverUrl)) return;
      const { [serverUrl]: _removed, ...rest } = servers;
      servers = rest;
      void persist();
      notifyView();
    },

    // A change of one user's settings, for the pages of that user.
    onChange(listener: (change: SettingsChange) => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    // Any change that Settings shows.
    onViewChange(listener: () => void): () => void {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },

    flush(): Promise<void> {
      if (writeFailed && !queued) return persist();
      return writes;
    },

    hasPendingWrite(): boolean {
      return pendingWrites > 0 || writeFailed;
    },
  };
};

export type E2EESearchSettingsStore = ReturnType<
  typeof createE2EESearchSettingsStore
>;
