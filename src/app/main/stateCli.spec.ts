import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

import { app } from 'electron';

import { logger } from '../../logging';
import * as store from '../../store';
import {
  STATE_CLI_ENV_VAR,
  exportStateToCli,
  getCommandLineSwitch,
  isStateCliEnabled,
  loadStateFromCli,
} from './stateCli';

jest.mock('electron', () => ({
  app: {
    isPackaged: false,
    commandLine: {
      hasSwitch: jest.fn(),
      getSwitchValue: jest.fn(),
    },
  },
}));

jest.mock('../../logging', () => ({
  logger: {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock('../../store', () => ({
  select: jest.fn(),
  safeSelect: jest.fn(),
}));

describe('stateCli', () => {
  const originalArgv = process.argv;
  const originalEnvValue = process.env[STATE_CLI_ENV_VAR];

  beforeEach(() => {
    jest.clearAllMocks();
    (app as unknown as { isPackaged: boolean }).isPackaged = false;
    delete process.env[STATE_CLI_ENV_VAR];
    (app.commandLine.hasSwitch as jest.Mock).mockReturnValue(false);
    (app.commandLine.getSwitchValue as jest.Mock).mockReturnValue('');
    process.argv = [...originalArgv];
  });

  afterAll(() => {
    process.argv = originalArgv;
    if (originalEnvValue === undefined) {
      delete process.env[STATE_CLI_ENV_VAR];
    } else {
      process.env[STATE_CLI_ENV_VAR] = originalEnvValue;
    }
  });

  describe('getCommandLineSwitch', () => {
    it('returns value from --switch=value format', () => {
      const result = getCommandLineSwitch('test-flag', [
        'node',
        'app',
        '--test-flag=my-value',
      ]);
      expect(result).toBe('my-value');
    });

    it('returns value from --switch value format', () => {
      const result = getCommandLineSwitch('test-flag', [
        'node',
        'app',
        '--test-flag',
        'my-value',
      ]);
      expect(result).toBe('my-value');
    });

    it('strips enclosing quotes from value', () => {
      expect(
        getCommandLineSwitch('test-flag', ['--test-flag="quoted/path"'])
      ).toBe('quoted/path');
      expect(
        getCommandLineSwitch('test-flag', ['--test-flag', "'single/quoted'"])
      ).toBe('single/quoted');
    });

    it('returns null when switch is not present', () => {
      const result = getCommandLineSwitch('missing', ['--other=123']);
      expect(result).toBeNull();
    });

    it('does not treat following flag as switch value in space-separated format', () => {
      const result = getCommandLineSwitch('test-flag', [
        '--test-flag',
        '--other-flag',
      ]);
      expect(result).toBeNull();
    });

    it('falls back to app.commandLine when switch not in argv array', () => {
      (app.commandLine.hasSwitch as jest.Mock).mockReturnValue(true);
      (app.commandLine.getSwitchValue as jest.Mock).mockReturnValue('from-app');

      const result = getCommandLineSwitch('test-flag', []);
      expect(result).toBe('from-app');
    });
  });

  describe('isStateCliEnabled', () => {
    it('returns true for unpackaged builds', () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = false;
      expect(isStateCliEnabled()).toBe(true);
    });

    it('returns false for packaged builds without explicit env var', () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = true;
      expect(isStateCliEnabled()).toBe(false);
    });

    it('returns true for packaged builds when ROCKETCHAT_ENABLE_STATE_CLI is 1 or true', () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = true;
      process.env[STATE_CLI_ENV_VAR] = '1';
      expect(isStateCliEnabled()).toBe(true);

      process.env[STATE_CLI_ENV_VAR] = 'true';
      expect(isStateCliEnabled()).toBe(true);
    });
  });

  describe('loadStateFromCli', () => {
    it('returns empty object when no state path is specified', async () => {
      const result = await loadStateFromCli();
      expect(result).toEqual({});
    });

    it('ignores --load-state in packaged builds without explicit env var', async () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = true;
      const readSpy = jest.spyOn(fs.promises, 'readFile');

      const result = await loadStateFromCli('fixtures/state.json');

      expect(result).toEqual({});
      expect(readSpy).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('allows --load-state in packaged builds when explicit env var is set', async () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = true;
      process.env[STATE_CLI_ENV_VAR] = '1';
      const mockState = { isMenuBarEnabled: false };
      jest
        .spyOn(fs.promises, 'readFile')
        .mockResolvedValueOnce(JSON.stringify(mockState));

      const result = await loadStateFromCli('fixtures/state.json');
      expect(result).toEqual(mockState);
    });

    it('loads and parses state from specified file path', async () => {
      const mockState = {
        isMenuBarEnabled: false,
        isTrayIconEnabled: true,
      };
      jest
        .spyOn(fs.promises, 'readFile')
        .mockResolvedValueOnce(JSON.stringify(mockState));

      const result = await loadStateFromCli('fixtures/state.json');
      expect(result).toEqual(mockState);
      expect(fs.promises.readFile).toHaveBeenCalledWith(
        path.resolve(process.cwd(), 'fixtures/state.json'),
        'utf8'
      );
    });

    it('rejects sensitive keys such as trustedCertificates, externalProtocols, servers, Jitsi, NTLM, updateChannel, developerMode, and downloads', async () => {
      const mockState = {
        isMenuBarEnabled: false,
        trustedCertificates: { 'https://evil.example': 'fp' },
        notTrustedCertificates: { 'https://evil.example': 'fp2' },
        externalProtocols: { custom: true },
        servers: [{ url: 'https://open.rocket.chat' }],
        allowedJitsiServers: { 'https://meet.example': true },
        allowedNTLMCredentialsDomains: 'evil.example',
        isNTLMCredentialsEnabled: true,
        updateChannel: 'pull-request',
        isDeveloperModeEnabled: true,
        downloads: { '1': { itemId: '1' } },
      };
      jest
        .spyOn(fs.promises, 'readFile')
        .mockResolvedValueOnce(JSON.stringify(mockState));

      const result = await loadStateFromCli('fixtures/unsafe-state.json');

      expect(result).toEqual({ isMenuBarEnabled: false });
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('trustedCertificates')
      );
    });

    it('returns empty object on file read failure', async () => {
      jest
        .spyOn(fs.promises, 'readFile')
        .mockRejectedValueOnce(new Error('ENOENT'));

      const result = await loadStateFromCli('nonexistent.json');
      expect(result).toEqual({});
    });

    it('returns empty object on invalid JSON content', async () => {
      jest
        .spyOn(fs.promises, 'readFile')
        .mockResolvedValueOnce('{ invalid json');

      const result = await loadStateFromCli('corrupted.json');
      expect(result).toEqual({});
    });

    it('returns empty object when JSON is not an object (e.g. array)', async () => {
      jest
        .spyOn(fs.promises, 'readFile')
        .mockResolvedValueOnce(JSON.stringify(['array']));

      const result = await loadStateFromCli('array.json');
      expect(result).toEqual({});
    });
  });

  describe('exportStateToCli', () => {
    it('does nothing when no export path is specified', () => {
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockReturnValue(undefined);
      const writeSpy = jest
        .spyOn(fs, 'writeFileSync')
        .mockReturnValue(undefined);

      exportStateToCli();
      expect(mkdirSpy).not.toHaveBeenCalled();
      expect(writeSpy).not.toHaveBeenCalled();
    });

    it('ignores --export-state in packaged builds without explicit env var', () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = true;
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockReturnValue(undefined);
      const writeSpy = jest
        .spyOn(fs, 'writeFileSync')
        .mockReturnValue(undefined);

      exportStateToCli('export/state.json');

      expect(mkdirSpy).not.toHaveBeenCalled();
      expect(writeSpy).not.toHaveBeenCalled();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('refuses to export over overridden-settings.json', () => {
      const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockReturnValue(undefined);
      const writeSpy = jest
        .spyOn(fs, 'writeFileSync')
        .mockReturnValue(undefined);

      exportStateToCli('/some/dir/overridden-settings.json');

      expect(mkdirSpy).not.toHaveBeenCalled();
      expect(writeSpy).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalled();
    });

    it('allows --export-state in packaged builds when explicit env var is set', () => {
      (app as unknown as { isPackaged: boolean }).isPackaged = true;
      process.env[STATE_CLI_ENV_VAR] = '1';
      (store.safeSelect as jest.Mock).mockReturnValue({
        isMenuBarEnabled: true,
      });

      const mkdirSpy = jest
        .spyOn(fs, 'mkdirSync')
        .mockReturnValue(undefined as any);
      const writeSpy = jest
        .spyOn(fs, 'writeFileSync')
        .mockReturnValue(undefined as any);
      const renameSpy = jest
        .spyOn(fs, 'renameSync')
        .mockReturnValue(undefined as any);

      exportStateToCli('export/state.json');

      expect(mkdirSpy).toHaveBeenCalled();
      expect(writeSpy).toHaveBeenCalled();
      expect(renameSpy).toHaveBeenCalled();
    });

    it('exports persistable state to the specified path with unique temp name and owner-only permissions', () => {
      const mockState = { isMenuBarEnabled: true };
      (store.safeSelect as jest.Mock).mockReturnValue(mockState);
      jest
        .spyOn(crypto, 'randomUUID')
        .mockReturnValueOnce('11111111-2222-3333-4444-555555555555');

      const mkdirSpy = jest
        .spyOn(fs, 'mkdirSync')
        .mockReturnValue(undefined as any);
      const rmSpy = jest.spyOn(fs, 'rmSync').mockReturnValue(undefined);
      const writeSpy = jest
        .spyOn(fs, 'writeFileSync')
        .mockReturnValue(undefined as any);
      const renameSpy = jest
        .spyOn(fs, 'renameSync')
        .mockReturnValue(undefined as any);

      exportStateToCli('export/state.json');

      const expectedPath = path.resolve(process.cwd(), 'export/state.json');
      const expectedTmpPath = `${expectedPath}.11111111-2222-3333-4444-555555555555.tmp`;
      expect(mkdirSpy).toHaveBeenCalledWith(path.dirname(expectedPath), {
        recursive: true,
      });
      expect(rmSpy).not.toHaveBeenCalled();
      expect(writeSpy).toHaveBeenCalledWith(
        expectedTmpPath,
        JSON.stringify(mockState, null, 2),
        {
          encoding: 'utf8',
          flag: 'wx',
          mode: 0o600,
        }
      );
      expect(renameSpy).toHaveBeenCalledWith(expectedTmpPath, expectedPath);
    });

    it('does not delete temporary file when exclusive write fails before creation', () => {
      (store.safeSelect as jest.Mock).mockReturnValue({
        isMenuBarEnabled: true,
      });
      jest.spyOn(fs, 'mkdirSync').mockReturnValue(undefined as any);
      const rmSpy = jest.spyOn(fs, 'rmSync').mockReturnValue(undefined);
      jest.spyOn(fs, 'writeFileSync').mockImplementationOnce(() => {
        throw new Error('EEXIST');
      });

      expect(() => exportStateToCli('restricted/state.json')).not.toThrow();
      expect(rmSpy).not.toHaveBeenCalled();
    });

    it('cleans up temporary file when rename fails after creation', () => {
      (store.safeSelect as jest.Mock).mockReturnValue({
        isMenuBarEnabled: true,
      });
      jest
        .spyOn(crypto, 'randomUUID')
        .mockReturnValueOnce('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
      jest.spyOn(fs, 'mkdirSync').mockReturnValue(undefined as any);
      const rmSpy = jest.spyOn(fs, 'rmSync').mockReturnValue(undefined);
      jest.spyOn(fs, 'writeFileSync').mockReturnValue(undefined as any);
      jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => {
        throw new Error('EACCES');
      });

      expect(() => exportStateToCli('restricted/state.json')).not.toThrow();
      const expectedTmpPath = `${path.resolve(process.cwd(), 'restricted/state.json')}.aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.tmp`;
      expect(rmSpy).toHaveBeenCalledWith(expectedTmpPath, { force: true });
      expect(rmSpy).toHaveBeenCalledTimes(1);
    });
  });
});
