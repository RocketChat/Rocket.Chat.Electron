import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, constants, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { app } from 'electron';

import type {
  AgentProvider,
  AgentProviderDetails,
  AgentProviderSettings,
  AgentProviderStatus,
  AgentRuntimeMode,
} from '../common';
import { AGENT_PROGRAM_NAMES, AGENT_PROVIDERS } from '../common';
import {
  adapterCommand,
  findExecutable,
  findTools,
  PROBLEM_MESSAGES,
  readLoginShellPath,
  folderRule,
} from './claudeCode';
import { expandHome } from './codeFolders';
import { connectCodex } from './codex';
import { connectAcp } from './connection';
import type { AgentCommand } from './manager';
import { MCP_SERVER_NAME } from './manager';
import type { AgentStore } from './store';
import { isOlder, latestVersion, readUsage, updateCommand } from './usage';
import { launchOf } from './windowsLaunch';

const run = promisify(execFile);
const PROBE_TIMEOUT_MS = 10_000;

/** Splits launch arguments as a terminal would, with quotes that group, and no expansion. */
export const tokenizeArgs = (text: string): string[] => {
  const args: string[] = [];
  let current: string | null = null;
  let quote: string | null = null;
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = null;
      else current = (current ?? '') + char;
    } else if (char === '"' || char === "'") {
      quote = char;
      current ??= '';
    } else if (/\s/.test(char)) {
      if (current !== null) args.push(current);
      current = null;
    } else {
      current = (current ?? '') + char;
    }
  }
  if (current !== null) args.push(current);
  return args;
};

/** The launch arguments as flag names, each with its value or null for a flag without one. */
export const claudeExtraArgs = (launchArgs: string) => {
  const tokens = tokenizeArgs(launchArgs);
  const extraArgs: Record<string, string | null> = {};
  for (let i = 0; i < tokens.length; i++) {
    // shortcut: a word that is not a flag or its value has no place in the map, so it is dropped; report it when users need positional arguments.
    if (tokens[i].startsWith('-')) {
      const name = tokens[i].replace(/^-+/, '');
      const equals = name.indexOf('=');
      const next = tokens[i + 1];
      if (equals >= 0)
        extraArgs[name.slice(0, equals)] = name.slice(equals + 1);
      else if (next !== undefined && !next.startsWith('-')) {
        extraArgs[name] = next;
        i++;
      } else extraArgs[name] = null;
    }
  }
  return extraArgs;
};

// Grok prompts for what Auto refuses only for an extension client, and a cancel stops its queued background work.
const GROK_META = {
  initialize: { clientType: 'extension' },
  cancel: { cancelTrigger: 'ctrl_c' },
};

/** The login that `codex login status` reports; the plan needs a running app server, so it is left out. */
export const codexAuthLabel = ({
  stdout = '',
  stderr = '',
}: {
  stdout?: string;
  stderr?: string;
}) => {
  const output = `${stdout}\n${stderr}`;
  if (/api key/i.test(output)) return 'OpenAI API Key';
  if (/chatgpt/i.test(output)) return 'ChatGPT Subscription';
  return null;
};

/** The OpenCode logins that `opencode auth list` shows as stored, by provider name. */
export const opencodeAuthLabel = (output: string) =>
  [
    ...new Set(
      output
        .split('\n')
        .filter((line) => /\sstored\s*$/i.test(line))
        .map((line) => line.trim().split(/\s{2,}/)[0])
    ),
  ].join(', ') || null;

type OpencodeRule = {
  action: string;
  resource: string;
  effect: 'allow' | 'ask' | 'deny';
};

const opencodeRule = (
  action: string,
  effect: OpencodeRule['effect'],
  resource = '*'
): OpencodeRule => ({ action, resource, effect });

const OPENCODE_READS = ['read', 'glob', 'grep', 'question'].map((action) =>
  opencodeRule(action, 'allow')
);

const OPENCODE_MODES: Record<AgentRuntimeMode, OpencodeRule[]> = {
  'approval-required': [opencodeRule('*', 'ask'), ...OPENCODE_READS],
  'auto-accept-edits': [
    opencodeRule('*', 'ask'),
    ...OPENCODE_READS,
    opencodeRule('edit', 'allow'),
  ],
  'auto': [
    opencodeRule('*', 'allow'),
    opencodeRule('external_directory', 'ask'),
  ],
  'full-access': [opencodeRule('*', 'allow')],
};

/**
 * The access mode as OpenCode permission rules, where the last matching rule wins.
 * The code folders are readable without a question and refuse edits in every mode.
 */
