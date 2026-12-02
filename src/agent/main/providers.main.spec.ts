import type { ChildProcess } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

import type { AgentProviderDetails, AgentProviderSettings } from '../common';
import { connectCodex } from './codex';
import type { ConnectionHandlers } from './connection';
import { connectAcp } from './connection';
import {
  claudeExtraArgs,
  codexAuthLabel,
  grokAuthLabel,
  grokLaunch,
  providerCommand,
  providerStatus,
  providerStatuses,
  tokenizeArgs,
} from './providers';
import type * as Providers from './providers';
import { openAgentStore } from './store';

let mockSearchPath = '';
const mockReadLoginShellPath = jest.fn(() => Promise.resolve(mockSearchPath));
jest.mock('./claudeCode', () => ({
  ...jest.requireActual('./claudeCode'),
  readLoginShellPath: () => mockReadLoginShellPath(),
}));

jest.mock('./connection', () => ({ connectAcp: jest.fn() }));
jest.mock('./codex', () => ({ connectCodex: jest.fn() }));

const dir = mkdtempSync(path.join(tmpdir(), 'agent-providers-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const settings = (
  overrides: Partial<AgentProviderSettings> = {}
): AgentProviderSettings => ({
  enabled: true,
  binaryPath: '',
  homePath: '',
  launchArgs: '',
  ...overrides,
});

describe('tokenizeArgs', () => {
  it.each([
    ['', []],
    ['   ', []],
    ['--chrome', ['--chrome']],
    ['  --model   opus  ', ['--model', 'opus']],
    [
      `--name "two words" --x 'single "quoted"'`,
      ['--name', 'two words', '--x', 'single "quoted"'],
    ],
    ['--empty "" end', ['--empty', '', 'end']],
    ['a"b c"d', ['ab cd']],
    ['$HOME ~/x *.ts', ['$HOME', '~/x', '*.ts']],
    ['C:\\Program\\ Files', ['C:\\Program\\', 'Files']],
    ['"unclosed quote', ['unclosed quote']],
  ])('splits %j', (text, expected) => {
    expect(tokenizeArgs(text)).toEqual(expected);
  });
});

describe('claudeExtraArgs', () => {
  it('maps each flag to its value, or to null for a flag without one', () => {
    expect(claudeExtraArgs('')).toEqual({});
    expect(claudeExtraArgs('--chrome')).toEqual({ chrome: null });
    expect(
      claudeExtraArgs(
        '--chrome --model opus --add-dir "/a b" --debug=api -v --verbose'
      )
    ).toEqual({
      'chrome': null,
      'model': 'opus',
      'add-dir': '/a b',
      'debug': 'api',
      'v': null,
      'verbose': null,
    });
  });
});

describe('grokLaunch', () => {
  it.each([
    [
      'approval-required',
      'approval-required',
      ['--permission-mode', 'default', 'agent', 'stdio'],
    ],
    ['auto', 'auto', ['--permission-mode', 'auto', 'agent', 'stdio']],
    ['full-access', 'full-access', ['agent', '--always-approve', 'stdio']],
    // Grok has no mode that only accepts edits, so it asks before it acts.
    [
      'auto-accept-edits',
      'approval-required',
      ['--permission-mode', 'default', 'agent', 'stdio'],
    ],
  ] as const)('starts %s as %s', (requested, mode, args) => {
    expect(grokLaunch(requested)).toEqual({ mode, args });
  });
});

const unix = process.platform === 'win32' ? describe.skip : describe;

// The stand-in executables are shell scripts, which Windows cannot run.
unix('providerStatus', () => {
  const folder = (name: string, files: Record<string, string> = {}) => {
    const target = path.join(dir, name);
    mkdirSync(target, { recursive: true });
    for (const [file, body] of Object.entries(files)) {
      writeFileSync(path.join(target, file), `#!/bin/sh\n${body}`);
      chmodSync(path.join(target, file), 0o755);
    }
    return target;
  };
  const codex = (loggedInHome: string) =>
    `[ "$1" = --version ] && echo 'codex-cli 9.1.0' && echo second && exit 0
[ "$1" = login ] && [ "$CODEX_HOME" = "${loggedInHome}" ] && echo 'Logged in' && exit 0
[ "$1" = login ] && echo 'Not logged in' && exit 1
exit 0
`;
  const grok = (models: string, exitCode = 0) =>
    `[ "$1" = --version ] && echo 'grok 1.0.0 (abc) [stable]' && exit 0
[ "$1" = models ] && [ "$GROK_DISABLE_AUTOUPDATER" = 1 ] && echo '${models}' && exit ${exitCode}
exit 3
`;
  const claude = `[ "$1" = --version ] && echo '2.0.0 (Claude Code)' && exit 0
[ "$1" = auth ] && echo '{"loggedIn": true}' && exit 0
exit 0
`;

  beforeEach(() => {
    mockReadLoginShellPath.mockClear();
  });

  it('runs nothing for a turned-off agent', async () => {
    await expect(
      providerStatus('codex', settings({ enabled: false }), true)
    ).resolves.toMatchObject({ provider: 'codex', state: 'disabled' });
    await expect(
      providerStatus('grok', settings({ enabled: false }), true)
    ).resolves.toMatchObject({ provider: 'grok', state: 'disabled' });
    expect(mockReadLoginShellPath).not.toHaveBeenCalled();
  });

  it('reports an agent that is not on PATH or not at its path', async () => {
    mockSearchPath = folder('empty');
    for (const provider of ['claude', 'codex', 'grok'] as const) {
      // eslint-disable-next-line no-await-in-loop -- one provider at a time keeps failures readable
      await expect(
        providerStatus(provider, settings(), true)
      ).resolves.toMatchObject({ provider, state: 'not-installed' });
    }
    await expect(
      providerStatus(
        'codex',
        settings({ binaryPath: path.join(dir, 'missing', 'codex') }),
        true
      )
    ).resolves.toMatchObject({
      state: 'not-installed',
      message: expect.stringContaining(path.join(dir, 'missing', 'codex')),
    });
  });

  it('finds the agents on the login shell PATH and reads their login', async () => {
    const home = path.join(homedir(), 'codex-home');
    mockSearchPath = folder('ready', {
      codex: codex(home),
      grok: grok('You are logged in with grok.com.'),
      claude,
      node: '',
    });

    await expect(
      providerStatuses(
        {
          claude: settings(),
          codex: settings({ homePath: '~/codex-home' }),
          grok: settings(),
        },
        true
      )
    ).resolves.toEqual([
      {
        provider: 'claude',
        state: 'ready',
        version: '2.0.0 (Claude Code)',
        authLabel: null,
        message: null,
      },
      {
        provider: 'codex',
        state: 'ready',
        version: 'codex-cli 9.1.0',
        authLabel: null,
        message: null,
      },
      {
        provider: 'grok',
        state: 'ready',
        version: 'grok 1.0.0 (abc) [stable]',
        authLabel: 'Grok account',
        message: null,
      },
    ]);
  });

  it('tells the user to log in', async () => {
    mockSearchPath = folder('logged-out', {
      codex: codex('/somewhere/else'),
      grok: grok('Not authenticated. Run grok login.', 1),
    });
    await expect(providerStatus('codex', settings(), true)).resolves.toEqual({
      provider: 'codex',
      state: 'not-authenticated',
      version: 'codex-cli 9.1.0',
      authLabel: null,
      message:
        'Codex is not logged in. Run codex login in a terminal, then try again.',
    });
    await expect(providerStatus('grok', settings(), true)).resolves.toEqual({
      provider: 'grok',
      state: 'not-authenticated',
      version: 'grok 1.0.0 (abc) [stable]',
      authLabel: null,
      message:
        'Grok is not logged in. Run grok login in a terminal, then try again.',
    });
    await expect(providerCommand('grok', settings(), 'auto')).rejects.toThrow(
      'Grok is not logged in.'
    );
  });

  it('counts a login it cannot read as ready', async () => {
    mockSearchPath = folder('unknown', { grok: grok('Default model: grok-9') });
    await expect(
      providerStatus('grok', settings(), true)
    ).resolves.toMatchObject({ state: 'ready' });
  });

  it('reports an agent that does not start', async () => {
    const broken = folder('broken', {
      codex: `echo 'boom: library missing' >&2\nexit 2\n`,
    });
    mockSearchPath = folder('empty');
    await expect(
      providerStatus(
        'codex',
        settings({ binaryPath: path.join(broken, 'codex') }),
        true
      )
    ).resolves.toMatchObject({
      state: 'error',
      version: null,
      message: expect.stringContaining('boom: library missing'),
    });
  });

  it('reuses the last answer until a refresh', async () => {
    const target = folder('cache', { codex: codex('/cache-home') });
    mockSearchPath = target;
    const cached = settings({ homePath: '/cache-home' });
    await expect(providerStatus('codex', cached, true)).resolves.toMatchObject({
      state: 'ready',
    });
    folder('cache', { codex: codex('/other-home') });
    await expect(providerStatus('codex', cached)).resolves.toMatchObject({
      state: 'ready',
    });
    await expect(providerStatus('codex', cached, true)).resolves.toMatchObject({
      state: 'not-authenticated',
    });
  });

  it('builds the launch command of each agent', async () => {
    const target = folder('launch', {
      codex: codex('/launch-home'),
      grok: grok('You are logged in with grok.com.'),
      claude,
      node: '',
    });
    mockSearchPath = target;

    const codexCommand = await providerCommand(
      'codex',
      settings({ homePath: '/launch-home', launchArgs: '-c "model=\'o5\'"' }),
      'auto'
    );
    expect(codexCommand).toMatchObject({
      command: path.join(target, 'codex'),
      args: ['app-server', '-c', "model='o5'"],
      env: { PATH: target, CODEX_HOME: '/launch-home' },
    });
    const child = {} as ChildProcess;
    const handlers = {} as ConnectionHandlers;
    codexCommand.connect?.(child, handlers);
    expect(connectCodex).toHaveBeenCalledWith(child, handlers, {
      initialMode: 'auto',
    });

    const grokCommand = await providerCommand(
      'grok',
      settings(),
      'auto-accept-edits'
    );
    expect(grokCommand).toMatchObject({
      command: path.join(target, 'grok'),
      args: ['--permission-mode', 'default', 'agent', 'stdio'],
      env: { PATH: target },
    });
    grokCommand.connect?.(child, handlers);
    expect(connectAcp).toHaveBeenLastCalledWith(
      child,
      handlers,
      { kind: 'launch', mode: 'approval-required' },
      {
        initialize: { clientType: 'extension' },
        cancel: { cancelTrigger: 'ctrl_c' },
      }
    );

    const claudeCommand = await providerCommand(
      'claude',
      settings({
        binaryPath: path.join(target, 'claude'),
        homePath: '/claude-home',
        launchArgs: '--chrome',
      }),
      'auto'
    );
    expect(claudeCommand).toMatchObject({
      // The locked adapter from the app's dependencies runs on Node.js, not a download through npx.
      command: path.join(target, 'node'),
      args: [
        expect.stringMatching(
          /@agentclientprotocol[\\/]claude-agent-acp[\\/]dist[\\/]index\.js$/
        ),
      ],
      env: {
        PATH: target,
        CLAUDE_CODE_EXECUTABLE: path.join(target, 'claude'),
        CLAUDE_CONFIG_DIR: '/claude-home',
        ENABLE_TOOL_SEARCH: 'false',
      },
      sessionMeta: { claudeCode: { options: { extraArgs: { chrome: null } } } },
    });
    claudeCommand.connect?.(child, handlers);
    expect(connectAcp).toHaveBeenLastCalledWith(child, handlers, {
      kind: 'session',
      ids: {
        'approval-required': 'default',
        'auto-accept-edits': 'acceptEdits',
        'auto': 'auto',
        'full-access': 'bypassPermissions',
      },
    });
    // The user's settings files cannot allow commands or add MCP servers, also with no options.
    expect(
      (await providerCommand('claude', settings(), 'auto')).sessionMeta
    ).toEqual({ claudeCode: { options: { settingSources: [] } } });
    // The code folders are readable without a question and refuse changes; the launch arguments stay.
    await expect(
      providerCommand(
        'claude',
        settings({
          binaryPath: path.join(target, 'claude'),
          launchArgs: '--chrome',
        }),
        'auto',
        ['/code/app']
      )
    ).resolves.toMatchObject({
      sessionMeta: {
        claudeCode: {
          options: {
            extraArgs: { chrome: null },
            settingSources: [],
            allowedTools: ['Read(//code/app/**)'],
            disallowedTools: ['Edit(//code/app/**)'],
          },
        },
      },
    });

    await expect(
      providerCommand('codex', settings({ enabled: false }), 'auto')
    ).rejects.toThrow('Codex is turned off.');
  });
});

describe('login labels', () => {
  it('names the Codex login from its status output', () => {
    expect(codexAuthLabel({ stdout: 'Logged in using ChatGPT\n' })).toBe(
      'ChatGPT Subscription'
    );
    expect(
      codexAuthLabel({ stderr: 'Logged in using an API key - sk-proj-***' })
    ).toBe('OpenAI API Key');
    expect(codexAuthLabel({ stdout: 'Logged in' })).toBeNull();
  });

  it('prefers the xAI API key that Grok reads from its environment', () => {
    const loggedIn = 'You are logged in with grok.com.';
    expect(grokAuthLabel({ XAI_API_KEY: 'xai-1' }, loggedIn)).toBe(
      'xAI API key'
    );
    expect(grokAuthLabel({ XAI_API_KEY: ' ' }, loggedIn)).toBe('Grok account');
    expect(grokAuthLabel({}, 'Default model: grok-4.7')).toBeNull();
  });
});

describe('saved provider details', () => {
  const file = path.join(dir, 'conversations.db');
  const turnedOff = settings({ enabled: false, launchArgs: '--key s3cret' });
  // A new start of the app: a new module and a new connection to the same database.
  const restart = () => {
    let fresh: typeof Providers | undefined;
    jest.isolateModules(() => {
      fresh = jest.requireActual<typeof Providers>('./providers');
    });
    const store = openAgentStore(file);
    fresh!.keepProviderDetailsIn(() => store);
    return { ...fresh!, store };
  };

  it('shows the last usage after a restart, without the launch arguments', async () => {
    const first = restart();
    await first.providerDetails('grok', turnedOff);
    const saved = first.store.getSetting<{
      key: string;
      details: AgentProviderDetails;
    }>('providerDetails:grok');
    expect(JSON.stringify(saved)).not.toContain('s3cret');

    const now = Date.now();
    first.store.setSetting('providerDetails:grok', {
      ...saved,
      details: {
        ...saved!.details,
        usage: [
          { kind: 'session', usedPercent: 60, resetsAt: now - 60_000 },
          { kind: 'weekly', usedPercent: 30, resetsAt: now + 60 * 60_000 },
        ],
      },
    });
    first.store.close();

    const second = restart();
    expect(second.lastProviderDetails('grok', turnedOff)).toEqual({
      provider: 'grok',
      update: null,
      usage: [
        // Past its reset, the session starts again.
        { kind: 'session', usedPercent: 0, resetsAt: null },
        { kind: 'weekly', usedPercent: 30, resetsAt: now + 60 * 60_000 },
      ],
    });
    // Other settings may name another agent or login.
    expect(
      second.lastProviderDetails('grok', { ...turnedOff, launchArgs: '' })
    ).toBeNull();
    second.store.close();
  });
});
