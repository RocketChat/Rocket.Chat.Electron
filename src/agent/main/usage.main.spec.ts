import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { stopProcess } from './manager';
import {
  claudeUsageWindows,
  codexUsageWindows,
  grokUsageWindows,
  isOlder,
  readUsage,
  updateCommand,
} from './usage';

jest.mock('node:child_process', () => ({ spawn: jest.fn() }));
jest.mock('./manager', () => ({ stopProcess: jest.fn() }));

// A stand-in for `codex app-server` that answers each request on its stdout.
const fakeCodex = () => {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const child = Object.assign(new EventEmitter(), {
    stdin,
    stdout,
    exitCode: null,
    signalCode: null,
  });
  stdin.on('data', (chunk: Buffer) => {
    for (const line of chunk.toString().trim().split('\n')) {
      const { id } = JSON.parse(line);
      if (id === 1) stdout.write('{"id":1,"result":{}}\n');
      if (id === 2) {
        stdout.write(
          '{"id":2,"result":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":5,"windowDurationMins":300}}}}\n'
        );
      }
    }
  });
  jest.mocked(spawn).mockReturnValueOnce(child as unknown as ChildProcess);
  return child;
};

describe('readUsage', () => {
  beforeEach(() => jest.mocked(stopProcess).mockClear());

  it('stops the whole agent process once it has the answer', async () => {
    const child = fakeCodex();

    await expect(readUsage('codex', 'codex', {})).resolves.toEqual([
      { kind: 'session', usedPercent: 5, resetsAt: null },
    ]);
    expect(stopProcess).toHaveBeenCalledTimes(1);
    expect(stopProcess).toHaveBeenCalledWith(child);
    expect(child.stdin.writableEnded).toBe(true);
  });
});

describe('readUsage for Claude Code', () => {
  // The probe ends at once: only the command line that starts it matters here.
  const argsOf = async (options?: { userSetup?: boolean }) => {
    const child = fakeCodex();
    const read = readUsage('claude', 'claude.exe', {}, options).catch(
      () => undefined
    );
    child.emit('exit', 1);
    await read;
    const { calls } = jest.mocked(spawn).mock;
    return calls[calls.length - 1][1];
  };

  it('loads no user setup, so no user hook or MCP server starts, unless the user turned it on', async () => {
    expect(await argsOf()).toEqual(
      expect.arrayContaining(['--setting-sources=', '--strict-mcp-config'])
    );
    expect(await argsOf({ userSetup: true })).not.toContain(
      '--setting-sources='
    );
  });
});

describe('claudeUsageWindows', () => {
  it('reads the session, the week and each model week', () => {
    expect(
      claudeUsageWindows({
        rate_limits_available: true,
        rate_limits: {
          five_hour: { utilization: 12.5, resets_at: '2026-11-30T15:00:00Z' },
          seven_day: { utilization: 40, resets_at: null },
          model_scoped: [{ display_name: 'Opus', utilization: 130 }],
        },
      })
    ).toEqual([
      {
        kind: 'session',
        usedPercent: 12.5,
        resetsAt: Date.parse('2026-11-30T15:00:00Z'),
      },
      { kind: 'weekly', usedPercent: 40, resetsAt: null },
      { kind: 'weekly', model: 'Opus', usedPercent: 100, resetsAt: null },
    ]);
  });

  it('reports no limits for a login without them', () => {
    expect(claudeUsageWindows({ rate_limits_available: false })).toBeNull();
  });
});

describe('codexUsageWindows', () => {
  it('names each window by its length and reads seconds as a time', () => {
    expect(
      codexUsageWindows({
        rateLimitsByLimitId: {
          codex: {
            limitId: 'codex',
            primary: {
              usedPercent: 7,
              windowDurationMins: 300,
              resetsAt: 1_800_000_000,
            },
            secondary: { usedPercent: 55, windowDurationMins: 10080 },
          },
        },
      })
    ).toEqual([
      { kind: 'session', usedPercent: 7, resetsAt: 1_800_000_000_000 },
      { kind: 'weekly', usedPercent: 55, resetsAt: null },
    ]);
  });

  it('ignores a limit that Codex conversations do not spend', () => {
    expect(
      codexUsageWindows({
        rateLimits: { limitId: 'other', primary: { usedPercent: 1 } },
      })
    ).toBeNull();
  });
});

describe('grokUsageWindows', () => {
  it('reads the credits of the current period', () => {
    expect(
      grokUsageWindows({
        config: {
          creditUsagePercent: 25,
          currentPeriod: {
            type: 'USAGE_PERIOD_TYPE_MONTHLY',
            end: '2026-12-01T00:00:00Z',
          },
        },
      })
    ).toEqual([
      {
        kind: 'monthly',
        usedPercent: 25,
        resetsAt: Date.parse('2026-12-01T00:00:00Z'),
      },
    ]);
  });

  it('reports nothing for a period it does not know', () => {
    expect(grokUsageWindows({ config: {} })).toBeNull();
  });
});

describe('isOlder', () => {
  it.each([
    ['2.1.300 (Claude Code)', '2.1.332', true],
    ['codex-cli 0.172.0', '0.172.0', false],
    ['1.0.92', '1.0.9', false],
    ['1.0.92', '1.1.0', true],
    [null, '1.0.0', false],
  ])('%s against %s gives %s', (installed, latest, expected) => {
    expect(isOlder(installed, latest)).toBe(expected);
  });
});

describe('updateCommand', () => {
  it.each([
    [
      'codex',
      '/usr/local/lib/node_modules/@openai/codex/bin/codex.js',
      'npm install -g @openai/codex@latest',
    ],
    [
      'codex',
      '/Users/me/.volta/bin/codex',
      'npm install -g @openai/codex@latest',
    ],
    [
      'grok',
      'C:\\Users\\me\\AppData\\Roaming\\npm\\grok.cmd',
      'npm install -g @xai-official/grok@latest',
    ],
    [
      'claude',
      '/opt/homebrew/Caskroom/claude-code/2.1/claude',
      'brew upgrade --cask claude-code',
    ],
    ['grok', '/Users/me/.grok/bin/grok', 'grok update'],
    // OpenCode finds out itself how it was installed.
    [
      'opencode',
      '/Users/me/.bun/install/global/node_modules/@opencode/cli/bin/opencode.exe',
      'opencode upgrade',
    ],
  ] as const)(
    '%s at %s updates with %s',
    async (provider, executable, expected) => {
      await expect(updateCommand(provider, executable)).resolves.toBe(expected);
    }
  );
});
