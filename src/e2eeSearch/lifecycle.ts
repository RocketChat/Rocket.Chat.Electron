import { createHash } from 'node:crypto';
import { readdir, rm, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';

import type { SearchHost } from './host';
import { limitedReasonOf } from './indexLimit';
import type { IndexLimit } from './indexLimit';
import type {
  E2EESearchServerIndexStats,
  E2EESearchStats,
  E2EESearchIndexUnavailableReason,
} from './types';

// The folder name of a server under the index root.
export const serverDirName = (serverUrl: string): string =>
  createHash('sha256').update(serverUrl).digest('hex');

// The folder name of a user under its server folder. Meteor ids are
// case-sensitive, but the disks of macOS and Windows are not, so a raw id
// lets user `ABC` overwrite the index of user `abc`. A hash is
// also never a Windows device name such as `CON`.
export const userDirName = (userId: string): string =>
  createHash('sha256').update(userId).digest('hex');

// The folder of the index of one user of one server.
export const indexDirOf = (
  rootDir: string,
  serverUrl: string,
  userId: string
): string => path.join(rootDir, serverDirName(serverUrl), userDirName(userId));

// Windows can still hold a file for a moment after the worker closed it, so an
// rm retries a busy file instead of leaving the index on disk.
const RM_OPTIONS = { recursive: true, force: true, maxRetries: 5 } as const;

const listDirs = async (dir: string): Promise<string[]> => {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory()).map((e) => e.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
};

// Waits for every operation before it rejects with the first failure, so a
// failed delete cannot release the server queue while a sibling still runs.
const settleAll = async (tasks: Promise<unknown>[]): Promise<void> => {
  const failed = (await Promise.allSettled(tasks)).find(
    (result): result is PromiseRejectedResult => result.status === 'rejected'
  );
  if (failed) throw failed.reason;
};

// The folder of each server under the root. An open index can have no folder
// yet (a snapshot index before its first save), so the server of each open
// index counts too.
export const serverDirsOf = async (
  indexIds: string[],
  rootDir: string
): Promise<string[]> => {
  const listed = (await listDirs(rootDir)).map((server) =>
    path.join(rootDir, server)
  );
  return [
    ...new Set([
      ...listed,
      ...indexIds.map((indexId) => path.dirname(indexId)),
    ]),
  ];
};

// The most user indexes that one server keeps. Only an index
// sealed by a wrap key from the user's E2EE private key stays next to the
// index of the confirmed user, so this bounds the disk that a page can fill
// with sealed indexes of made-up users.
export const MAX_USER_INDEXES_PER_SERVER = 4;

// A full server refuses the index of a new user. It does not delete a sealed
// index to make room: a hostile server can confirm made-up users and seal
// their indexes with wrap keys of its own, and an eviction would let it push
// out the index of the real user. "Clear local search index" in Settings
// makes room again.
export class E2EESearchUserIndexLimitError extends Error {
  constructor() {
    super('E2EE search server has no room for another user index');
    this.name = 'E2EESearchUserIndexLimitError';
  }
}

// The server confirms who the logged-in user is, but a
// hostile server can confirm any user. So an open of a user deletes the
// indexes of the other users of the server, and a logout deletes the indexes
// of the server. Each open index is discarded first, so no pending or
// running save writes its folder again. This also stops a page that fills
// the disk with user folders.
// An index sealed by a wrap key from the user's
// E2EE private key is kept, because no page without that private key can
// open it. Its open index is closed with a save. At most
// MAX_USER_INDEXES_PER_SERVER user indexes stay. When the sealed indexes of
// other users fill the server, the open of a new user is refused.
// The tasks of one server run one at a time, so two opens, or an open and a
// logout or a server removal, cannot pass each other.
// `isServerKnown` is false after the user removes the server. An open
// that runs after the removal is refused. An open that is running when the
// removal comes is refused when it ends, and the removal, queued after it,
// discards its index and deletes the folder.
export const createUserIndexLimiter = ({
  host,
  isServerKnown = () => true,
  isSealed = async () => false,
}: {
  host: Pick<SearchHost, 'indexIds' | 'discard' | 'close' | 'clear'>;
  isServerKnown?: (serverDir: string) => boolean;
  isSealed?: (indexDir: string) => Promise<boolean>;
}) => {
  const queues = new Map<string, Promise<unknown>>();

  const run = <T>(serverDir: string, task: () => Promise<T>): Promise<T> => {
    const previous = queues.get(serverDir) ?? Promise.resolve();
    const current = previous.catch(() => undefined).then(task);
    queues.set(serverDir, current);
    const cleanup = () => {
      if (queues.get(serverDir) === current) queues.delete(serverDir);
    };
    current.then(cleanup, cleanup);
    return current;
  };

  // A close that the caller did not wait for can still hold the files, so the
  // delete waits for it. A failed close leaves nothing that holds them.
  const deleteIndex = async (indexDir: string, open: boolean) => {
    await (open
      ? host.discard(indexDir)
      : host.close(indexDir).catch(() => undefined));
    await rm(indexDir, RM_OPTIONS);
  };

  // Deletes every user index of the server except `keepUserDir`, and keeps
  // the sealed ones when `keepSealed` is true. An open index can have no
  // folder yet, so the open indexes are read too.
  const deleteOtherUsers = async (
    serverDir: string,
    { keepUserDir, keepSealed }: { keepUserDir?: string; keepSealed: boolean }
  ): Promise<void> => {
    const prefix = serverDir + path.sep;
    const openUserDirs = new Set(
      host
        .indexIds()
        .filter((indexId) => indexId.startsWith(prefix))
        .map((indexId) => indexId.slice(prefix.length))
    );
    const userDirs = [
      ...new Set([...openUserDirs, ...(await listDirs(serverDir))]),
    ].filter((userDir) => userDir !== keepUserDir);

    const kept: string[] = [];
    await settleAll(
      userDirs.map(async (userDir) => {
        const indexDir = path.join(serverDir, userDir);
        const open = openUserDirs.has(userDir);
        if (keepSealed && (await isSealed(indexDir))) {
          if (open) await host.close(indexDir);
          kept.push(indexDir);
          return;
        }
        await deleteIndex(indexDir, open);
      })
    );

    if (keepUserDir && kept.length >= MAX_USER_INDEXES_PER_SERVER) {
      throw new E2EESearchUserIndexLimitError();
    }
  };

  const assertServerKnown = (serverDir: string) => {
    if (!isServerKnown(serverDir)) {
      throw new Error('E2EE search server was removed');
    }
  };

  return {
    // Call only after the server confirmed the user.
    admit<T>(
      serverDir: string,
      userDir: string,
      open: () => Promise<T>
    ): Promise<T> {
      return run(serverDir, async () => {
        assertServerKnown(serverDir);
        await deleteOtherUsers(serverDir, {
          keepUserDir: userDir,
          keepSealed: true,
        });
        const result = await open();
        assertServerKnown(serverDir);
        return result;
      });
    },
    // A logout of the server. The server folder goes too when no sealed
    // index is left in it.
    deleteUserIndexes: (serverDir: string): Promise<void> =>
      run(serverDir, async () => {
        await deleteOtherUsers(serverDir, { keepSealed: true });
        await rmdir(serverDir).catch(() => undefined);
      }),
    // A bridge wipe: E2E key reset, admin or user turned the
    // local search off. The key file goes with the snapshot, so the wrap key
    // of a new E2E key opens a new index, and no file of the old index stays.
    // An empty server folder goes too, because its name tells the server.
    deleteUserIndex: (serverDir: string, indexDir: string): Promise<void> =>
      run(serverDir, async () => {
        await deleteIndex(indexDir, host.indexIds().includes(indexDir));
        await rmdir(serverDir).catch(() => undefined);
      }),
    // At start: the user indexes whose search is off. A quit or a crash can
    // stop the delete of an opt-out, so the next start ends it.
    deleteDisabledUserIndexes: (
      serverDir: string,
      isEnabled: (userDir: string) => boolean
    ): Promise<void> =>
      run(serverDir, async () => {
        const userDirs = (await listDirs(serverDir)).filter(
          (userDir) => !isEnabled(userDir)
        );
        await settleAll(
          userDirs.map((userDir) => {
            const indexDir = path.join(serverDir, userDir);
            return deleteIndex(indexDir, host.indexIds().includes(indexDir));
          })
        );
        await rmdir(serverDir).catch(() => undefined);
      }),
    // A queued or running task, so the quit can wait for its delete.
    isBusy: (): boolean => queues.size > 0,
    idle: async (): Promise<void> => {
      while (queues.size > 0) {
        // A task can queue another one, so the wait runs until none is left.
        // eslint-disable-next-line no-await-in-loop
        await Promise.allSettled(queues.values());
      }
    },
    // The user removed the server from the app, or cleared its login and
    // search data.
    removeServer: (serverDir: string): Promise<void> =>
      run(serverDir, async () => {
        await deleteOtherUsers(serverDir, { keepSealed: false });
        await rm(serverDir, RM_OPTIONS);
      }),
    // Settings, "Clear local search index": every index of the server, the
    // sealed ones too. Open indexes are cleared in place so the web client can
    // refill them. Closed indexes are deleted inside the host lifecycle queue.
    clearServer: (serverDir: string): Promise<void> =>
      run(serverDir, async () => {
        const prefix = serverDir + path.sep;
        const indexIds = new Set([
          ...host.indexIds().filter((indexId) => indexId.startsWith(prefix)),
          ...(await listDirs(serverDir)).map((userDir) =>
            path.join(serverDir, userDir)
          ),
        ]);
        await settleAll(
          [...indexIds].map((indexId) =>
            host.clear(indexId, () => rm(indexId, RM_OPTIONS))
          )
        );
        await rmdir(serverDir).catch(() => undefined);
      }),
  };
};

const sizeOfFiles = async (dir: string): Promise<number> => {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
    throw error;
  }
  const sizes = await Promise.all(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) =>
        stat(path.join(dir, entry.name)).then(
          ({ size }) => size,
          () => 0
        )
      )
  );
  return sizes.reduce((sum, size) => sum + size, 0);
};

