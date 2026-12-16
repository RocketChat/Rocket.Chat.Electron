import fs from 'fs';
import os from 'os';
import path from 'path';

import type { IScopedLogger } from '../../logging/scopes';
import { tightenExistingFile } from './ownerOnlyFile';

const logger: IScopedLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

const posixIt = process.platform === 'win32' ? it.skip : it;

describe('tightenExistingFile', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    jest.clearAllMocks();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-only-'));
    file = path.join(dir, 'config.json');
    fs.writeFileSync(file, '{}');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  posixIt('restricts a file that was created with a looser mode', () => {
    fs.chmodSync(file, 0o666);

    tightenExistingFile(file, logger);

    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('does nothing when the file does not exist yet', () => {
    tightenExistingFile(path.join(dir, 'missing.json'), logger);

    expect(logger.warn).not.toHaveBeenCalled();
  });

  posixIt('logs and ignores a chmod failure', () => {
    const error = Object.assign(new Error('denied'), { code: 'EPERM' });
    jest.spyOn(fs, 'chmodSync').mockImplementation(() => {
      throw error;
    });

    expect(() => tightenExistingFile(file, logger)).not.toThrow();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining(file),
      error
    );
  });

  it('does not change the mode on Windows', () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const chmod = jest.spyOn(fs, 'chmodSync');
    try {
      tightenExistingFile(file, logger);

      expect(chmod).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(process, 'platform', platform!);
    }
  });
});
