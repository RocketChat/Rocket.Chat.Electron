import { spawn } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import type { AgentProvider, AgentUsageWindow } from '../common';
import { stopProcess } from './manager';
import { launchOf } from './windowsLaunch';

const USAGE_TIMEOUT_MS = 20_000;
const REGISTRY_TIMEOUT_MS = 4_000;

/** The npm package of each agent; its `latest` tag is the version that a self-update installs. */
const NPM_PACKAGES: Record<AgentProvider, string> = {
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex',
  grok: '@xai-official/grok',
  opencode: '@opencode/cli',
};

const toPercent = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(0, value))
    : null;

const toTime = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Codex sends seconds since the epoch.
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
};

/**
 * Sends one request on a line-based JSON protocol and settles with the first reply that `pick`
 * accepts; the process stops when it settles or times out.
 */
const askProcess = (
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  start: (send: (message: unknown) => void) => void,
  pick: (
    message: Record<string, any>,
    send: (message: unknown) => void
  ) => unknown | undefined
) =>
  new Promise<unknown>((resolve, reject) => {
    const { file, args: fileArgs, ...options } = launchOf(command, args);
    const child = spawn(file, fileArgs, {
      ...options,
      env,
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const send = (message: unknown) =>
      child.stdin.write(`${JSON.stringify(message)}\n`);
    let finished = false;
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      lines.close();
      child.stdin.end();
      // On Windows the child is a shell, and the agent under it must stop too.
      stopProcess(child);
      settle();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error('The agent did not answer.'))),
      USAGE_TIMEOUT_MS
    );
    const lines = readline.createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      let message: Record<string, any>;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      try {
        const result = pick(message, send);
        if (result !== undefined) finish(() => resolve(result));
      } catch (error) {
        finish(() => reject(error));
      }
    });
    child.on('error', (error) => finish(() => reject(error)));
    child.on('exit', () =>
      finish(() => reject(new Error('The agent stopped.')))
    );
    child.stdin.on('error', () => undefined);
    start(send);
  });

type ClaudeWindow = { utilization?: unknown; resets_at?: unknown } | null;

/** The windows of Claude Code's usage answer: the 5-hour session, the week, and each model's week. */
export const claudeUsageWindows = (usage: {
  rate_limits_available?: unknown;
  rate_limits?: {
    five_hour?: ClaudeWindow;
    seven_day?: ClaudeWindow;
    model_scoped?: {
      display_name?: unknown;
      utilization?: unknown;
      resets_at?: unknown;
    }[];
  } | null;
}): AgentUsageWindow[] | null => {
  if (!usage.rate_limits_available || !usage.rate_limits) return null;
  const limits = usage.rate_limits;
  const windows: AgentUsageWindow[] = [];
  const add = (
    kind: AgentUsageWindow['kind'],
    window: ClaudeWindow | undefined,
    model?: string
  ) => {
    const usedPercent = toPercent(window?.utilization);
    if (usedPercent === null) return;
    windows.push({
      kind,
      ...(model && { model }),
      usedPercent,
      resetsAt: toTime(window?.resets_at),
    });
  };
  add('session', limits.five_hour);
  add('weekly', limits.seven_day);
  for (const scoped of limits.model_scoped ?? []) {
    if (typeof scoped.display_name === 'string') {
      add('weekly', scoped, scoped.display_name);
    }
  }
  return windows;
};

