import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { writeFileAtomic } from '../writeFileAtomic';

describe('writeFileAtomic', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'write-file-atomic-'));
    file = path.join(dir, 'state.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('replaces the file and leaves no temp file', async () => {
    writeFileSync(file, 'old');

    await expect(writeFileAtomic(file, 'new')).resolves.toBe(true);

    expect(readFileSync(file, 'utf8')).toBe('new');
    expect(readdirSync(dir)).toEqual(['state.json']);
  });

  it('keeps the file when shouldCommit says no', async () => {
    writeFileSync(file, 'old');

    await expect(
      writeFileAtomic(file, 'new', { shouldCommit: () => false })
    ).resolves.toBe(false);

    expect(readFileSync(file, 'utf8')).toBe('old');
    expect(readdirSync(dir)).toEqual(['state.json']);
  });

  it('removes the temp file when the rename fails', async () => {
    // A folder in the place of the file makes the rename fail.
    mkdirSync(file);
    writeFileSync(path.join(file, 'child'), 'x');

    await expect(writeFileAtomic(file, 'new')).rejects.toThrow();

    expect(readdirSync(dir)).toEqual(['state.json']);
  });

  if (process.platform !== 'win32') {
    it('creates the file for the user only', async () => {
      await writeFileAtomic(file, 'new');

      expect(statSync(file).mode & 0o777).toBe(0o600);
    });
  }
});
