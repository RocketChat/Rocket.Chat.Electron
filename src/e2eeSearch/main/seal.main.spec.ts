import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createSearchHost } from '../host';
import type { SearchHost, WorkerTransport } from '../host';
import { INDEX_DB_FILE_NAME } from '../indexFiles';
import { createE2EESearchIpcHandler, E2EE_SEARCH_LOCKED_RESULT } from '../ipc';
import type { E2EESearchSender } from '../ipc';
import {
  createKeyStore,
  E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME,
  KEY_FILE_NAME,
} from '../keyStore';
import { loadOwnedIndexKey } from '../ownerKey';
import type { OwnerKeyFingerprint } from '../ownerKey';
import type { E2EESearchDoc, E2EESearchHit } from '../types';
import { createWorkerHandler } from '../workerHandler';
import type { WorkerResponse } from '../workerProtocol';

// The bridge, the key store and the worker together. For a user
// whose server names an E2EE key, nothing reaches the disk before the wrap
// key, and the key file on the disk is sealed by the wrap key.

const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

const NEEDLE = 'zanzibarquokka';
const SERVER = 'https://a.example.com/';
const USER = 'user1';

const spawn = (): WorkerTransport => {
  const handler = createWorkerHandler({ DatabaseSync });
  const listeners: Array<(response: WorkerResponse) => void> = [];
  return {
    postMessage: (request) => {
      void handler
        .handle(request)
        .then((response) =>
          listeners.forEach((listener) => listener(response))
        );
    },
    onMessage: (listener) => listeners.push(listener),
    onExit: () => undefined,
    kill: () => undefined,
  };
};

// A reversible stand-in for the OS keychain, as in keyStore.main.spec.ts.
const safeStorage = {
  isAsyncEncryptionAvailable: async () => true,
  getSelectedStorageBackend: () => 'gnome_libsecret' as const,
  encryptStringAsync: async (plain: string) =>
    Buffer.from(`wrapped:${Buffer.from(plain).toString('hex')}`),
  decryptStringAsync: async (encrypted: Buffer) => {
    const text = encrypted.toString();
    if (!text.startsWith('wrapped:')) throw new Error('Error while decrypting');
    return {
      result: Buffer.from(text.slice('wrapped:'.length), 'hex').toString(),
      shouldReEncrypt: false,
    };
  },
};

const doc = (id: string, body: string): E2EESearchDoc => ({
  id,
  rid: 'r1',
  uid: 'u1',
  username: 'ana',
  ts: 1000,
  updatedAt: 1000,
  kind: 'text',
  body,
});

const createSender = (id: number) => {
  const navigated: Array<() => void> = [];
  const sender: E2EESearchSender & { navigate(): void } = {
    id,
    once: () => undefined,
    on: (_event, listener) => navigated.push(listener),
    navigate: () => navigated.forEach((listener) => listener()),
  };
  return sender;
};

// A fingerprint in the stored form: 64 hex digits.
const OWNER_KEY = 'a'.repeat(64);