/** Asks Claude Code for its limits over its control protocol, as the Agent SDK does. */
const claudeUsage = async (
  executable: string,
  env: NodeJS.ProcessEnv,
  userSetup: boolean
) =>
  claudeUsageWindows(
    (await askProcess(
      executable,
      [
        '-p',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--verbose',
        // Like the agent, it loads the user's hooks and MCP servers only when the user turns that on.
        ...(userSetup ? [] : ['--setting-sources=', '--strict-mcp-config']),
      ],
      env,
      (send) =>
        send({
          type: 'control_request',
          request_id: 'initialize',
          request: { subtype: 'initialize' },
        }),
      (message, send) => {
        const response =
          message.type === 'control_response' && message.response;
        if (!response) return undefined;
        if (response.request_id === 'initialize') {
          send({
            type: 'control_request',
            request_id: 'usage',
            request: { subtype: 'get_usage', skip_behaviors: true },
          });
          return undefined;
        }
        if (response.request_id !== 'usage') return undefined;
        if (response.subtype !== 'success') {
          throw new Error(String(response.error ?? 'No usage.'));
        }
        return response.response ?? {};
      }
    )) as Parameters<typeof claudeUsageWindows>[0]
  );

const windowKind = (minutes: number | null): AgentUsageWindow['kind'] => {
  if (minutes === null || minutes <= 24 * 60) return 'session';
  return minutes <= 7 * 24 * 60 ? 'weekly' : 'monthly';
};

type CodexWindow = {
  usedPercent?: unknown;
  windowDurationMins?: unknown;
  resetsAt?: unknown;
} | null;

/** The windows of Codex's `account/rateLimits/read` answer, named by their length. */
export const codexUsageWindows = (result: {
  rateLimits?: {
    limitId?: unknown;
    primary?: CodexWindow;
    secondary?: CodexWindow;
  } | null;
  rateLimitsByLimitId?: Record<
    string,
    { limitId?: unknown; primary?: CodexWindow; secondary?: CodexWindow }
  > | null;
}): AgentUsageWindow[] | null => {
  const snapshot = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
  // Another limit is not the one that Codex conversations spend.
  if (!snapshot || (snapshot.limitId && snapshot.limitId !== 'codex')) {
    return null;
  }
  const windows: AgentUsageWindow[] = [];
  for (const window of [snapshot.primary, snapshot.secondary]) {
    const usedPercent = toPercent(window?.usedPercent);
    if (!window || usedPercent === null) continue;
    const minutes =
      typeof window.windowDurationMins === 'number'
        ? window.windowDurationMins
        : null;
    windows.push({
      kind: windowKind(minutes),
      usedPercent,
      resetsAt: toTime(window.resetsAt),
    });
  }
  return windows;
};

const codexUsage = async (executable: string, env: NodeJS.ProcessEnv) =>
  codexUsageWindows(
    (await askProcess(
      executable,
      ['app-server'],
      env,
      (send) =>
        send({
          id: 1,
          method: 'initialize',
          params: {
            clientInfo: { name: 'Rocket.Chat Desktop', version: '1' },
            capabilities: null,
          },
        }),
      (message, send) => {
        if (message.id === 1) {
          send({ method: 'initialized' });
          send({ id: 2, method: 'account/rateLimits/read', params: null });
          return undefined;
        }
        if (message.id !== 2) return undefined;
        if (message.error) throw new Error(String(message.error.message));
        return message.result ?? {};
      }
    )) as Parameters<typeof codexUsageWindows>[0]
  );

const periodKind = (type: string): AgentUsageWindow['kind'] | null => {
  if (type.includes('WEEKLY')) return 'weekly';
  return type.includes('MONTHLY') ? 'monthly' : null;
};

/** The window of Grok's billing answer: its credits used in the current week or month. */
export const grokUsageWindows = (answer: {
  config?: {
    creditUsagePercent?: unknown;
    currentPeriod?: { type?: unknown; end?: unknown } | null;
  } | null;
}): AgentUsageWindow[] | null => {
  const period = answer.config?.currentPeriod;
  const kind = periodKind(String(period?.type ?? ''));
  if (!kind) return null;
  return [
    {
      kind,
      usedPercent: toPercent(answer.config?.creditUsagePercent) ?? 0,
      resetsAt: toTime(period?.end),
    },
  ];
};

const GROK_AUTH_KEYS = [
  'https://auth.x.ai::b1a00492-073a-47ea-816f-4c329264a828',
  'https://accounts.x.ai/sign-in',
];

