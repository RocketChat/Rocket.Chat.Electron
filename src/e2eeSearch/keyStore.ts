import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { INDEX_DB_FILE_NAME, removeIndexFiles } from './indexFiles';
import { removeStaleTempFiles, SNAPSHOT_FILE_NAME } from './snapshotStore';
import type { E2EESearchUnavailableReason } from './types';
import {
  E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
  WRAP_KEY_BYTES,
} from './validate';

export { E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME } from './validate';

export const INDEX_KEY_BYTES = 32;
export const KEY_FILE_NAME = 'key.bin';

// The web client derives a wrap key from the user's E2EE
// private key. With it, `key.bin` holds the index key encrypted by that key,
// inside the keychain wrap. A page without the private key cannot open the
// index, also when its server confirms the user.
export const WRAPPED_PREFIX = 'kw1.';
const WRAP_LABEL = 'Rocket.Chat Desktop E2EE search index key wrap v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

// The index key is wrapped by a wrap key, and the call gave another wrap key
// or none. The key file stays as it is, so the right wrap key opens the index
// later. When the server holds another E2EE public key for the user, the open
// replaces the index before the key file is read (ownerKey.ts).
export class E2EESearchKeyMismatchError extends Error {
  constructor() {
    super('E2EE search index key does not match');
    this.name = E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME;
  }
}

export type SafeStorageApi = Pick<
  Electron.SafeStorage,
  | 'isAsyncEncryptionAvailable'
  | 'encryptStringAsync'
  | 'decryptStringAsync'
  | 'getSelectedStorageBackend'
>;

export const E2EE_SEARCH_KEYCHAIN_UNAVAILABLE_ERROR_NAME =
  'E2EESearchKeychainUnavailableError';

// The OS keychain cannot protect the index key, so no index opens. Nothing
// remembers it: the next load asks the keychain again.
export class E2EESearchKeychainUnavailableError extends Error {
  constructor(readonly reason: E2EESearchUnavailableReason) {
    super(`E2EE search keychain is unavailable: ${reason}`);
    this.name = E2EE_SEARCH_KEYCHAIN_UNAVAILABLE_ERROR_NAME;
  }
}

// A keychain call can wait for the user with no limit, for
// example while GNOME shows the prompt that creates a default keyring. After
// this time the load fails with `keychain-timeout`, and a late answer of the
// keychain writes and removes nothing.
export const KEYCHAIN_TIMEOUT_MS = 10_000;

// The key is wrapped by the OS keychain in `key.bin`.
export type IndexKey = {
  key: Buffer;
  // True when an old `key.bin` could not be unwrapped and a new key
  // replaced it. Snapshots made with the old key cannot be read anymore.
  reset: boolean;
};

export type LoadOptions = {
  // 32 bytes from the web client. Never the raw E2EE private key.
  wrapKey?: Buffer;
};

export type KeyStore = {
  load(options?: LoadOptions): Promise<IndexKey>;
  // True when `key.bin` holds an index key sealed by a wrap key, or when the
  // keychain cannot tell. Only the keychain is used, never a wrap key.
  isSealed(): Promise<boolean>;
  remove(): Promise<void>;
};

type KeyStoreOptions = {
  dir: string;
  safeStorage: SafeStorageApi;
  platform?: NodeJS.Platform;
  keychainTimeoutMs?: number;
};

// Settles like `onTimeout()` when `work` does not settle in time. `work` gets
// a function that tells it whether the time ran out, so it can skip its
// writes.
const withTimeLimit = async <T>(
  ms: number,
  work: (timedOut: () => boolean) => Promise<T>,
  onTimeout: () => T
): Promise<T> => {
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(() => timedOut),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(Promise.resolve().then(onTimeout));
        }, ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

// False when `timedOut()` turned true during the write: then `file` does not
// change, and the temp file goes.
const writeAtomically = async (
  file: string,
  data: Buffer,
  timedOut: () => boolean
): Promise<boolean> => {
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, data, { mode: 0o600 });
  if (timedOut()) {
    await rm(temp, { force: true });
    return false;
  }
  await rename(temp, file);
  return true;
};