describe('E2EE search index sealing', () => {
  let root: string;
  let dir: string;
  let host: SearchHost;
  let closes: Promise<void>[];
  // What the server says about the user's E2EE public key.
  let ownerKey: OwnerKeyFingerprint;
  let handle: ReturnType<typeof createE2EESearchIpcHandler>;
  // A new webview for each test, so `reload` ends only the session of the
  // test.
  let webview: ReturnType<typeof createSender>;

  const keyStore = () => createKeyStore({ dir, safeStorage });
  const wrapKeyOf = (byte: number) => new Uint8Array(32).fill(byte);
  const keyFile = () => path.join(dir, KEY_FILE_NAME);

  // Ends the document, and waits until its index is saved and closed.
  const reload = async () => {
    webview.navigate();
    await Promise.all(closes);
  };

  const search = async () =>
    (
      (await handle({ sender: webview }, 'search', {
        text: NEEDLE,
      })) as E2EESearchHit[]
    ).map((hit) => hit.id);

  beforeEach(() => {
    webview = createSender(11);
    root = mkdtempSync(path.join(tmpdir(), 'e2ee-seal-'));
    dir = path.join(root, USER);
    host = createSearchHost({ spawn });
    closes = [];
    ownerKey = OWNER_KEY;
    handle = createE2EESearchIpcHandler({
      resolveServerUrl: () => SERVER,
      verifyUserId: async () => true,
      fetchOwnerKey: async () => ownerKey,
      openIndex: async (_serverUrl, userId, wrapKey, fingerprint) => {
        const indexKey = await loadOwnedIndexKey({
          dir,
          ownerKey: fingerprint,
          host,
          loadKey: () => keyStore().load({ wrapKey }),
        }).finally(() => wrapKey?.fill(0));
        const result = await host.open(dir, { userId, dir, indexKey });
        return { indexId: dir, result: result as any };
      },
      call: (indexId, method, ...args) => host.call(indexId, method, ...args),
      close: (indexId) => {
        const closing = host.close(indexId);
        closes.push(closing);
        return closing;
      },
      isEnabled: () => true,
      roomsOf: () => ['r1'],
      wipeIndex: async (indexId) => {
        await host.discard(indexId);
        rmSync(indexId, { recursive: true, force: true });
      },
      userIndexId: () => dir,
      logError: () => undefined,
      logNotOpen: () => undefined,
      logOwnerKeyError: () => undefined,
    });
  });

  afterEach(async () => {
    await host.dispose();
    rmSync(root, { recursive: true, force: true });
  });

  it('writes nothing before the wrap key, and seals the key file after it', async () => {
    await expect(
      handle({ sender: webview }, 'open', { userId: USER })
    ).resolves.toEqual(E2EE_SEARCH_LOCKED_RESULT);
    expect(existsSync(keyFile())).toBe(false);
    expect(existsSync(path.join(dir, INDEX_DB_FILE_NAME))).toBe(false);

    await handle({ sender: webview }, 'open', {
      userId: USER,
      wrapKey: wrapKeyOf(1),
    });
    await handle({ sender: webview }, 'upsert', [doc('m1', NEEDLE)]);
    await expect(search()).resolves.toEqual(['m1']);
    await expect(keyStore().isSealed()).resolves.toBe(true);
  });

  it('seals a key file that is not sealed at the next open with the wrap key, and keeps its index', async () => {
    // An index opened with no wrap key while the user had no E2EE key.
    ownerKey = null;
    await handle({ sender: webview }, 'open', { userId: USER });
    await handle({ sender: webview }, 'upsert', [doc('m1', NEEDLE)]);
    await reload();
    await expect(keyStore().isSealed()).resolves.toBe(false);
    const plainKeyFile = readFileSync(keyFile());
    ownerKey = OWNER_KEY;

    // E2EE locked: the old key file stays as it is, and the index stays shut.
    await expect(
      handle({ sender: webview }, 'open', { userId: USER })
    ).resolves.toEqual(E2EE_SEARCH_LOCKED_RESULT);
    expect(readFileSync(keyFile())).toEqual(plainKeyFile);

    await handle({ sender: webview }, 'open', {
      userId: USER,
      wrapKey: wrapKeyOf(1),
    });
    await expect(keyStore().isSealed()).resolves.toBe(true);
    await expect(search()).resolves.toEqual(['m1']);
  });

  it('refuses another wrap key for a sealed key file and keeps the file', async () => {
    await handle({ sender: webview }, 'open', {
      userId: USER,
      wrapKey: wrapKeyOf(1),
    });
    await handle({ sender: webview }, 'upsert', [doc('m1', NEEDLE)]);
    await reload();
    const sealedKeyFile = readFileSync(keyFile());

    await expect(
      handle({ sender: webview }, 'open', {
        userId: USER,
        wrapKey: wrapKeyOf(2),
      })
    ).rejects.toMatchObject({ name: E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME });
    expect(readFileSync(keyFile())).toEqual(sealedKeyFile);

    // With no wrap key, the index stays shut and the key file stays.
    await expect(
      handle({ sender: webview }, 'open', { userId: USER })
    ).resolves.toEqual(E2EE_SEARCH_LOCKED_RESULT);
    expect(readFileSync(keyFile())).toEqual(sealedKeyFile);

    // The server confirms that the user has no E2EE key any more (a key
    // reset). The old index cannot open again, so a new index replaces it.
    ownerKey = null;
    await expect(
      handle({ sender: webview }, 'open', { userId: USER })
    ).resolves.not.toEqual(E2EE_SEARCH_LOCKED_RESULT);
    expect(readFileSync(keyFile())).not.toEqual(sealedKeyFile);
    await expect(search()).resolves.toEqual([]);
  });
});
