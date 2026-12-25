import type { ChildProcess } from 'node:child_process';
import { execFile, spawn } from 'node:child_process';
import { access, constants, writeFile } from 'node:fs/promises';
import { homedir, tmpdir, userInfo } from 'node:os';
import path from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';

import { app } from 'electron';

import type { AgentSetupProblem } from '../common';
import type { AgentCommand } from './manager';
import { forkWithStdin } from './utilityChild';
import { windowsProgram } from './windowsLaunch';

const unpacked = (file: string) =>
  file.replace(
    `${path.sep}app.asar${path.sep}`,
    `${path.sep}app.asar.unpacked${path.sep}`
  );

// The adapter is an app dependency locked in yarn.lock. It and its host ship out of app.asar,
// so that the processes they start read real files.
const adapterEntry = () =>
  unpacked(
    path.join(
      path.dirname(
        require.resolve('@agentclientprotocol/claude-agent-acp/package.json')
      ),
      'dist',
      'index.js'
    )
  );

const adapterHost = () =>
  unpacked(path.join(app.getAppPath(), 'app', 'agent-adapter-host.mjs'));

const run = promisify(execFile);
// The official installer puts Claude Code here, also when the shell PATH does not have the folder yet.
const INSTALL_DIR = path.join(homedir(), '.local', 'bin');
const START = '__ROCKETCHAT_DESKTOP_PATH_START__';
const END = '__ROCKETCHAT_DESKTOP_PATH_END__';
// printenv prints the value as it is, in every shell.
const CAPTURE = `printf '%s\\n' '${START}'; printenv PATH || true; printf '%s\\n' '${END}'`;
// A DEBUG trap that echoes each command would print the markers too.
const DEBUG_TRAP_SHELLS = new Set(['bash', 'zsh', 'sh', 'ksh']);

export const loginShellCandidates = (
  shell = process.env.SHELL,
  accountShell = userInfo().shell ?? undefined
) => {
  const fallback = (
    { darwin: '/bin/zsh', linux: '/bin/bash' } as Partial<
      Record<NodeJS.Platform, string>
    >
  )[process.platform];
  return [
    ...new Set([shell?.trim(), accountShell?.trim(), fallback].filter(Boolean)),
  ] as string[];
};