// A view of the HKDF output, not a copy, so a fill(0) zeroes the derived
// key itself.
const keyEncryptionKey = (wrapKey: Buffer): Buffer =>
  Buffer.from(hkdfSync('sha256', wrapKey, Buffer.alloc(0), WRAP_LABEL, 32));

// The cipher keeps its own copy of the key encryption key, so
// the code zeroes the derived key as soon as the cipher exists.
const sealIndexKey = (key: Buffer, wrapKey: Buffer): string => {
  const iv = randomBytes(IV_BYTES);
  const kek = keyEncryptionKey(wrapKey);
  let cipher;
  try {
    cipher = createCipheriv('aes-256-gcm', kek, iv);
  } finally {
    kek.fill(0);
  }
  cipher.setAAD(Buffer.from(WRAP_LABEL));
  const sealed = Buffer.concat([cipher.update(key), cipher.final()]);
  return (
    WRAPPED_PREFIX +
    Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64')
  );
};

// Undefined when the wrap key is not the one that sealed the index key.
const openIndexKey = (sealed: string, wrapKey: Buffer): Buffer | undefined => {
  const bytes = Buffer.from(sealed.slice(WRAPPED_PREFIX.length), 'base64');
  if (bytes.length !== IV_BYTES + TAG_BYTES + INDEX_KEY_BYTES) return undefined;
  const kek = keyEncryptionKey(wrapKey);
  // The index key, decrypted before the tag check. Zeroed after the copy
  // into the result.
  let plain: Buffer | undefined;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      kek,
      bytes.subarray(0, IV_BYTES)
    );
    decipher.setAAD(Buffer.from(WRAP_LABEL));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    plain = decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES));
    return Buffer.concat([plain, decipher.final()]);
  } catch {
    return undefined;
  } finally {
    kek.fill(0);
    plain?.fill(0);
  }
};