export const opencodePermissions = (
  mode: AgentRuntimeMode,
  readFolders: string[] = []
): OpencodeRule[] => [
  ...OPENCODE_MODES[mode],
  // The workspace tools go through the gate, which allows no write but a send; a send asks
  // in the modes that ask before an action.
  opencodeRule(`${MCP_SERVER_NAME}_*`, 'allow'),
  opencodeRule(
    `${MCP_SERVER_NAME}_send_message`,
    OPENCODE_MODES[mode].find(({ action }) => action === '*')?.effect ?? 'ask'
  ),
  ...readFolders.flatMap((folder) => {
    const inside = `${folder.replace(/\\/g, '/').replace(/\/$/, '')}/*`;
    return [
      opencodeRule('external_directory', 'allow', inside),
      opencodeRule('read', 'allow', inside),
      opencodeRule('edit', 'deny', inside),
    ];
  }),
];

// OpenCode reads these from the environment: a config, a project config or a config
// folder of the user's could allow every tool or load plugins and MCP servers.
const OPENCODE_USER_CONFIG = [
  'OPENCODE_CONFIG',
  'OPENCODE_CONFIG_CONTENT',
  'OPENCODE_CLI_CONFIG_CONTENT',
  'OPENCODE_CONFIG_DIR',
  'OPENCODE_PERMISSION',
];

/** The environment of an OpenCode session: only the app's config, with the access mode's rules. */
export const opencodeEnv = (
  env: NodeJS.ProcessEnv,
  configDir: string,
  mode: AgentRuntimeMode,
  readFolders: string[] = []
): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(env).filter(([name]) => !OPENCODE_USER_CONFIG.includes(name))
  ),
  // An empty folder of the app's own replaces the user's config, plugins and MCP servers.
  OPENCODE_CONFIG_DIR: configDir,
  OPENCODE_DISABLE_PROJECT_CONFIG: '1',
  OPENCODE_DISABLE_CLAUDE_CODE: '1',
  OPENCODE_DISABLE_AUTOUPDATE: '1',
  OPENCODE_CONFIG_CONTENT: JSON.stringify({
    permissions: opencodePermissions(mode, readFolders),
  }),
});

/** The OpenCode config folder of the app, which holds no config of the user's. */
const opencodeConfigDir = () =>
  path.join(app.getPath('userData'), 'agent', 'opencode');

/** Grok takes an API key from its environment before its own account login. */
export const grokAuthLabel = (env: NodeJS.ProcessEnv, modelsOutput: string) => {
  if (env.XAI_API_KEY?.trim()) return 'xAI API key';
  return /you are logged in/i.test(modelsOutput) ? 'Grok account' : null;
};

// Grok 1.0.106 asks for nothing over this protocol, so in Supervised the system itself keeps it
// from writing files. On Windows Grok has no sandbox, and the app warns about it there.
const GROK_ARGS = {
  'approval-required': [
    ...(process.platform === 'win32' ? [] : ['--sandbox', 'read-only']),
    '--permission-mode',
    'default',
    'agent',
    'stdio',
  ],
  'auto': ['--permission-mode', 'auto', 'agent', 'stdio'],
  'full-access': ['agent', '--always-approve', 'stdio'],
};

/** The mode Grok runs in for the requested mode, and the arguments that start it so. */
export const grokLaunch = (requested: AgentRuntimeMode) => {
  const mode =
    requested in GROK_ARGS
      ? (requested as keyof typeof GROK_ARGS)
      : 'approval-required';
  return { mode, args: GROK_ARGS[mode] };
};

const CODEX_WITHOUT_NOTES = [
  '-c',
  'memories.use_memories=false',
  '-c',
  'memories.generate_memories=false',
];

const loginCommand = (provider: AgentProvider) =>
  provider === 'opencode' ? 'opencode auth login' : `${provider} login`;

const firstLine = (text = '') => text.trim().split('\n')[0].trim();

const exec = (executable: string, args: string[], env: NodeJS.ProcessEnv) => {
  const { file, args: fileArgs, ...options } = launchOf(executable, args);
  return run(file, fileArgs, {
    ...options,
    timeout: PROBE_TIMEOUT_MS,
    env,
    windowsHide: true,
  });
};

type ExecFailure = {
  code?: unknown;
  killed?: boolean;
  stdout?: string;
  stderr?: string;
  message?: string;
};

