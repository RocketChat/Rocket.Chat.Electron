import type * as NodeCrypto from 'node:crypto';
import type * as NodeFsPromises from 'node:fs/promises';
import {
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createKeyStore,
  E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
  E2EE_SEARCH_KEYCHAIN_UNAVAILABLE_ERROR_NAME,
  INDEX_KEY_BYTES,
  KEY_FILE_NAME,
} from '../keyStore';
import type { E2EESearchUnavailableReason } from '../types';

type Backend = ReturnType<Electron.SafeStorage['getSelectedStorageBackend']>;

const unavailable = (reason?: E2EESearchUnavailableReason) => ({
  name: E2EE_SEARCH_KEYCHAIN_UNAVAILABLE_ERROR_NAME,
  ...(reason && { reason }),
});

// A reversible stand-in for the OS keychain. It marks the wrapped bytes, so a
// test can see that the key file never holds the raw key.
const fakeSafeStorage = ({
  available = true,
  backend = 'gnome_libsecret' as Backend,
  shouldReEncrypt = false,
} = {}) => ({
  isAsyncEncryptionAvailable: jest.fn(async () => available),
  getSelectedStorageBackend: jest.fn(() => backend),
  encryptStringAsync: jest.fn(async (plain: string) =>
    Buffer.from(`wrapped:${Buffer.from(plain).toString('hex')}`)
  ),
  decryptStringAsync: jest.fn(async (encrypted: Buffer) => {
    const text = encrypted.toString();
    if (!text.startsWith('wrapped:')) throw new Error('Error while decrypting');
    return {
      result: Buffer.from(text.slice('wrapped:'.length), 'hex').toString(),
      shouldReEncrypt,
    };
  }),
});