type CollectIndexStatsOptions = {
  host: SearchHost;
  rootDir: string;
  // The servers of the app, in sidebar order. A folder that matches none of
  // them is left by a server removed while the app was not running.
  serverUrls: string[];
  // The store and the limit reason that the open of the index returned.
  limitOf?: (indexId: string) => IndexLimit | undefined;
  // By index id: the reason of the last open that the keychain refused.
  unavailable?: ReadonlyMap<string, E2EESearchIndexUnavailableReason>;
};

// Settings: one entry for each server folder on disk or with an open index,
// and one for each known server whose last open was refused. The message
// count comes only from open indexes, because a closed index is encrypted
// with a key that only the keychain can unwrap.
export const collectIndexStats = async ({
  host,
  rootDir,
  serverUrls,
  limitOf,
  unavailable = new Map(),
}: CollectIndexStatsOptions): Promise<E2EESearchServerIndexStats[]> => {
  const users = new Map<string, Set<string>>();
  const addUser = (serverDir: string, userId: string) => {
    if (!users.has(serverDir)) users.set(serverDir, new Set());
    users.get(serverDir)?.add(userId);
  };

  const serverDirs = await listDirs(rootDir);
  const userDirs = await Promise.all(
    serverDirs.map((serverDir) => listDirs(path.join(rootDir, serverDir)))
  );
  serverDirs.forEach((serverDir, i) =>
    userDirs[i].forEach((userId) => addUser(serverDir, userId))
  );
  const openIds = new Set(host.indexIds());
  for (const indexId of openIds) {
    const relative = path.relative(rootDir, indexId).split(path.sep);
    if (relative.length === 2 && relative[0] !== '..') {
      addUser(relative[0], relative[1]);
    }
  }

  const urlByDir = new Map(serverUrls.map((url) => [serverDirName(url), url]));
  const order = (dir: string) => {
    const url = urlByDir.get(dir);
    return url === undefined ? serverUrls.length : serverUrls.indexOf(url);
  };

  // A refused open leaves no folder, so only a known server shows it.
  const unavailableByServer = new Map<
    string,
    E2EESearchIndexUnavailableReason
  >();
  for (const [indexId, reason] of unavailable) {
    const [serverDir] = path.relative(rootDir, indexId).split(path.sep);
    if (urlByDir.has(serverDir)) unavailableByServer.set(serverDir, reason);
  }

  const servers = [
    ...new Set([...users.keys(), ...unavailableByServer.keys()]),
  ].sort((a, b) => order(a) - order(b));
  return Promise.all(
    servers.map(async (serverDir) => {
      const userIds = [...(users.get(serverDir) ?? [])];
      const perUser = await Promise.all(
        userIds.map(async (userId) => {
          const indexId = path.join(rootDir, serverDir, userId);
          const stats = openIds.has(indexId)
            ? ((await host.call(indexId, 'stats')) as E2EESearchStats)
            : undefined;
          return {
            docs: stats?.docs,
            bytes: await sizeOfFiles(indexId),
            limit: limitOf?.(indexId),
          };
        })
      );
      const counted = perUser.filter((user) => user.docs !== undefined);
      const limits = perUser.flatMap(({ limit }) => (limit ? [limit] : []));
      const limitedReason = limitedReasonOf(limits);
      const unavailableReason = unavailableByServer.get(serverDir);
      return {
        serverUrl: urlByDir.get(serverDir),
        users: userIds.length,
        docs: counted.length
          ? counted.reduce((sum, user) => sum + (user.docs ?? 0), 0)
          : undefined,
        bytesOnDisk: perUser.reduce((sum, user) => sum + user.bytes, 0),
        ...(limits.length > 0 && {
          store: limits.some(({ store }) => store === 'snapshot')
            ? ('snapshot' as const)
            : ('file' as const),
        }),
        ...(limitedReason && { limitedReason }),
        ...(unavailableReason && { unavailable: unavailableReason }),
      };
    })
  );
};
