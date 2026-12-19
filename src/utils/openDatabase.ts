import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSyncOptions } from 'node:sqlite';
import { DatabaseSync } from 'node:sqlite';

import { loggers } from '../logging/scopes';

const SQLITE_CORRUPT = 11;
const SQLITE_NOTADB = 26;

const isDamaged = (error: unknown) => {
  const { errcode } = error as { errcode?: unknown };
  // The low byte of an extended result code is its primary code.
  return (
    typeof errcode === 'number' &&
    [SQLITE_CORRUPT, SQLITE_NOTADB].includes(errcode % 256)
  );
};

// The database comes last, so a new one never opens next to the write-ahead log of the old one.
const DATABASE_FILES = ['-wal', '-shm', ''];

const isTaken = (filePath: string) =>
  DATABASE_FILES.some((suffix) => existsSync(filePath + suffix));

/** Keeps a damaged database under a new name, which replaces no other file. */
const moveAside = (filePath: string) => {
  let time = Date.now();
  while (isTaken(`${filePath}.damaged-${time}`)) time += 1;
  const kept = `${filePath}.damaged-${time}`;
  for (const suffix of DATABASE_FILES) {
    if (existsSync(filePath + suffix)) {
      renameSync(filePath + suffix, kept + suffix);
    }
  }
  return kept;
};

/**
 * Opens a database with the store that works on it. A damaged file moves aside and a new
 * one takes its place. Any other failure, such as a locked file or a full disk, leaves the
 * file where it is.
 */
export const openDatabase = <T>(
  filePath: string,
  createStore: (db: DatabaseSync) => T,
  options: DatabaseSyncOptions = {}
): T => {
  const isFile = filePath !== ':memory:';
  // SQLite creates the file but not its folder, which does not exist on the first run.
  if (isFile) mkdirSync(path.dirname(filePath), { recursive: true });
  const open = () => {
    const db = new DatabaseSync(filePath, options);
    try {
      if (isFile) db.exec('PRAGMA journal_mode = WAL');
      return createStore(db);
    } catch (error) {
      // Windows cannot rename a file that is open.
      db.close();
      throw error;
    }
  };
  try {
    return open();
  } catch (error) {
    if (!isDamaged(error)) throw error;
    loggers.ui.warn(
      `A damaged database was moved to ${moveAside(filePath)}:`,
      error
    );
    return open();
  }
};
