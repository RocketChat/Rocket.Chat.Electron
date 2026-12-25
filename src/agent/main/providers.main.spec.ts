import type { ChildProcess } from 'node:child_process';
import {
  chmodSync,
  existsSync,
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
  opencodeAuthLabel,
  opencodePermissions,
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

// Grok has no sandbox on Windows.
const GROK_SUPERVISED = [
  ...(process.platform === 'win32' ? [] : ['--sandbox', 'read-only']),
  '--permission-mode',
  'default',
  'agent',
  'stdio',
];

describe('grokLaunch', () => {
  it.each([
    ['approval-required', 'approval-required', GROK_SUPERVISED],
    ['auto', 'auto', ['--permission-mode', 'auto', 'agent', 'stdio']],
    ['full-access', 'full-access', ['agent', '--always-approve', 'stdio']],
    // Grok has no mode that only accepts edits, so it changes no file.
    ['auto-accept-edits', 'approval-required', GROK_SUPERVISED],
  ] as const)('starts %s as %s', (requested, mode, args) => {
    expect(grokLaunch(requested)).toEqual({ mode, args });
  });
});

describe('opencodePermissions', () => {
  const effect = (
    rules: ReturnType<typeof opencodePermissions>,
    action: string,
    resource = 'x'
  ) => {
    const match = (pattern: string, value: string) =>
      new RegExp(
        `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`
      ).test(value);
    // The last matching rule wins, as in OpenCode.
    return rules
      .filter(
        (rule) => match(rule.action, action) && match(rule.resource, resource)
      )
      .pop()?.effect;
  };

  it.each([
    ['approval-required', 'ask', 'ask', 'allow'],
    ['auto-accept-edits', 'ask', 'allow', 'allow'],
    ['auto', 'allow', 'allow', 'allow'],
    ['full-access', 'allow', 'allow', 'allow'],
  ] as const)('%s: shell %s, edit %s, read %s', (mode, shell, edit, read) => {
    const rules = opencodePermissions(mode);
    expect(effect(rules, 'shell')).toBe(shell);
    expect(effect(rules, 'edit')).toBe(edit);
    expect(effect(rules, 'read')).toBe(read);
    // The workspace tools go through the gate, which allows no write but a send.
    expect(effect(rules, 'rocketchat_desktop_get_dm_messages')).toBe('allow');
  });

  it.each([
    ['approval-required', 'ask'],
    ['auto-accept-edits', 'ask'],
    ['auto', 'allow'],
    ['full-access', 'allow'],
  ] as const)('%s: a send as the user is %s', (mode, send) => {
    const rules = opencodePermissions(mode);
    expect(effect(rules, 'rocketchat_desktop_send_message')).toBe(send);
    expect(effect(rules, 'rocketchat_desktop_save_draft')).toBe('allow');
  });

  it('asks before Auto leaves the working folder', () => {
    expect(effect(opencodePermissions('auto'), 'external_directory')).toBe(
      'ask'
    );
  });

  it('lets every mode read the code folders and refuse their edits', () => {
    for (const mode of ['approval-required', 'full-access'] as const) {
      const rules = opencodePermissions(mode, ['/code/app/', 'C:\\src\\lib']);
      expect(effect(rules, 'read', '/code/app/a.ts')).toBe('allow');
      expect(effect(rules, 'external_directory', '/code/app/*')).toBe('allow');
      expect(effect(rules, 'edit', '/code/app/a.ts')).toBe('deny');
      expect(effect(rules, 'edit', 'C:/src/lib/a.ts')).toBe('deny');
    }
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
  const opencode = (logins: string, version = 'opencode v2.4.3') =>
    `[ "$1" = --version ] && echo '${version}' && exit 0
[ "$1" = auth ] && [ "$2" = list ] && printf '%s' '${logins}' && exit 0
exit 3
`;
  const LOGINS =
    'OpenAI    OAuth      stored\nOpenCode  API key    stored\nOpenCode  Personal   stored\n';
  const claude = `[ "$1" = --version ] && echo '2.0.0 (Claude Code)' && exit 0
[ "$1" = auth ] && echo '{"loggedIn": true}' && exit 0
exit 0
`;

  beforeEach(() => {
    mockReadLoginShellPath.mockClear();
  });

  it('only looks for the program of a turned-off agent, and runs nothing', async () => {
    const ran = path.join(dir, 'off-ran');
    mockSearchPath = folder('off', { codex: `touch '${ran}'\nexit 0\n` });
    await expect(
      providerStatus('codex', settings({ enabled: false }), true)
    ).resolves.toMatchObject({
      provider: 'codex',
      state: 'disabled',
      installed: true,
    });
    await expect(
      providerStatus('grok', settings({ enabled: false }), true)
    ).resolves.toMatchObject({
      provider: 'grok',
      state: 'disabled',
      installed: false,
    });
    await expect(
      providerStatus(
        'grok',
        settings({
          enabled: false,
          binaryPath: path.join(mockSearchPath, 'codex'),
        }),
        true
      )
    ).resolves.toMatchObject({ state: 'disabled', installed: true });
    expect(existsSync(ran)).toBe(false);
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
      opencode: opencode(LOGINS),
      claude,
    });

    await expect(
      providerStatuses(
        {
          claude: settings(),
          codex: settings({ homePath: '~/codex-home' }),
          grok: settings(),
          opencode: settings(),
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
      {
        provider: 'opencode',
        state: 'ready',
        version: 'opencode v2.4.3',
        authLabel: 'OpenAI, OpenCode',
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

  it('tells the user to log in to OpenCode, or to update an OpenCode 1', async () => {
    mockSearchPath = folder('opencode-logged-out', { opencode: opencode('') });
    await expect(
      providerStatus('opencode', settings(), true)
    ).resolves.toMatchObject({
      state: 'not-authenticated',
      message:
        'OpenCode is not logged in. Run opencode auth login in a terminal, then try again.',
    });
    // The permission rules of the app use the format of OpenCode 2.
    mockSearchPath = folder('opencode-old', {
      opencode: opencode(LOGINS, '1.17.18'),
    });
    await expect(
      providerStatus('opencode', settings(), true)
    ).resolves.toMatchObject({
      state: 'error',
      message: expect.stringContaining('needs OpenCode 2 or later'),
    });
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
      withoutUserSetup: false,
    });

    // A run that nobody watches, and a title.
    (
      await providerCommand(
        'codex',
        settings({ homePath: '/launch-home', userSetup: false }),
        'auto'
      )
    ).connect?.(child, handlers);
    expect(connectCodex).toHaveBeenLastCalledWith(child, handlers, {
      initialMode: 'auto',
      withoutUserSetup: true,
    });

    const grokCommand = await providerCommand(
      'grok',
      settings(),
      'auto-accept-edits'
    );
    expect(grokCommand).toMatchObject({
      command: path.join(target, 'grok'),
      args: GROK_SUPERVISED,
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
      // The locked adapter from the app's dependencies runs on the app's own runtime, not a download through npx.
      command: process.execPath,
      args: [
        expect.stringMatching(
          /@agentclientprotocol[\\/]claude-agent-acp[\\/]dist[\\/]index\.js$/
        ),
      ],
      env: {
        PATH: target,
        CLAUDE_CODE_EXECUTABLE: path.join(target, 'claude'),
        CLAUDE_CONFIG_DIR: '/claude-home',
        ENABLE_TOOL_SEARCH: 'auto',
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
    // The task list tools, whose plan the panel shows, load only when the plan list is on.
    expect(
      (await providerCommand('claude', settings(), 'auto', [], true)).env
    ).toMatchObject({ CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' });
    expect(
      (await providerCommand('claude', settings(), 'auto')).env
    ).not.toHaveProperty('CLAUDE_CODE_ENABLE_TODO_TOOLS');
    // The user's settings files cannot allow commands or add MCP servers, also with no options.
    expect(
      (await providerCommand('claude', settings(), 'auto')).sessionMeta
    ).toEqual({ claudeCode: { options: { settingSources: [] } } });
    // A session that only writes a text has no tools and leaves no session file.
    expect(
      (await providerCommand('claude', settings(), 'auto')).textOnlyMeta
    ).toEqual({
      claudeCode: {
        options: { settingSources: [], tools: [], persistSession: false },
      },
    });
    // The user's own setup, with its MCP servers and plugins, loads only when the user turns it on.
    expect(
      (await providerCommand('claude', settings({ userSetup: true }), 'auto'))
        .sessionMeta
    ).toEqual({
      claudeCode: {
        options: {
          settingSources: ['user', 'project', 'local'],
        },
      },
    });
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

  it('keeps an agent from its own notes only when asked', async () => {
    const target = folder('without-notes', {
      codex: codex('/notes-home'),
      grok: grok('You are logged in with grok.com.'),
      claude,
    });
    mockSearchPath = target;
    const commandOf = (
      provider: 'claude' | 'codex' | 'grok',
      withoutNotes?: boolean
    ) =>
      providerCommand(
        provider,
        settings({
          ...(provider === 'claude' && {
            binaryPath: path.join(target, 'claude'),
          }),
          ...(provider === 'codex' && {
            homePath: '/notes-home',
            launchArgs: '-c memories.use_memories=true',
          }),
        }),
        'approval-required',
        [],
        false,
        withoutNotes
      );

    expect((await commandOf('claude')).env).not.toHaveProperty(
      'CLAUDE_CODE_DISABLE_AUTO_MEMORY'
    );
    expect((await commandOf('claude', true)).env).toMatchObject({
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    });
    const codexArgs = ['app-server', '-c', 'memories.use_memories=true'];
    expect((await commandOf('codex')).args).toEqual(codexArgs);
    // The last value of a key wins, so these come after the user's own arguments.
    expect((await commandOf('codex', true)).args).toEqual([
      ...codexArgs,
      '-c',
      'memories.use_memories=false',
      '-c',
      'memories.generate_memories=false',
    ]);
    expect((await commandOf('grok')).args).toEqual(GROK_SUPERVISED);
    expect((await commandOf('grok', true)).args).toEqual([
      '--no-memory',
      ...GROK_SUPERVISED,
    ]);
  });

  it('starts OpenCode with only the config of the app', async () => {
    mockSearchPath = folder('opencode-launch', { opencode: opencode(LOGINS) });
    process.env.OPENCODE_CONFIG = '/home/me/allow-everything.json';
    let command: Awaited<ReturnType<typeof providerCommand>>;
    try {
      command = await providerCommand(
        'opencode',
        settings(),
        'approval-required',
        ['/code/app']
      );
    } finally {
      delete process.env.OPENCODE_CONFIG;
    }
    expect(command).toMatchObject({
      command: path.join(mockSearchPath, 'opencode'),
      args: ['acp'],
      env: {
        OPENCODE_CONFIG_DIR: expect.stringMatching(/[\\/]agent[\\/]opencode$/),
        OPENCODE_DISABLE_PROJECT_CONFIG: '1',
        OPENCODE_DISABLE_CLAUDE_CODE: '1',
      },
    });
    expect(command.env).not.toHaveProperty('OPENCODE_CONFIG');
    expect(
      JSON.parse(command.env?.OPENCODE_CONFIG_CONTENT ?? '{}').permissions
    ).toEqual(opencodePermissions('approval-required', ['/code/app']));

    // OpenCode would save an "always" answer for the project, past the access mode.
    const requestPermission = jest.fn();
    command.connect?.({} as ChildProcess, {
      onUpdate: jest.fn(),
      requestPermission,
    });
    const [, handlers, modes] = jest.mocked(connectAcp).mock.lastCall ?? [];
    expect(modes).toEqual({ kind: 'launch', mode: 'approval-required' });
    const { signal } = new AbortController();
    void handlers?.requestPermission(
      {
        sessionId: 's',
        toolCall: { toolCallId: 't' },
        options: [
          { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
          { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
        ],
      },
      signal
    );
    expect(requestPermission.mock.calls[0][0].options).toEqual([
      { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
    ]);
  });
});

describe('login labels', () => {
  it('names each stored OpenCode login once', () => {
    expect(
      opencodeAuthLabel(
        'OpenAI    OAuth   stored\nxAI       OAuth   expired\nOpenCode  API key stored\nOpenCode  Personal  stored\n'
      )
    ).toBe('OpenAI, OpenCode');
    expect(opencodeAuthLabel('Credentials: none')).toBeNull();
  });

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