/** Reads the credits of the Grok account that `grok login` saved; an API-key login has none. */
const grokUsage = async (env: NodeJS.ProcessEnv) => {
  let token = env.GROK_AUTH?.trim();
  if (!token) {
    const home = env.GROK_HOME?.trim() || path.join(homedir(), '.grok');
    const saved = JSON.parse(
      await readFile(path.join(home, 'auth.json'), 'utf8')
    ) as Record<string, { key?: unknown; auth_mode?: unknown }>;
    const login = GROK_AUTH_KEYS.map((key) => saved[key]).find(Boolean);
    if (!login || login.auth_mode === 'api_key') return null;
    token = typeof login.key === 'string' ? login.key.trim() : '';
  }
  if (!token) return null;
  // The token goes only to Grok's own service, which issued it.
  const response = await fetch(
    'https://cli-chat-proxy.grok.com/v1/billing?format=credits',
    {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    }
  );
  if (!response.ok) throw new Error(`Grok answered ${response.status}.`);
  return grokUsageWindows(await response.json());
};

/** How much of the agent's plan the user has spent; null when this login reports no limits. */
export const readUsage = (
  provider: AgentProvider,
  executable: string,
  env: NodeJS.ProcessEnv,
  { userSetup = false }: { userSetup?: boolean } = {}
): Promise<AgentUsageWindow[] | null> => {
  if (provider === 'claude') return claudeUsage(executable, env, userSetup);
  if (provider === 'codex') return codexUsage(executable, env);
  if (provider === 'grok') return grokUsage(env);
  // OpenCode reports no plan limits.
  return Promise.resolve(null);
};

const latestVersions = new Map<
  AgentProvider,
  { expiresAt: number; version: Promise<string | null> }
>();

/** The newest published version, remembered for an hour, or a minute when the lookup failed. */
export const latestVersion = (provider: AgentProvider) => {
  const cached = latestVersions.get(provider);
  if (cached && cached.expiresAt > Date.now()) return cached.version;
  const version = fetch(
    `https://registry.npmjs.org/${NPM_PACKAGES[provider]}/latest`,
    {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
    }
  )
    .then((response) => (response.ok ? response.json() : null))
    .then((body: { version?: unknown } | null) =>
      typeof body?.version === 'string' ? body.version : null
    )
    .catch(() => null);
  latestVersions.set(provider, {
    expiresAt: Date.now() + 60 * 60_000,
    version,
  });
  void version.then((found) => {
    if (found === null) {
      latestVersions.set(provider, { expiresAt: Date.now() + 60_000, version });
    }
  });
  return version;
};

const versionParts = (text: string | null) =>
  text
    ?.match(/(\d+)\.(\d+)\.(\d+)/)
    ?.slice(1)
    .map(Number) ?? null;

/** Whether `latest` is newer than the version that the agent printed. */
export const isOlder = (installed: string | null, latest: string | null) => {
  const have = versionParts(installed);
  const want = versionParts(latest);
  if (!have || !want) return false;
  for (let i = 0; i < 3; i++) {
    if (have[i] !== want[i]) return have[i] < want[i];
  }
  return false;
};

/** The command that updates the agent the way the user installed it. */
export const updateCommand = async (
  provider: AgentProvider,
  executable: string
) => {
  // OpenCode updates itself the way it was installed.
  if (provider === 'opencode') return 'opencode upgrade';
  const target = await realpath(executable).catch(() => executable);
  const where = `${executable}\n${target}`.replace(/\\/g, '/');
  if (/\/node_modules\/|\/\.volta\/|\/npm\/[^/]+(\.cmd)?$/i.test(where)) {
    return `npm install -g ${NPM_PACKAGES[provider]}@latest`;
  }
  if (provider === 'claude' && /\/Caskroom\//.test(where)) {
    return 'brew upgrade --cask claude-code';
  }
  return `${provider} update`;
};