// Stops the child and its descendants. A descendant can keep the output pipe open, so a caller settles without waiting for close.
const stopTree = (child: ChildProcess) => {
  child.stdout?.destroy();
  child.stderr?.destroy();
  if (child.pid === undefined) return;
  if (process.platform === 'win32') {
    // Windows has no process groups; taskkill /T follows the parent links instead.
    execFile(
      windowsProgram('taskkill.exe'),
      ['/pid', String(child.pid), '/T', '/F'],
      { windowsHide: true },
      () => undefined
    );
    return;
  }
  try {
    // The child runs detached, so its process id is also the id of its group.
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
};

export const readShellPath = (shell: string) =>
  new Promise<string | undefined>((resolve) => {
    const command = DEBUG_TRAP_SHELLS.has(path.basename(shell))
      ? `(trap - DEBUG) 2>/dev/null && trap - DEBUG; ${CAPTURE}`
      : CAPTURE;
    // Interactive, so the shell reads the files where users add to PATH. Detached,
    // so job control on the terminal that started the app cannot stop it.
    const child = spawn(shell, ['-ilc', command], {
      detached: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let output = '';
    const timer = setTimeout(() => {
      stopTree(child);
      done();
    }, 5000);
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    const done = () => {
      clearTimeout(timer);
      const start = output.indexOf(START);
      const end = output.indexOf(END, start);
      const value =
        start >= 0 && end >= 0
          ? output.slice(start + START.length, end).trim()
          : '';
      resolve(value || undefined);
    };
    child.once('error', done);
    child.once('close', done);
  });

const readLaunchctlPath = async () => {
  try {
    const { stdout } = await run('/bin/launchctl', ['getenv', 'PATH'], {
      timeout: 2000,
    });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
};

export const mergePaths = (...values: (string | undefined)[]) =>
  [...new Set(values.flatMap((value) => value?.split(path.delimiter) ?? []))]
    .filter(Boolean)
    .join(path.delimiter);

let loginShellPath: Promise<string> | undefined;

// An app opened from the Dock or a file manager gets a minimal PATH. The user's
// login shell knows where Claude Code is installed.
export const readLoginShellPath = (): Promise<string> => {
  const inherited = mergePaths(process.env.PATH, INSTALL_DIR);
  if (process.platform === 'win32') return Promise.resolve(inherited);
  loginShellPath ??= (async () => {
    for (const shell of loginShellCandidates()) {
      // eslint-disable-next-line no-await-in-loop -- the next shell is only a fallback
      const found = await readShellPath(shell);
      if (found) return mergePaths(found, inherited);
    }
    // Read the shell again next time: its files can be slow while the computer starts.
    loginShellPath = undefined;
    const launchctl =
      process.platform === 'darwin' ? await readLaunchctlPath() : undefined;
    return mergePaths(launchctl, inherited);
  })();
  return loginShellPath;
};

export const findExecutable = async (name: string, searchPath: string) => {
  for (const dir of searchPath.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, name);
    try {
      // eslint-disable-next-line no-await-in-loop -- the first match on PATH wins
      await access(candidate, constants.X_OK);
      return candidate;
    } catch {
      // Not in this folder.
    }
  }
  return null;
};

export const PROBLEM_MESSAGES: Record<AgentSetupProblem, string> = {
  'claude':
    'Claude Code is not installed on this computer. Install Claude Code, run claude in a terminal and log in, then try again.',
  'claude-broken':
    'Claude Code is installed but does not start. Run claude in a terminal to see the problem, then try again.',
  'login':
    'Claude Code is not logged in on this computer. Run claude in a terminal and log in, then try again.',
};

type ReadyTools = {
  problem: null;
  PATH: string;
  claude: string;
  version: string;
  authLabel?: string;
};

type Tools = ReadyTools | { problem: AgentSetupProblem; version?: string };

type ClaudeAuthStatus = {
  loggedIn?: unknown;
  authMethod?: unknown;
  apiKeySource?: unknown;
  subscriptionType?: unknown;
};

const CLAUDE_PLANS: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  team: 'Team',
  enterprise: 'Enterprise',
  max: 'Max',
  max5: 'Max',
  max5x: 'Max',
  maxplan: 'Max',
  max20: 'Ultra',
  max20x: 'Ultra',
};

/** The login of `claude auth status`, named as Claude names its plans. */
export const claudeAuthLabel = ({
  authMethod,
  apiKeySource,
  subscriptionType,
}: ClaudeAuthStatus) => {
  const method = String(authMethod ?? '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (
    ['apikey', 'anthropicapikey', 'anthropicauthtoken'].includes(method) ||
    (typeof apiKeySource === 'string' && apiKeySource.trim() !== '')
  ) {
    return 'Claude API Key';
  }
  if (typeof subscriptionType !== 'string' || !subscriptionType.trim()) {
    return undefined;
  }
  const plan = subscriptionType
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replace(/^claude/, '')
    .replace(/subscription$/, '');
  const name =
    CLAUDE_PLANS[plan] ??
    subscriptionType.replace(/\b\w/g, (letter) => letter.toUpperCase());
  return `Claude ${name} Subscription`;
};

/**
 * Finds what the agent needs on this PATH; `checkLogin` also asks Claude Code whether the user logged in.
 * `executable` replaces the Claude Code found on PATH, and `env` adds to the environment of each check.
 */
export const findTools = async (
  searchPath: string,
  {
    checkLogin = false,
    executable,
    env: extraEnv,
  }: { checkLogin?: boolean; executable?: string; env?: NodeJS.ProcessEnv } = {}
): Promise<Tools> => {
  const isWindows = process.platform === 'win32';
  const env = { ...process.env, ...extraEnv, PATH: searchPath };
  const claude = executable
    ? await access(executable, constants.X_OK).then(
        () => executable,
        () => null
      )
    : await findExecutable(isWindows ? 'claude.exe' : 'claude', searchPath);
  if (!claude) return { problem: 'claude' };
  let version: string;
  try {
    const { stdout } = await run(claude, ['--version'], {
      timeout: 10000,
      env,
    });
    version = stdout.trim().split('\n')[0].trim();
  } catch {
    return { problem: 'claude-broken' };
  }
  if (checkLogin) {
    // The status command prints its JSON also when it exits with 1 for a missing login.
    const status = await run(claude, ['auth', 'status'], {
      timeout: 10000,
      env,
    }).catch((error: { stdout?: string }) => ({ stdout: error.stdout ?? '' }));
    let auth: ClaudeAuthStatus | undefined;
    try {
      auth = JSON.parse(status.stdout) as ClaudeAuthStatus;
    } catch {
      // An older Claude Code has no status command; the agent reports a missing login when it starts.
    }
    if (auth?.loggedIn === false) return { problem: 'login', version };
    const authLabel = auth && claudeAuthLabel(auth);
    return {
      problem: null,
      PATH: searchPath,
      claude,
      version,
      ...(authLabel && { authLabel }),
    };
  }
  return { problem: null, PATH: searchPath, claude, version };
};

/** The first thing the user must install or do before the agent can start, or null. */
export const checkClaudeCode = async () =>
  (await findTools(await readLoginShellPath(), { checkLogin: true })).problem;

/** Runs the ACP adapter on these tools in a utility process of the app, with `env` added to the agent's environment. */
export const adapterCommand = (
  tools: ReadyTools,
  extraEnv?: NodeJS.ProcessEnv
): AgentCommand => {
  const env = {
    ...process.env,
    ...extraEnv,
    PATH: tools.PATH,
    // The user's Claude Code runs instead of the copy in the adapter's optional dependency, which the app does not ship.
    CLAUDE_CODE_EXECUTABLE: tools.claude,
    // Behind tool search the model sees only the tool names and guesses the arguments, so
    // the schemas load up front while all MCP tools fit in 10% of the context. The user's
    // claude.ai connectors can be larger than the whole context, and then go behind it. The
    // tools of the workspace server never do.
    ENABLE_TOOL_SEARCH: 'auto',
  };
  return {
    command: process.execPath,
    args: [adapterEntry()],
    env,
    spawn: (cwd) =>
      forkWithStdin(adapterHost(), adapterEntry(), {
        cwd,
        env,
        serviceName: 'Claude Code agent',
      }),
  };
};

const INSTALL_COMMAND =
  process.platform === 'win32'
    ? 'irm https://claude.ai/install.ps1 | iex'
    : 'curl -fsSL https://claude.ai/install.sh | bash';

/** Runs the official Claude Code installer and returns the end of its output. */
export const installClaudeCode = () =>
  new Promise<{ ok: boolean; output: string }>((resolve) => {
    const [file, args] =
      process.platform === 'win32'
        ? [
            windowsProgram('WindowsPowerShell\\v1.0\\powershell.exe'),
            ['-NoProfile', '-Command', INSTALL_COMMAND],
          ]
        : [loginShellCandidates()[0] ?? '/bin/sh', ['-lc', INSTALL_COMMAND]];
    const child = spawn(file, args, {
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let output = '';
    const collect = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-4000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      stopTree(child);
      done(false);
    }, 5 * 60_000);
    const done = (ok: boolean) => {
      clearTimeout(timer);
      // The installer can change the shell files that set PATH.
      loginShellPath = undefined;
      resolve({
        ok,
        output: stripVTControlCharacters(output).trim(),
      });
    };
    child.once('error', (error) => {
      collect(Buffer.from(error.message));
      done(false);
    });
    child.once('close', (code) => done(code === 0));
  });

// The path goes in a variable that cmd.exe fills in after it reads the line (/v:on), so no
// character of the path can act as a command.
const CLAUDE_LOGIN_ARGS = [
  '/d',
  '/s',
  '/c',
  '"start "" %SystemRoot%\\System32\\cmd.exe /d /v:on /s /k ""!ROCKETCHAT_CLAUDE!" auth login""',
];

// The login asks questions and opens the browser, so it runs in a real terminal window.
export const openClaudeLogin = async () => {
  const tools = await findTools(await readLoginShellPath());
  if (tools.problem) throw new Error(PROBLEM_MESSAGES[tools.problem]);
  if (process.platform === 'darwin') {
    // Terminal runs a .command file without the Automation permission that scripting it needs.
    const script = path.join(
      tmpdir(),
      'rocketchat-desktop-claude-login.command'
    );
    await writeFile(
      script,
      `#!/bin/sh\nexec '${tools.claude.replaceAll("'", "'\\''")}' auth login\n`,
      { mode: 0o700 }
    );
    await run('/usr/bin/open', ['-a', 'Terminal', script]);
    return;
  }
  if (process.platform === 'win32') {
    spawn(windowsProgram('cmd.exe'), CLAUDE_LOGIN_ARGS, {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, ROCKETCHAT_CLAUDE: tools.claude },
      windowsVerbatimArguments: true,
    }).unref();
    return;
  }
  throw new Error('Run claude auth login in a terminal, then try again.');
};

/**
 * The Claude Code permission rule for a tool on everything in a folder. `//` starts an absolute
 * path, and a Windows path matches in its POSIX form, such as /c/Users. An Edit rule also
 * covers Write and the shell commands that Claude Code recognizes, not a script that writes
 * files itself. The rules are gitignore patterns, so `*`, `[` and `\` in a folder name are
 * escaped to match as written. Claude Code has no literal `?`: `\?` matches nothing, so a
 * Read rule uses it and the agent asks first, and an Edit rule keeps `?`, which also refuses
 * changes to folders whose name differs only there.
 */
export const folderRule = (
  tool: 'Read' | 'Edit',
  folder: string,
  platform = process.platform
) => {
  const posix =
    platform === 'win32'
      ? folder
          .replace(
            /^([A-Za-z]):/,
            (_, drive: string) => `/${drive.toLowerCase()}`
          )
          .replaceAll('\\', '/')
      : folder;
  const literal = posix
    .replace(/\/+$/, '')
    .replace(tool === 'Read' ? /[\\*?[]/g : /[\\*[]/g, '\\$&');
  return `${tool}(/${literal}/**)`;
};
