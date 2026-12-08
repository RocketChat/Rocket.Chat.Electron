import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createSearchHost } from '../host';
import { indexLimitOf, limitedReasonOf } from '../indexLimit';
import { collectIndexStats } from '../lifecycle';
import { createFakeWorkers } from './fakeWorkers';

describe('indexLimitOf', () => {
  it('has no reason on the file store', () => {
    expect(indexLimitOf({ store: 'file' })).toEqual({
      store: 'file',
    });
  });

  it('reports the native module when the file store did not open', () => {
    expect(
      indexLimitOf({
        store: 'snapshot',
        fileStoreError: { name: 'Error', code: 'ERR_DLOPEN_FAILED' },
      })
    ).toEqual({ store: 'snapshot', reason: 'native-module-unavailable' });
  });

  // Settings names the native module only when it did not load. Another
  // error is specific to the index folder.
  it.each([
    ['another code', { name: 'Error', code: 'SQLITE_CANTOPEN' }],
    ['no code', { name: 'Error' }],
  ])('has no reason for a file store error with %s', (_, fileStoreError) => {
    expect(
      indexLimitOf({
        store: 'snapshot',
        fileStoreError,
      })
    ).toEqual({ store: 'snapshot' });
  });
});

describe('limitedReasonOf', () => {
  it('returns the first reason of the users of a server', () => {
    expect(
      limitedReasonOf([
        { store: 'file' },
        { store: 'snapshot', reason: 'native-module-unavailable' },
      ])
    ).toBe('native-module-unavailable');
    expect(limitedReasonOf([{ store: 'file' }])).toBeUndefined();
  });
});

describe('index stats carry the limit', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'e2ee-limit-'));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('adds the store and the reason of an open limited index', async () => {
    const host = createSearchHost({ spawn: createFakeWorkers().spawn });
    const url = 'https://chat.example.com';
    const { serverDirName } = await import('../lifecycle');
    const indexId = path.join(root, serverDirName(url), 'user-1');
    await host.open(indexId, {
      userId: 'user-1',
      dir: indexId,
      indexKey: { key: Buffer.alloc(32), reset: false },
    });
    const stats = await collectIndexStats({
      host,
      rootDir: root,
      serverUrls: [url],
      limitOf: () => ({
        store: 'snapshot',
        reason: 'native-module-unavailable',
      }),
    });
    expect(stats[0]).toMatchObject({
      serverUrl: url,
      store: 'snapshot',
      limitedReason: 'native-module-unavailable',
    });
    await host.dispose();
  });
});
