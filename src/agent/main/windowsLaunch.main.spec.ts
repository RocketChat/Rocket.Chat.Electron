import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { launchOf } from './windowsLaunch';

describe('launchOf', () => {
  it('starts a real program as it is, with no shell', () => {
    const args = ['a & b', '"'];
    expect(launchOf('C:\\a & b\\claude.exe', args, 'win32')).toEqual({
      file: 'C:\\a & b\\claude.exe',
      args,
    });
    expect(launchOf('/opt/codex', args, 'linux')).toEqual({
      file: '/opt/codex',
      args,
    });
  });

  it('escapes the path once and the arguments twice for a .cmd file', () => {
    const { file, args } = launchOf('C:\\a&b\\codex.cmd', ['x"&y'], 'win32');
    expect(file).toMatch(/\\System32\\cmd\.exe$/);
    expect(args).toEqual([
      '/d',
      '/s',
      '/c',
      '"C:\\a^&b\\codex.cmd ^^^"x\\^^^"^^^&y^^^""',
    ]);
  });

  (process.platform === 'win32' ? it : it.skip)(
    'gives an npm program its exact arguments, and runs no part of them',
    () => {
      const dir = mkdtempSync(path.join(tmpdir(), 'windows-launch-'));
      try {
        const folder = path.join(dir, 'a & b %OS% (c) ^d');
        mkdirSync(folder);
        writeFileSync(
          path.join(folder, 'args.js'),
          'console.log(JSON.stringify(process.argv.slice(2)))'
        );
        // As npm writes it: the file passes its arguments on with %*. It names node.exe because
        // yarn puts its own node.cmd first on PATH, which would pass them on once more.
        const program = path.join(folder, 'codex.cmd');
        writeFileSync(program, '@node.exe "%~dp0args.js" %*\r\n');
        const sent = [
          'app-server',
          'model="a b"',
          'x" & echo INJECTED & "',
          '& echo INJECTED',
          '%OS%',
          'C:\\end\\',
        ];

        const { file, args, ...options } = launchOf(program, sent);
        const { stdout } = spawnSync(file, args, {
          ...options,
          encoding: 'utf8',
        });

        expect(JSON.parse(stdout)).toEqual(sent);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  );
});
