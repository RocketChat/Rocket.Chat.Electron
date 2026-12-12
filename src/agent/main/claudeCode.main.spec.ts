import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  claudeAuthLabel,
  findExecutable,
  findTools,
  folderRule,
  loginShellCandidates,
  mergePaths,
  readShellPath,
} from './claudeCode';

const dir = mkdtempSync(path.join(tmpdir(), 'agent-path-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const script = (name: string, body: string) => {
  const file = path.join(dir, name);
  writeFileSync(file, `#!/bin/sh\n${body}`);
  chmodSync(file, 0o755);
  return file;
};

const unix = process.platform === 'win32' ? describe.skip : describe;

unix('findExecutable', () => {
  it('returns the first match on the search path, or null', async () => {
    const empty = path.join(dir, 'empty');
    const bin = path.join(dir, 'bin');
    mkdirSync(empty);
    mkdirSync(bin);
    writeFileSync(path.join(bin, 'tool'), '');
    chmodSync(path.join(bin, 'tool'), 0o755);

    const searchPath = [empty, bin].join(path.delimiter);
    await expect(findExecutable('tool', searchPath)).resolves.toBe(
      path.join(bin, 'tool')
    );
    await expect(findExecutable('missing', searchPath)).resolves.toBeNull();
  });
});

unix('readShellPath', () => {
  it('reads PATH as the login shell sets it, also when its startup prints text', async () => {
    // A stand-in for the user's shell: its startup files print a banner and add a folder to PATH.
    const shell = script(
      'login-shell',
      'echo "Welcome $PATH"\nPATH=/from/login/shell:$PATH\nexport PATH\nexec /bin/sh -c "$2"\n'
    );

    const found = await readShellPath(shell);
    expect(found?.split(path.delimiter)[0]).toBe('/from/login/shell');
  });

  it('reports nothing when the shell does not print PATH', async () => {
    await expect(
      readShellPath(script('broken-shell', 'exit 1\n'))
    ).resolves.toBeUndefined();
    await expect(
      readShellPath(path.join(dir, 'no-such-shell'))
    ).resolves.toBeUndefined();
  });

  it('gives up at the deadline and stops a descendant that keeps the output open', async () => {
    const pidFile = path.join(dir, 'descendant.pid');
    const shell = script(
      'hanging-shell',
      `sleep 60 &\necho $! > '${pidFile}'\nwait\n`
    );
    const isRunning = (pid: number) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    // Polls with the real clock; the fake timers move only the deadline of the code under test.
    const until = async (condition: () => boolean) => {
      const end = Date.now() + 5000;
      while (!condition() && Date.now() < end) {
        // eslint-disable-next-line no-await-in-loop -- polls a real process
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'Date'] });
    try {
      const found = readShellPath(shell);
      await until(
        () =>
          existsSync(pidFile) && readFileSync(pidFile, 'utf8').endsWith('\n')
      );
      const descendant = Number(readFileSync(pidFile, 'utf8'));

      jest.advanceTimersByTime(5000);

      await expect(found).resolves.toBeUndefined();
      await until(() => !isRunning(descendant));
      expect(isRunning(descendant)).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('mergePaths', () => {
  it('keeps the first copy of each folder, in order', () => {
    const [a, b, c] = ['/a', '/b', '/c'];
    expect(
      mergePaths(
        [a, b].join(path.delimiter),
        undefined,
        [b, c].join(path.delimiter)
      )
    ).toBe([a, b, c].join(path.delimiter));
  });
});

describe('loginShellCandidates', () => {
  it('tries each shell once', () => {
    const candidates = loginShellCandidates('/bin/zsh', '/bin/zsh');
    expect(candidates.filter((shell) => shell === '/bin/zsh')).toHaveLength(1);
    expect(candidates[0]).toBe('/bin/zsh');
  });
});

unix('findTools', () => {
  // Each case gets its own folder of stand-in tools.
  const tools = (name: string, files: Record<string, string>) => {
    const folder = path.join(dir, name);
    mkdirSync(folder);
    for (const [file, body] of Object.entries(files)) {
      writeFileSync(path.join(folder, file), `#!/bin/sh\n${body}`);
      chmodSync(path.join(folder, file), 0o755);
    }
    return folder;
  };
  const VERSION = '2.1.0 (Claude Code)';
  const claude = (loggedIn: boolean) =>
    // Like the real CLI, the status command exits with 1 when nobody is logged in.
    `[ "$1" = --version ] && echo '${VERSION}' && echo 'second line'\n[ "$1" = auth ] && echo '{"loggedIn": ${loggedIn}}' && exit ${loggedIn ? 0 : 1}; exit 0\n`;

  it('names the first thing the user must install or do', async () => {
    await expect(findTools(tools('none', {}))).resolves.toEqual({
      problem: 'claude',
    });
    await expect(
      findTools(tools('broken', { claude: 'exit 1\n' }))
    ).resolves.toEqual({ problem: 'claude-broken' });

    const loggedOut = tools('logged-out', { claude: claude(false) });
    await expect(findTools(loggedOut, { checkLogin: true })).resolves.toEqual({
      problem: 'login',
      version: VERSION,
    });
    // Only the setup check asks for the login; the agent start reports it itself.
    await expect(findTools(loggedOut)).resolves.toMatchObject({
      problem: null,
    });
  });

  it('returns the tools when everything is ready, with no Node.js on PATH', async () => {
    const ready = tools('ready', { claude: claude(true) });
    await expect(findTools(ready, { checkLogin: true })).resolves.toEqual({
      problem: null,
      PATH: ready,
      claude: path.join(ready, 'claude'),
      version: VERSION,
    });
  });

  it('checks the given executable with the given environment instead of the one on PATH', async () => {
    const folder = tools('override', {
      // Logged in only with the configuration folder that the settings name.
      custom: `[ "$1" = auth ] && [ "$CLAUDE_CONFIG_DIR" = /custom ] && echo '{"loggedIn": true}' && exit 0\n[ "$1" = auth ] && echo '{"loggedIn": false}' && exit 1; exit 0\n`,
    });
    const executable = path.join(folder, 'custom');
    await expect(
      findTools(folder, { checkLogin: true, executable })
    ).resolves.toEqual({ problem: 'login', version: '' });
    await expect(
      findTools(folder, {
        checkLogin: true,
        executable,
        env: { CLAUDE_CONFIG_DIR: '/custom' },
      })
    ).resolves.toMatchObject({ problem: null, claude: executable });
    await expect(
      findTools(folder, { executable: path.join(folder, 'missing') })
    ).resolves.toEqual({ problem: 'claude' });
  });
});

describe('claudeAuthLabel', () => {
  it.each([
    [
      { authMethod: 'claude.ai', subscriptionType: 'team' },
      'Claude Team Subscription',
    ],
    [{ subscriptionType: 'max20' }, 'Claude Ultra Subscription'],
    [
      { subscriptionType: 'claude_pro_subscription' },
      'Claude Pro Subscription',
    ],
    [{ subscriptionType: 'student' }, 'Claude Student Subscription'],
    [{ authMethod: 'api_key', subscriptionType: 'team' }, 'Claude API Key'],
    [{ apiKeySource: 'ANTHROPIC_API_KEY' }, 'Claude API Key'],
    [{ authMethod: 'claude.ai' }, undefined],
  ])('names %j as %s', (status, label) => {
    expect(claudeAuthLabel(status)).toBe(label);
  });
});

describe('folderRule', () => {
  it.each([
    ['/Users/ana/code/app', 'darwin', 'Read(//Users/ana/code/app/**)'],
    ['/home/ana/app/', 'linux', 'Read(//home/ana/app/**)'],
    ['C:\\Users\\ana\\app', 'win32', 'Read(//c/Users/ana/app/**)'],
  ] as const)('lets the agent read %s on %s', (folder, platform, rule) => {
    expect(folderRule('Read', folder, platform)).toBe(rule);
  });

  it.each([
    ['/home/ana/[draft] v2?', 'linux', 'Read(//home/ana/\\[draft] v2\\?/**)'],
    ['/home/ana/a*b\\c', 'linux', 'Read(//home/ana/a\\*b\\\\c/**)'],
    [
      'C:\\Users\\ana\\Finance (2024) *',
      'win32',
      'Read(//c/Users/ana/Finance (2024) \\*/**)',
    ],
  ] as const)(
    'matches %s as written, not as a pattern',
    (folder, platform, rule) => {
      expect(folderRule('Read', folder, platform)).toBe(rule);
    }
  );

  it('keeps ? in a rule that refuses changes, which has no literal ?', () => {
    expect(folderRule('Edit', '/home/ana/v2? [x]', 'linux')).toBe(
      'Edit(//home/ana/v2? \\[x]/**)'
    );
  });

  it('names the same folder for a rule that refuses changes', () => {
    expect(folderRule('Edit', '/home/ana/app', 'linux')).toBe(
      'Edit(//home/ana/app/**)'
    );
  });
});