describe('e2eeSearch key store', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'e2ee-key-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  // The index files of an open index. A key file that Chromium wrapped with
  // its hard-coded password seals them, so they leave with it. The temp file
  // is a save that a kill stopped.
  const INDEX_FILES = [
    'index.db',
    'index.db-wal',
    'index.db-shm',
    'index.bin',
    'index.bin.123.1700000000000.tmp',
  ];
  const writeIndexFiles = () =>
    Promise.all(
      INDEX_FILES.map((name) => writeFile(path.join(dir, name), 'index'))
    );
  const listDir = async () => (await readdir(dir)).sort();

  it('creates a wrapped key and reads the same key back', async () => {
    const safeStorage = fakeSafeStorage();
    const first = await createKeyStore({
      dir,
      safeStorage,
      platform: 'linux',
    }).load();

    expect(first).toMatchObject({ reset: false });
    expect(first.key).toHaveLength(INDEX_KEY_BYTES);

    const onDisk = await readFile(path.join(dir, KEY_FILE_NAME));
    expect(onDisk.includes(first.key)).toBe(false);
    expect(onDisk.includes(Buffer.from(first.key.toString('base64')))).toBe(
      false
    );

    const second = await createKeyStore({
      dir,
      safeStorage,
      platform: 'linux',
    }).load();
    expect(second).toMatchObject({ reset: false });
    expect(second.key.equals(first.key)).toBe(true);
    expect(await readdir(dir)).toEqual([KEY_FILE_NAME]);
  });

  // Windows has no POSIX mode bits.
  (process.platform === 'win32' ? it.skip : it)(
    'creates the index folder for the user only',
    async () => {
      const indexDir = path.join(dir, 'index');
      await createKeyStore({
        dir: indexDir,
        safeStorage: fakeSafeStorage(),
        platform: 'linux',
      }).load();
      expect((await stat(indexDir)).mode & 0o777).toBe(0o700);
    }
  );

  it('does not ask for the Linux backend on other platforms', async () => {
    const safeStorage = fakeSafeStorage({ backend: 'unknown' });
    const loaded = await createKeyStore({
      dir,
      safeStorage,
      platform: 'darwin',
    }).load();

    expect(loaded.key).toHaveLength(INDEX_KEY_BYTES);
    expect(safeStorage.getSelectedStorageBackend).not.toHaveBeenCalled();
  });

  it.each(['basic_text', 'unknown'] as Backend[])(
    'refuses the %s backend and writes nothing',
    async (backend) => {
      const safeStorage = fakeSafeStorage({ backend });
      await expect(
        createKeyStore({
          dir,
          safeStorage,
          platform: 'linux',
        }).load()
      ).rejects.toMatchObject(unavailable('basic-text-backend'));

      expect(safeStorage.encryptStringAsync).not.toHaveBeenCalled();
      expect(await readdir(dir)).toEqual([]);
    }
  );

  // GNOME with no default keyring: the user cancels the "Choose password for
  // new keyring" prompt, and Chromium wraps with its hard-coded Linux key
  // (prefix v10) while the backend still reads gnome_libsecret.
  it('refuses a Linux wrap with the hard-coded key and writes nothing', async () => {
    const safeStorage = fakeSafeStorage();
    safeStorage.encryptStringAsync.mockImplementation(async (plain: string) =>
      Buffer.concat([Buffer.from('v10'), Buffer.from(plain)])
    );
    await expect(
      createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
      }).load()
    ).rejects.toMatchObject(unavailable('hard-coded-wrap'));

    expect(await readdir(dir)).toEqual([]);
  });

  it('does not trust a Linux key file wrapped with the hard-coded key', async () => {
    const safeStorage = fakeSafeStorage();
    const oldKey = Buffer.alloc(INDEX_KEY_BYTES, 7);
    await writeFile(
      path.join(dir, KEY_FILE_NAME),
      Buffer.concat([
        Buffer.from('v10'),
        Buffer.from(oldKey.toString('base64')),
      ])
    );
    safeStorage.decryptStringAsync.mockImplementation(
      async (encrypted: Buffer) => ({
        result: encrypted.subarray(3).toString(),
        shouldReEncrypt: false,
      })
    );
    const loaded = await createKeyStore({
      dir,
      safeStorage,
      platform: 'linux',
    }).load();

    expect(loaded).toMatchObject({ reset: true });
    expect(loaded.key.equals(oldKey)).toBe(false);
    const onDisk = await readFile(path.join(dir, KEY_FILE_NAME));
    expect(onDisk.subarray(0, 3).toString()).not.toBe('v10');
  });

  it('removes a hard-coded-key file when the new wrap is also hard-coded', async () => {
    const safeStorage = fakeSafeStorage();
    safeStorage.encryptStringAsync.mockImplementation(async (plain: string) =>
      Buffer.concat([Buffer.from('v10'), Buffer.from(plain)])
    );
    await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('v10old'));
    await expect(
      createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
      }).load()
    ).rejects.toMatchObject(unavailable('hard-coded-wrap'));

    expect(await readdir(dir)).toEqual([]);
  });

  it('keeps a v10 key file on macOS, where v10 is the keychain prefix', async () => {
    const safeStorage = fakeSafeStorage();
    safeStorage.encryptStringAsync.mockImplementation(async (plain: string) =>
      Buffer.concat([Buffer.from('v10'), Buffer.from(plain)])
    );
    const loaded = await createKeyStore({
      dir,
      safeStorage,
      platform: 'darwin',
    }).load();

    expect(loaded.key).toHaveLength(INDEX_KEY_BYTES);
    expect(await readdir(dir)).toEqual([KEY_FILE_NAME]);
  });

  // A refused load leaves the index on disk, so it must not
  // leave next to it a key file that anyone can unwrap.
  it('removes a Linux hard-coded-key file when the load is refused', async () => {
    const safeStorage = fakeSafeStorage({ backend: 'basic_text' });
    await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('v10old'));
    await expect(
      createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
      }).load()
    ).rejects.toMatchObject(unavailable('basic-text-backend'));

    expect(await readdir(dir)).toEqual([]);
  });

  describe('with a Linux hard-coded-key file and an index on disk', () => {
    const hardCodedStorage = (backend: Backend) => {
      const safeStorage = fakeSafeStorage({ backend });
      safeStorage.encryptStringAsync.mockImplementation(async (plain: string) =>
        Buffer.concat([Buffer.from('v10'), Buffer.from(plain)])
      );
      return safeStorage;
    };

    it('removes the index files with the key file when the load is refused', async () => {
      await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('v10old'));
      await writeIndexFiles();

      await expect(
        createKeyStore({
          dir,
          safeStorage: hardCodedStorage('basic_text'),
          platform: 'linux',
        }).load()
      ).rejects.toMatchObject(unavailable('basic-text-backend'));

      expect(await listDir()).toEqual([]);
    });

    it('removes the index files with the key file when the new wrap is also hard-coded', async () => {
      await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('v10old'));
      await writeIndexFiles();

      await expect(
        createKeyStore({
          dir,
          safeStorage: hardCodedStorage('gnome_libsecret'),
          platform: 'linux',
        }).load()
      ).rejects.toMatchObject(unavailable('hard-coded-wrap'));

      expect(await listDir()).toEqual([]);
    });

    it('keeps the index files with a key file that is not a v10 wrap', async () => {
      const safeStorage = fakeSafeStorage();
      safeStorage.encryptStringAsync.mockImplementation(async (plain: string) =>
        Buffer.concat([Buffer.from('v11'), Buffer.from(plain)])
      );
      safeStorage.decryptStringAsync.mockImplementation(
        async (encrypted: Buffer) => ({
          result: encrypted.subarray(3).toString(),
          shouldReEncrypt: false,
        })
      );
      const first = await createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
      }).load();
      await writeIndexFiles();

      const again = await createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
      }).load();

      expect(again).toMatchObject({ reset: false });
      expect(again.key.equals(first.key)).toBe(true);
      expect(await listDir()).toEqual([KEY_FILE_NAME, ...INDEX_FILES].sort());
    });
  });

  // The user fixes the keychain: the next load opens the same key.
  it('keeps a keychain-wrapped key file when a load is refused, and the next load opens it', async () => {
    const created = await createKeyStore({
      dir,
      safeStorage: fakeSafeStorage(),
      platform: 'darwin',
    }).load();
    const keyFile = await readFile(path.join(dir, KEY_FILE_NAME));

    await expect(
      createKeyStore({
        dir,
        safeStorage: fakeSafeStorage({ available: false }),
        platform: 'darwin',
      }).load()
    ).rejects.toMatchObject(unavailable('no-encryption'));
    expect(await readFile(path.join(dir, KEY_FILE_NAME))).toEqual(keyFile);

    const again = await createKeyStore({
      dir,
      safeStorage: fakeSafeStorage(),
      platform: 'darwin',
    }).load();
    expect(again).toMatchObject({ reset: false });
    expect(again.key.equals(created.key)).toBe(true);
  });

  it('refuses a system with no encryption and writes nothing', async () => {
    const safeStorage = fakeSafeStorage({ available: false });
    await expect(
      createKeyStore({
        dir,
        safeStorage,
        platform: 'win32',
      }).load()
    ).rejects.toMatchObject(unavailable('no-encryption'));

    expect(await readdir(dir)).toEqual([]);
  });

  it('makes a new key once the keychain works after a refused first load', async () => {
    const safeStorage = fakeSafeStorage({ backend: 'basic_text' });
    const store = createKeyStore({ dir, safeStorage, platform: 'linux' });
    await expect(store.load()).rejects.toMatchObject(
      unavailable('basic-text-backend')
    );

    safeStorage.getSelectedStorageBackend.mockReturnValue('gnome_libsecret');
    const loaded = await store.load();
    expect(loaded).toMatchObject({ reset: false });
    expect(loaded.key).toHaveLength(INDEX_KEY_BYTES);
    expect(await readdir(dir)).toEqual([KEY_FILE_NAME]);
  });

  it.each([
    ['a key file that does not decrypt', Buffer.from('garbage')],
    [
      'a key of the wrong length',
      Buffer.from(`wrapped:${Buffer.from('c2hvcnQ=').toString('hex')}`),
    ],
  ])('replaces %s with a new key and reports a reset', async (_, content) => {
    await writeFile(path.join(dir, KEY_FILE_NAME), content);
    const safeStorage = fakeSafeStorage();

    const loaded = await createKeyStore({
      dir,
      safeStorage,
      platform: 'linux',
    }).load();
    expect(loaded).toMatchObject({ reset: true });

    const again = await createKeyStore({
      dir,
      safeStorage,
      platform: 'linux',
    }).load();
    expect(again).toMatchObject({ reset: false });
    expect(again.key.equals(loaded.key)).toBe(true);
  });

  it('re-wraps the key when the keychain asks for it', async () => {
    const store = createKeyStore({
      dir,
      safeStorage: fakeSafeStorage(),
      platform: 'darwin',
    });
    const created = await store.load();

    const rotating = fakeSafeStorage({ shouldReEncrypt: true });
    const loaded = await createKeyStore({
      dir,
      safeStorage: rotating,
      platform: 'darwin',
    }).load();

    expect(loaded.key.equals(created.key)).toBe(true);
    expect(rotating.encryptStringAsync).toHaveBeenCalledTimes(1);
    expect(await readdir(dir)).toEqual([KEY_FILE_NAME]);
  });

  it.each([
    ['the keychain asks for it', { shouldReEncrypt: true }, undefined],
    ['a wrap key seals an old key file', {}, Buffer.alloc(32, 7)],
  ])(
    'keeps the key file and refuses the load when a re-wrap, because %s, is hard-coded',
    async (_, options, wrapKey) => {
      const created = await createKeyStore({
        dir,
        safeStorage: fakeSafeStorage(),
        platform: 'linux',
      }).load();
      const before = await readFile(path.join(dir, KEY_FILE_NAME));

      const hardCoded = fakeSafeStorage(options);
      hardCoded.encryptStringAsync.mockImplementation(async (plain: string) =>
        Buffer.concat([Buffer.from('v10'), Buffer.from(plain)])
      );
      await expect(
        createKeyStore({
          dir,
          safeStorage: hardCoded,
          platform: 'linux',
        }).load(wrapKey ? { wrapKey } : undefined)
      ).rejects.toMatchObject(unavailable('hard-coded-wrap'));
      expect(
        (await readFile(path.join(dir, KEY_FILE_NAME))).equals(before)
      ).toBe(true);

      const retried = await createKeyStore({
        dir,
        safeStorage: fakeSafeStorage(options),
        platform: 'linux',
      }).load(wrapKey ? { wrapKey } : undefined);
      expect(retried).toMatchObject({ reset: false });
      expect(retried.key.equals(created.key)).toBe(true);
    }
  );

  // The web client derives a key from the user's E2EE
  // private key. The index key is wrapped by that key inside the keychain
  // wrap, so a page that does not hold the private key cannot open the index.
  describe('with a wrap key from the E2EE private key', () => {
    const wrapKey = Buffer.alloc(32, 7);
    const otherWrapKey = Buffer.alloc(32, 8);

    const load = (wrap?: Buffer) =>
      createKeyStore({
        dir,
        safeStorage: fakeSafeStorage(),
        platform: 'darwin',
      }).load(wrap ? { wrapKey: wrap } : undefined);

    it('gives the same index key back with the same wrap key', async () => {
      const created = await load(wrapKey);
      const again = await load(wrapKey);

      expect(created).toMatchObject({ reset: false });
      expect(again).toMatchObject({ reset: false });
      expect(again.key.equals(created.key)).toBe(true);
    });

    it('does not keep the index key readable with the keychain only', async () => {
      const created = await load(wrapKey);
      const unwrapped = (await fakeSafeStorage().decryptStringAsync(
        await readFile(path.join(dir, KEY_FILE_NAME))
      )) as { result: string };

      expect(unwrapped.result.includes(created.key.toString('base64'))).toBe(
        false
      );
      expect(
        Buffer.from(unwrapped.result, 'latin1').includes(created.key)
      ).toBe(false);
    });

    it.each([
      ['another wrap key', () => otherWrapKey],
      ['no wrap key', () => undefined],
    ])('refuses %s and keeps the key file as it is', async (_, wrap) => {
      await load(wrapKey);
      const before = await readFile(path.join(dir, KEY_FILE_NAME));

      await expect(load(wrap())).rejects.toMatchObject({
        name: E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
      });
      expect(
        (await readFile(path.join(dir, KEY_FILE_NAME))).equals(before)
      ).toBe(true);

      const right = await load(wrapKey);
      expect(right).toMatchObject({ reset: false });
    });

    // The key encryption key that HKDF derives from the wrap
    // key, and the decrypted part of the index key, are zeroed after use.
    it('zeroes each derived key after a seal, an open and a refused open', async () => {
      // The module object itself, which keyStore.ts reads on each call.
      const crypto = jest.requireActual<typeof NodeCrypto>('node:crypto');
      const derived: ArrayBuffer[] = [];
      const decrypted: Buffer[] = [];
      const { hkdfSync, createDecipheriv } = crypto;
      const hkdfSpy = jest
        .spyOn(crypto, 'hkdfSync')
        .mockImplementation((...args: Parameters<typeof hkdfSync>) => {
          const key = hkdfSync(...args);
          derived.push(key);
          return key;
        });
      const decipherSpy = jest
        .spyOn(crypto, 'createDecipheriv')
        .mockImplementation(((...args: Parameters<typeof createDecipheriv>) => {
          const decipher = createDecipheriv(...args);
          const update = decipher.update.bind(decipher) as (
            data: Buffer
          ) => Buffer;
          (decipher as unknown as { update: typeof update }).update = (
            data
          ) => {
            const part = update(data);
            decrypted.push(part);
            return part;
          };
          return decipher;
        }) as typeof createDecipheriv);
      try {
        const created = await load(wrapKey);
        const opened = await load(wrapKey);
        await expect(load(otherWrapKey)).rejects.toMatchObject({
          name: E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
        });

        expect(opened.key.equals(created.key)).toBe(true);
        expect(created.key.some((byte) => byte !== 0)).toBe(true);
      } finally {
        hkdfSpy.mockRestore();
        decipherSpy.mockRestore();
      }

      const isZero = (bytes: Uint8Array) => bytes.every((byte) => byte === 0);
      expect(derived).toHaveLength(3);
      expect(derived.map((key) => isZero(new Uint8Array(key)))).toEqual([
        true,
        true,
        true,
      ]);
      expect(decrypted.length).toBeGreaterThan(0);
      expect(decrypted.map(isZero)).toEqual(decrypted.map(() => true));
    });

    it('wraps an old key file with the wrap key and keeps the index key', async () => {
      const old = await load();
      const upgraded = await load(wrapKey);

      expect(upgraded).toMatchObject({ reset: false });
      expect(upgraded.key.equals(old.key)).toBe(true);
      await expect(load()).rejects.toMatchObject({
        name: E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
      });
    });

    // The user index limiter keeps a sealed index on a logout.
    // A key file that the keychain cannot unwrap can still be sealed, so it
    // counts as sealed and survives a logout.
    it('tells a sealed key file from a plain or missing one, and calls an unreadable one sealed', async () => {
      const store = createKeyStore({
        dir,
        safeStorage: fakeSafeStorage(),
        platform: 'darwin',
      });
      await expect(store.isSealed()).resolves.toBe(false);
      await load();
      await expect(store.isSealed()).resolves.toBe(false);
      await load(wrapKey);
      await expect(store.isSealed()).resolves.toBe(true);
      await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('garbage'));
      await expect(store.isSealed()).resolves.toBe(true);
    });

    it('makes a new key when the keychain cannot unwrap the file', async () => {
      await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('garbage'));

      const loaded = await load(wrapKey);
      expect(loaded).toMatchObject({ reset: true });
      expect((await load(wrapKey)).key.equals(loaded.key)).toBe(true);
    });
  });

  // GNOME with no default keyring keeps a keyring prompt open,
  // and safeStorage does not answer while the prompt stays up.
  describe('when the keychain does not answer', () => {
    const KEYCHAIN_TIMEOUT_MS = 50;
    const never = <T>() => new Promise<T>(() => undefined);
    const settlesWithin = async <T>(promise: Promise<T>, ms = 2_000) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          promise,
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => reject(new Error(`did not settle in ${ms} ms`)),
              ms
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    };
    const storeWith = (safeStorage: ReturnType<typeof fakeSafeStorage>) =>
      createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
        keychainTimeoutMs: KEYCHAIN_TIMEOUT_MS,
      });

    it('refuses the load when the wrap does not return', async () => {
      const safeStorage = fakeSafeStorage();
      safeStorage.encryptStringAsync.mockImplementation(() => never());

      await expect(
        settlesWithin(storeWith(safeStorage).load())
      ).rejects.toMatchObject(unavailable('keychain-timeout'));
      expect(await readdir(dir)).toEqual([]);
    });

    it('refuses the load when the availability check does not return', async () => {
      const safeStorage = fakeSafeStorage();
      safeStorage.isAsyncEncryptionAvailable.mockImplementation(() => never());

      await expect(
        settlesWithin(storeWith(safeStorage).load())
      ).rejects.toMatchObject(unavailable('keychain-timeout'));
      expect(await readdir(dir)).toEqual([]);
    });

    it('keeps the key file as it is when its unwrap does not return', async () => {
      const safeStorage = fakeSafeStorage();
      await storeWith(safeStorage).load();
      const before = await readFile(path.join(dir, KEY_FILE_NAME));
      safeStorage.decryptStringAsync.mockImplementation(() => never());

      await expect(
        settlesWithin(storeWith(safeStorage).load())
      ).rejects.toMatchObject(unavailable('keychain-timeout'));
      expect(await readdir(dir)).toEqual([KEY_FILE_NAME]);
      expect(
        (await readFile(path.join(dir, KEY_FILE_NAME))).equals(before)
      ).toBe(true);
    });

    it('writes nothing when the keychain answers after the time limit', async () => {
      const safeStorage = fakeSafeStorage();
      let answer: () => void = () => undefined;
      safeStorage.encryptStringAsync.mockImplementation(
        (plain: string) =>
          new Promise<Buffer<ArrayBuffer>>((resolve) => {
            answer = () =>
              resolve(
                Buffer.from(`wrapped:${Buffer.from(plain).toString('hex')}`)
              );
          })
      );

      await expect(
        settlesWithin(storeWith(safeStorage).load())
      ).rejects.toMatchObject(unavailable('keychain-timeout'));

      // The wrap was asked for, so `answer` delivers a real late reply.
      expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(1);
      answer();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await readdir(dir)).toEqual([]);
    });

    // A late answer deletes nothing, as it writes no key file.
    it('deletes no index file when the wrap answers late with a hard-coded wrap', async () => {
      const safeStorage = fakeSafeStorage();
      let answer: () => void = () => undefined;
      safeStorage.encryptStringAsync.mockImplementation(
        () =>
          new Promise<Buffer<ArrayBuffer>>((resolve) => {
            answer = () =>
              resolve(Buffer.concat([Buffer.from('v10'), Buffer.from('late')]));
          })
      );
      await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('v10old'));
      await writeIndexFiles();
      const before = await listDir();

      await expect(
        settlesWithin(storeWith(safeStorage).load())
      ).rejects.toMatchObject(unavailable('keychain-timeout'));

      // The wrap was asked for, so `answer` delivers a real late reply.
      expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(1);
      answer();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await listDir()).toEqual(before);
      expect(await readFile(path.join(dir, KEY_FILE_NAME), 'utf8')).toBe(
        'v10old'
      );
    });

    it('deletes no index file when the availability check answers late with a hard-coded key file', async () => {
      const safeStorage = fakeSafeStorage({ backend: 'basic_text' });
      let answer: (available: boolean) => void = () => undefined;
      safeStorage.isAsyncEncryptionAvailable.mockImplementation(
        () =>
          new Promise<boolean>((resolve) => {
            answer = resolve;
          })
      );
      await writeFile(path.join(dir, KEY_FILE_NAME), Buffer.from('v10old'));
      await writeIndexFiles();
      const before = await listDir();

      await expect(
        settlesWithin(storeWith(safeStorage).load())
      ).rejects.toMatchObject(unavailable('keychain-timeout'));

      answer(true);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await listDir()).toEqual(before);
    });

    // The open clears the wrap key when the load returns. A late re-wrap of an
    // old key file would seal the index key with a key of zeros.
    it('does not re-wrap an old key file when its unwrap answers after the time limit', async () => {
      const safeStorage = fakeSafeStorage();
      await storeWith(safeStorage).load();
      const before = await readFile(path.join(dir, KEY_FILE_NAME));
      const unwrapNow = safeStorage.decryptStringAsync.getMockImplementation();
      let answer: () => void = () => undefined;
      safeStorage.decryptStringAsync.mockImplementation(
        (encrypted: Buffer) =>
          new Promise((resolve, reject) => {
            answer = () => unwrapNow?.(encrypted).then(resolve, reject);
          })
      );
      const wrapKey = Buffer.alloc(32, 7);

      await expect(
        settlesWithin(storeWith(safeStorage).load({ wrapKey }))
      ).rejects.toMatchObject(unavailable('keychain-timeout'));
      wrapKey.fill(0);

      answer();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(2);
      expect(
        (await readFile(path.join(dir, KEY_FILE_NAME))).equals(before)
      ).toBe(true);
    });

    it('waits for a keychain that answers within the time limit', async () => {
      const safeStorage = fakeSafeStorage();
      safeStorage.encryptStringAsync.mockImplementation(async (plain) => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return Buffer.from(`wrapped:${Buffer.from(plain).toString('hex')}`);
      });

      const loaded = await createKeyStore({
        dir,
        safeStorage,
        platform: 'linux',
        keychainTimeoutMs: 1_000,
      }).load();

      expect(loaded).toMatchObject({ reset: false });
      expect(await readdir(dir)).toEqual([KEY_FILE_NAME]);
    });

    // A logout or another user's open then keeps the index.
    it('calls the index sealed when the unwrap does not return', async () => {
      const safeStorage = fakeSafeStorage();
      await storeWith(safeStorage).load();
      safeStorage.decryptStringAsync.mockImplementation(() => never());

      await expect(
        settlesWithin(storeWith(safeStorage).isSealed())
      ).resolves.toBe(true);
    });

    it('writes no key file when the time runs out during the write', async () => {
      const fsPromises =
        jest.requireActual<typeof NodeFsPromises>('node:fs/promises');
      const { writeFile: realWriteFile } = fsPromises;
      const writeSpy = jest
        .spyOn(fsPromises, 'writeFile')
        .mockImplementation(
          async (...args: Parameters<typeof realWriteFile>) => {
            await new Promise((resolve) =>
              setTimeout(resolve, KEYCHAIN_TIMEOUT_MS * 2)
            );
            return realWriteFile(...args);
          }
        );
      try {
        await expect(
          settlesWithin(storeWith(fakeSafeStorage()).load())
        ).rejects.toMatchObject(unavailable('keychain-timeout'));
        await new Promise((resolve) =>
          setTimeout(resolve, KEYCHAIN_TIMEOUT_MS * 4)
        );
      } finally {
        writeSpy.mockRestore();
      }
      expect(await readdir(dir)).toEqual([]);
    });

    it('zeroes the key of an unwrap that answers after the time limit', async () => {
      const safeStorage = fakeSafeStorage();
      await storeWith(safeStorage).load();
      const unwrapNow = safeStorage.decryptStringAsync.getMockImplementation();
      let answer: () => void = () => undefined;
      safeStorage.decryptStringAsync.mockImplementation(
        (encrypted: Buffer) =>
          new Promise((resolve, reject) => {
            answer = () => unwrapNow?.(encrypted).then(resolve, reject);
          })
      );
      const { from } = Buffer;
      const keys: Buffer[] = [];
      const fromSpy = jest.spyOn(Buffer, 'from').mockImplementation(((
        ...args: unknown[]
      ) => {
        const made = (from as (...a: unknown[]) => Buffer)(...args);
        if (args[1] === 'base64' && made.length === INDEX_KEY_BYTES) {
          keys.push(made);
        }
        return made;
      }) as typeof from);
      try {
        await expect(
          settlesWithin(storeWith(safeStorage).load())
        ).rejects.toMatchObject(unavailable('keychain-timeout'));
        answer();
        await new Promise((resolve) => setTimeout(resolve, 50));
      } finally {
        fromSpy.mockRestore();
      }
      expect(keys).toHaveLength(1);
      expect(keys[0].every((byte) => byte === 0)).toBe(true);
    });
  });
});
