import { closeSync, openSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';

import Database from 'better-sqlite3-multiple-ciphers';

// The page-encrypted index file. SQLite3MultipleCiphers
// encrypts each page before it reaches the disk: the database file, its WAL
// and its journal hold only ciphertext. A save writes only the changed pages,
// not a snapshot of the whole database.
// ChaCha20-Poly1305: an AEAD with a 256-bit key, the sqlite3mc default.
const CIPHER = 'chacha20';

export class IndexFileRejectedError extends Error {
  constructor(reason: string) {
    super(`E2EE search index file rejected: ${reason}`);
    this.name = 'IndexFileRejectedError';
  }
}

// A wrong key and a damaged file both read as "not a database".
const REJECTED_CODES = new Set(['SQLITE_NOTADB', 'SQLITE_CORRUPT']);

export const isRejectedFileError = (error: unknown): boolean => {
  const { code } = (error ?? {}) as { code?: unknown };
  return typeof code === 'string' && REJECTED_CODES.has(code);
};

// quick_check reports a damaged page as a row, not as an error.
export const checkPages = (db: DatabaseSync): void => {
  const { quick_check: result } = db.prepare('PRAGMA quick_check').get() as {
    quick_check: string;
  };
  if (result !== 'ok') {
    throw Object.assign(new Error(`index file damaged: ${result}`), {
      code: 'SQLITE_CORRUPT',
    });
  }
};

// Opens (or creates) the encrypted index file. The returned connection has
// the subset of the node:sqlite API that the engine uses (`exec`, `prepare`
// with `get`, `all` and `run`, `close`).
export const openEncryptedIndexFile = (
  file: string,
  key: Buffer
): DatabaseSync => {
  if (key.length !== 32)
    throw new Error('E2EE search index key must be 32 bytes');
  // SQLite creates a new file with mode 0644 and gives its WAL and SHM files
  // the mode of the database file, so the file exists first with mode 0600.
  closeSync(openSync(file, 'a', 0o600));
  const db = new Database(file);
  try {
    db.pragma(`cipher='${CIPHER}'`);
    db.pragma(`hexkey='${key.toString('hex')}'`);
    try {
      // The first read checks the key against the file.
      db.prepare('SELECT count(*) FROM sqlite_master').get();
    } catch (error) {
      if (isRejectedFileError(error)) {
        throw new IndexFileRejectedError((error as { code: string }).code);
      }
      throw error;
    }
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    // A save is an explicit checkpoint, so the WAL does not grow between
    // saves past what the host writes.
    db.pragma('wal_autocheckpoint = 0');
    // Sort runs and temp tables stay in memory: SQLite does not encrypt
    // temp files.
    db.pragma('temp_store = MEMORY');
    // Overwrite freed pages, so a removed or wiped message leaves no
    // decryptable copy in a free page of the file.
    db.pragma('secure_delete = ON');
  } catch (error) {
    db.close();
    throw error;
  }
  return db as unknown as DatabaseSync;
};

export const checkpointIndexFile = (db: DatabaseSync): void => {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
};