const findBinary = async (name: string, searchPath: string) => {
  if (process.platform !== 'win32') return findExecutable(name, searchPath);
  for (const file of [`${name}.exe`, `${name}.cmd`]) {
    // eslint-disable-next-line no-await-in-loop -- the first match wins
    const found = await findExecutable(file, searchPath);
    if (found) return found;
  }
  return null;
};

type Probe = {
  status: AgentProviderStatus;
  /**
   * Present only when the agent can start; `readFolders` are folders that the agent can read without asking,
   * `planTools` gives the agent its task list tools, whose plan the panel shows, and `withoutNotes`
   * keeps it from the notes that it takes by itself in one session and reads in the next ones.
   */
  command?: (
    mode: AgentRuntimeMode,
    readFolders?: string[],
    planTools?: boolean,
    withoutNotes?: boolean
  ) => AgentCommand;
  /** The agent's own program and the environment it runs in, when it can start. */
  tool?: { executable: string; env: NodeJS.ProcessEnv };
};

const probe = async (
  provider: AgentProvider,
  settings: AgentProviderSettings
): Promise<Probe> => {
  const name = AGENT_PROGRAM_NAMES[provider];
  const result = (
    state: AgentProviderStatus['state'],
    message: string | null,
    version: string | null = null,
    authLabel: string | null = null
  ): Probe => ({ status: { provider, state, version, authLabel, message } });

  const binaryPath = expandHome(settings.binaryPath);
  if (!settings.enabled) {
    // Only a look for the program, so the picker can offer an installed agent; nothing runs.
    const installed = binaryPath
      ? await access(binaryPath, constants.X_OK).then(
          () => true,
          () => false
        )
      : !!(await findBinary(provider, await readLoginShellPath()));
    return {
      status: {
        ...result(
          'disabled',
          `${name} is turned off. Turn it on in the agent settings, then try again.`
        ).status,
        installed,
      },
    };
  }
  const PATH = await readLoginShellPath();
  const homePath = expandHome(settings.homePath);

  if (provider === 'claude') {
    const env = homePath ? { CLAUDE_CONFIG_DIR: homePath } : undefined;
    const tools = await findTools(PATH, {
      checkLogin: true,
      executable: binaryPath || undefined,
      env,
    });
    if (tools.problem) {
      const state = (
        {
          'claude': 'not-installed',
          'claude-broken': 'error',
          'login': 'not-authenticated',
        } as const
      )[tools.problem];
      return result(state, PROBLEM_MESSAGES[tools.problem], tools.version);
    }
    const extraArgs = claudeExtraArgs(settings.launchArgs);
    return {
      ...result('ready', null, tools.version, tools.authLabel ?? null),
      tool: {
        executable: tools.claude,
        env: { ...process.env, ...env, PATH: tools.PATH },
      },
      command: (
        _mode,
        readFolders = [],
        planTools = false,
        withoutNotes = false
      ) => {
        const options = {
          ...(Object.keys(extraArgs).length > 0 && { extraArgs }),
          // The user's setup can allow any command or MCP tool, which skips the questions of the
          // access mode, so the session loads it only when the user turns that on.
          settingSources: settings.userSetup
            ? ['user', 'project', 'local']
            : [],
          // Reads need no question. In every mode, Claude's file tools and the shell commands that
          // Claude Code recognizes (such as sed, tee and redirects) cannot change these folders;
          // a script that opens files itself still can.
          ...(readFolders.length > 0 && {
            allowedTools: readFolders.map((folder) =>
              folderRule('Read', folder)
            ),
            disallowedTools: readFolders.map((folder) =>
              folderRule('Edit', folder)
            ),
          }),
        };
        return {
          // Claude Code turns its task list off for newer models unless this asks for it.
          ...adapterCommand(tools, {
            ...env,
            ...(planTools && { CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' }),
            ...(withoutNotes && { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' }),
          }),
          sessionMeta: { claudeCode: { options } },
          textOnlyMeta: {
            claudeCode: {
              options: { ...options, tools: [], persistSession: false },
            },
          },
          connect: (child, handlers) =>
            connectAcp(child, handlers, {
              kind: 'session',
              ids: {
                'approval-required': 'default',
                'auto-accept-edits': 'acceptEdits',
                'auto': 'auto',
                'full-access': 'bypassPermissions',
              },
            }),
        };
      },
    };
  }

  const executable = binaryPath
    ? await access(binaryPath, constants.X_OK).then(
        () => binaryPath,
        () => null
      )
    : await findBinary(provider, PATH);
  if (!executable) {
    return result(
      'not-installed',
      binaryPath
        ? `${name} was not found at ${binaryPath}. Correct the path in the agent settings, then try again.`
        : `${name} is not installed on this computer. Install ${name}, run ${loginCommand(provider)} in a terminal, then try again.`
    );
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH,
    // The agent does not expand a leading ~ itself.
    ...(provider === 'codex' && homePath && { CODEX_HOME: homePath }),
  };

  let version: string;
  try {
    version = firstLine((await exec(executable, ['--version'], env)).stdout);
  } catch (error) {
    const { killed, stderr, message } = error as ExecFailure;
    const reason = killed
      ? `it did not answer in ${PROBE_TIMEOUT_MS / 1000} seconds`
      : firstLine(stderr) || firstLine(message);
    return result(
      'error',
      `${name} does not start: ${reason}. Run ${provider} --version in a terminal to see the problem, then try again.`
    );
  }

  const notLoggedIn = result(
    'not-authenticated',
    `${name} is not logged in. Run ${loginCommand(provider)} in a terminal, then try again.`,
    version
  );
  // The permission rules of the app use the format of OpenCode 2.
  if (
    provider === 'opencode' &&
    !/\bv?([2-9]|\d{2,})\.\d+\.\d+/.test(version)
  ) {
    return result(
      'error',
      `${name} ${version} is too old: the app needs OpenCode 2 or later. Run opencode upgrade --major in a terminal, then try again.`,
      version
    );
  }
  let authLabel: string | null = null;
  if (provider === 'opencode') {
    const { stdout = '', stderr = '' } = await exec(
      executable,
      ['auth', 'list'],
      { ...env, OPENCODE_DISABLE_AUTOUPDATE: '1' }
    ).catch((error: ExecFailure) => error);
    const output = `${stdout}\n${stderr}`;
    // An empty list has no login; output in another shape leaves the login unknown.
    if (!output.trim()) return notLoggedIn;
    authLabel = opencodeAuthLabel(output);
    await mkdir(opencodeConfigDir(), { recursive: true });
  } else if (provider === 'codex') {
    try {
      authLabel = codexAuthLabel(
        await exec(executable, ['login', 'status'], env)
      );
    } catch (error) {
      if (typeof (error as ExecFailure).code === 'number') return notLoggedIn;
      return result(
        'error',
        `${name} did not report its login. Run codex login status in a terminal to see the problem, then try again.`,
        version
      );
    }
  } else {
    const { stdout = '', stderr = '' } = await exec(executable, ['models'], {
      ...env,
      GROK_DISABLE_AUTOUPDATER: '1',
    }).catch((error: ExecFailure) => error);
    const output = `${stdout}\n${stderr}`;
    // Output in another shape leaves the login unknown, and the agent reports a missing login when it starts.
    if (
      !/you are logged in/i.test(output) &&
      /not authenticated|not logged in/i.test(output)
    ) {
      return notLoggedIn;
    }
    authLabel = grokAuthLabel(env, output);
  }

  const launchArgs = tokenizeArgs(settings.launchArgs);
  // The full path, also on Windows: a bare name would run a same-named file in the working folder first.
  const command = executable;
  return {
    ...result('ready', null, version, authLabel),
    tool: { executable, env },
    command: (
      requested,
      readFolders = [],
      _planTools = false,
      withoutNotes = false
    ) => {
      if (provider === 'codex') {
        return {
          command,
          args: [
            'app-server',
            ...launchArgs,
            ...(withoutNotes ? CODEX_WITHOUT_NOTES : []),
          ],
          env,
          connect: (child, handlers) =>
            connectCodex(child, handlers, {
              initialMode: requested,
              withoutUserSetup: settings.userSetup === false,
            }),
        };
      }
      if (provider === 'opencode') {
        return {
          command,
          args: ['acp'],
          env: opencodeEnv(env, opencodeConfigDir(), requested, readFolders),
          connect: (child, handlers) =>
            connectAcp(
              child,
              {
                ...handlers,
                // OpenCode saves an "always" answer as a rule of the project, which a later
                // session in a stricter mode would follow without a question.
                requestPermission: (params, signal) =>
                  handlers.requestPermission(
                    {
                      ...params,
                      options: params.options.filter(
                        ({ kind }) => kind !== 'allow_always'
                      ),
                    },
                    signal
                  ),
              },
              { kind: 'launch', mode: requested }
            ),
        };
      }
      const { mode, args } = grokLaunch(requested);
      return {
        command,
        args: withoutNotes ? ['--no-memory', ...args] : args,
        env,
        connect: (child, handlers) =>
          connectAcp(child, handlers, { kind: 'launch', mode }, GROK_META),
      };
    },
  };
};

const probes = new Map<AgentProvider, { key: string; probe: Promise<Probe> }>();

const cachedProbe = (
  provider: AgentProvider,
  settings: AgentProviderSettings,
  refresh: boolean
) => {
  const key = JSON.stringify(settings);
  const cached = probes.get(provider);
  if (!refresh && cached?.key === key) return cached.probe;
  const fresh = probe(provider, settings).catch(
    (error): Probe => ({
      status: {
        provider,
        state: 'error',
        version: null,
        authLabel: null,
        message: error instanceof Error ? error.message : String(error),
      },
    })
  );
  probes.set(provider, { key, probe: fresh });
  return fresh;
};

/** Whether the agent can start with these settings; `refresh` checks again instead of reusing the last answer. */
export const providerStatus = async (
  provider: AgentProvider,
  settings: AgentProviderSettings,
  refresh = false
) => (await cachedProbe(provider, settings, refresh)).status;

export const providerStatuses = (
  settings: Record<AgentProvider, AgentProviderSettings>,
  refresh = false
) =>
  Promise.all(
    AGENT_PROVIDERS.map((provider) =>
      providerStatus(provider, settings[provider], refresh)
    )
  );

/** Starts the agent that the user installed, with their own setup; rejects with what the user must do when it cannot start. */
export const providerCommand = async (
  provider: AgentProvider,
  settings: AgentProviderSettings,
  runtimeMode: AgentRuntimeMode,
  readFolders: string[] = [],
  planTools = false,
  withoutNotes = false
): Promise<AgentCommand> => {
  const { status, command } = await cachedProbe(provider, settings, true);
  if (!command) throw new Error(status.message ?? 'The agent cannot start.');
  return command(runtimeMode, readFolders, planTools, withoutNotes);
};

type DetailsStore = Pick<AgentStore, 'getSetting' | 'setSetting'>;
type SavedDetails = { key: string; details: AgentProviderDetails };

let getDetailsStore: (() => DetailsStore) | null = null;

/** Keeps the last answers in the agent's database, so that the usage shows at once after a new start of the app. */
export const keepProviderDetailsIn = (getStore: () => DetailsStore) => {
  getDetailsStore = getStore;
};

const detailsKey = (provider: AgentProvider) => `providerDetails:${provider}`;

// A hash, so that the database never holds the launch arguments, which can carry a secret.
const settingsKey = (settings: AgentProviderSettings) =>
  createHash('sha256').update(JSON.stringify(settings)).digest('hex');

/** A limit past its reset time starts again, so nothing of it is spent before a new answer says so. */
const withoutPastResets = (
  details: AgentProviderDetails,
  now: number
): AgentProviderDetails => ({
  ...details,
  usage:
    details.usage?.map((window) =>
      window.resetsAt !== null && window.resetsAt <= now
        ? { ...window, usedPercent: 0, resetsAt: null }
        : window
    ) ?? null,
});

/** The last answer of `providerDetails` for these settings, shown while a new answer comes; null when there is none. */
export const lastProviderDetails = (
  provider: AgentProvider,
  settings: AgentProviderSettings
) => {
  const last = getDetailsStore?.().getSetting<SavedDetails>(
    detailsKey(provider)
  );
  return last?.key === settingsKey(settings)
    ? withoutPastResets(last.details, Date.now())
    : null;
};

/** The update and the plan usage of an agent that can start; both stay null when it cannot. */
export const providerDetails = async (
  provider: AgentProvider,
  settings: AgentProviderSettings
): Promise<AgentProviderDetails> => {
  const details = await readDetails(provider, settings);
  getDetailsStore?.().setSetting(detailsKey(provider), {
    key: settingsKey(settings),
    details,
  } satisfies SavedDetails);
  return details;
};

const readDetails = async (
  provider: AgentProvider,
  settings: AgentProviderSettings
): Promise<AgentProviderDetails> => {
  const { status, tool } = await cachedProbe(provider, settings, false);
  if (!tool) return { provider, update: null, usage: null };
  const [update, usage] = await Promise.all([
    latestVersion(provider).then(async (version) =>
      version && isOlder(status.version, version)
        ? { version, command: await updateCommand(provider, tool.executable) }
        : null
    ),
    readUsage(provider, tool.executable, tool.env, {
      userSetup: settings.userSetup,
    }).catch(() => null),
  ]);
  return { provider, update, usage };
};