const readIfExists = async (file: string) => {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

export const createKeyStore = ({
  dir,
  safeStorage,
  platform = process.platform,
  keychainTimeoutMs = KEYCHAIN_TIMEOUT_MS,
}: KeyStoreOptions): KeyStore => {
  const keyFile = path.join(dir, KEY_FILE_NAME);

  const unavailableReason = async (): Promise<
    E2EESearchUnavailableReason | undefined
  > => {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      return 'no-encryption';
    }
    // On Linux without a secret service, Chromium encrypts with a hard-coded
    // password. That is not encryption at rest, so no index opens.
    if (
      platform === 'linux' &&
      ['basic_text', 'unknown'].includes(
        safeStorage.getSelectedStorageBackend()
      )
    ) {
      return 'basic-text-backend';
    }
    return undefined;
  };

  // On Linux, Chromium marks a wrap made with its hard-coded password with
  // `v10` (a keyring wrap is `v11`). It does that also when the backend reads
  // gnome_libsecret, for example after the user cancels the GNOME prompt that
  // creates a default keyring. Anyone can unwrap such a file.
  const isHardCodedWrap = (wrapped: Buffer) =>
    platform === 'linux' && wrapped.subarray(0, 3).toString() === 'v10';

  // The index files were sealed with the key that the hard-coded wrap holds,
  // so they leave with the key file. A save that a kill stopped leaves a temp
  // file with the same key, and it goes too.
  const discardHardCodedWrap = async () => {
    await rm(keyFile, { force: true });
    await removeIndexFiles(path.join(dir, INDEX_DB_FILE_NAME));
    await rm(path.join(dir, SNAPSHOT_FILE_NAME), { force: true });
    await removeStaleTempFiles(dir);
  };

  // `hard-coded-wrap` when the wrap is not real encryption, and `timeout` when
  // the keychain answered after the time limit: nothing is written then.
  const wrapAndWrite = async (
    key: Buffer,
    wrapKey: Buffer | undefined,
    timedOut: () => boolean
  ) => {
    const wrapped = await safeStorage.encryptStringAsync(
      wrapKey ? sealIndexKey(key, wrapKey) : key.toString('base64')
    );
    if (isHardCodedWrap(wrapped)) return 'hard-coded-wrap';
    if (timedOut()) return 'timeout';
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return (await writeAtomically(keyFile, wrapped, timedOut))
      ? 'written'
      : 'timeout';
  };

  // Undefined when the keychain cannot unwrap the file: the file is lost,
  // and a new key replaces it. Throws when only the wrap key is wrong.
  // `hard-coded-wrap` when a re-wrap failed: the file keeps its old wrap for
  // the next load, and this load must not save with the old key.
  const unwrap = async (
    wrapped: Buffer,
    wrapKey: Buffer | undefined,
    timedOut: () => boolean
  ) => {
    let plain: string;
    let shouldReEncrypt: boolean;
    try {
      ({ result: plain, shouldReEncrypt } =
        await safeStorage.decryptStringAsync(wrapped));
    } catch {
      return undefined;
    }
    let key: Buffer | undefined;
    if (plain.startsWith(WRAPPED_PREFIX)) {
      key = wrapKey && openIndexKey(plain, wrapKey);
      if (!key) throw new E2EESearchKeyMismatchError();
    } else {
      key = Buffer.from(plain, 'base64');
      if (key.length !== INDEX_KEY_BYTES) return undefined;
      // An old key file: wrap it with the wrap key from now on.
      if (wrapKey) shouldReEncrypt = true;
    }
    if (
      shouldReEncrypt &&
      (await wrapAndWrite(key, wrapKey, timedOut)) === 'hard-coded-wrap'
    ) {
      key.fill(0);
      return 'hard-coded-wrap';
    }
    return key;
  };

  const loadWithKeychain = async (
    wrapKey: Buffer | undefined,
    timedOut: () => boolean
  ): Promise<IndexKey> => {
    const reason = await unavailableReason();
    if (reason) {
      // The index files stay on disk for a later load with the keychain.
      // A key file that anyone can unwrap must not stay with
      // them. Only Linux has such a wrap.
      const wrapped =
        platform === 'linux' ? await readIfExists(keyFile) : undefined;
      if (wrapped && isHardCodedWrap(wrapped) && !timedOut()) {
        await discardHardCodedWrap();
      }
      throw new E2EESearchKeychainUnavailableError(reason);
    }

    const wrapped = await readIfExists(keyFile);
    const existing =
      wrapped &&
      !isHardCodedWrap(wrapped) &&
      (await unwrap(wrapped, wrapKey, timedOut));
    if (existing === 'hard-coded-wrap') {
      throw new E2EESearchKeychainUnavailableError('hard-coded-wrap');
    }
    if (existing) {
      return { key: existing, reset: false };
    }

    const key = randomBytes(INDEX_KEY_BYTES);
    const written = await wrapAndWrite(key, wrapKey, timedOut);
    if (written !== 'written') {
      key.fill(0);
      if (wrapped && isHardCodedWrap(wrapped) && !timedOut()) {
        await discardHardCodedWrap();
      }
      throw new E2EESearchKeychainUnavailableError(
        written === 'hard-coded-wrap' ? 'hard-coded-wrap' : 'keychain-timeout'
      );
    }
    return { key, reset: wrapped !== undefined };
  };

  return {
    async load({ wrapKey } = {}) {
      if (wrapKey && wrapKey.length !== WRAP_KEY_BYTES) {
        throw new Error('wrap key must be 32 bytes');
      }
      return withTimeLimit(
        keychainTimeoutMs,
        async (timedOut) => {
          const indexKey = await loadWithKeychain(wrapKey, timedOut);
          // A late answer is thrown away, so no copy of its key stays.
          if (timedOut()) indexKey.key.fill(0);
          return indexKey;
        },
        () => {
          throw new E2EESearchKeychainUnavailableError('keychain-timeout');
        }
      );
    },

    // True also when the keychain cannot tell (no keychain, a failed unwrap
    // or no answer in time), so that a logout or another user's open never
    // deletes an index that can be sealed.
    async isSealed() {
      const wrapped = await readIfExists(keyFile);
      if (!wrapped) return false;
      return withTimeLimit(
        keychainTimeoutMs,
        async () => {
          try {
            const { result } = await safeStorage.decryptStringAsync(wrapped);
            return result.startsWith(WRAPPED_PREFIX);
          } catch {
            return true;
          }
        },
        () => true
      );
    },

    async remove() {
      await rm(keyFile, { force: true });
    },
  };
};
