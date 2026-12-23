import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';

import { forkWithStdin } from './utilityChild';

const HOST = path.join(__dirname, '..', 'adapter-host.mjs');
const dir = mkdtempSync(path.join(tmpdir(), 'agent-utility-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Echoes each line in upper case, with its arguments and an environment value, and exits when stdin ends.
const echo = path.join(dir, 'echo.mjs');
writeFileSync(
  echo,
  `import readline from 'node:readline';
const lines = readline.createInterface({ input: process.stdin });
lines.on('line', (line) =>
  process.stdout.write(JSON.stringify({ line: line.toUpperCase(), args: process.argv.slice(2), env: process.env.ECHO_ENV, cwd: process.cwd() }) + '\\n'));
lines.on('close', () => process.exit(7));
`
);

// Locks process.stdin to an ended stream, as Electron does on Windows, then runs the host.
// On Windows Electron has locked it already, and a second lock would throw.
const LOCKED_HOST = path.join(dir, 'locked-host.mjs');
writeFileSync(
  LOCKED_HOST,
  `import { Readable } from 'node:stream';
const stdin = new Readable({ read() {} });
stdin.push(null);
if (Object.getOwnPropertyDescriptor(process, 'stdin')?.configurable !== false)
  Object.defineProperty(process, 'stdin', { configurable: false, enumerable: true, get: () => stdin });
await import(${JSON.stringify(pathToFileURL(HOST).href)});
`
);

describe.each([
  ['a replaceable stdin', HOST],
  ['a locked stdin, as on Windows', LOCKED_HOST],
])('forkWithStdin, with %s', (_name, host) => {
  it('runs an ES module that reads stdin and writes stdout, on the app runtime', async () => {
    const child = forkWithStdin(host, echo, {
      cwd: dir,
      env: { ...process.env, ECHO_ENV: 'set' },
      serviceName: 'echo',
    });
    const replies = readline.createInterface({ input: child.stdout! });
    const next = () =>
      new Promise<Record<string, unknown>>((resolve) =>
        replies.once('line', (line) => resolve(JSON.parse(line)))
      );

    // Written before the process starts, so the queue must keep it.
    child.stdin!.write('first line\n');
    await expect(next()).resolves.toEqual({
      line: 'FIRST LINE',
      args: [],
      env: 'set',
      cwd: expect.stringContaining('agent-utility-'),
    });
    expect(child.pid).toEqual(expect.any(Number));

    const big = 'x'.repeat(200_000);
    child.stdin!.write(`${big}\n`);
    await expect(next()).resolves.toMatchObject({ line: big.toUpperCase() });

    const closed = new Promise((resolve) => child.once('close', resolve));
    child.stdin!.end();
    await expect(closed).resolves.toBe(7);
    expect(child.exitCode).toBe(7);
  });

  it('gives the whole error text before close, when the process ends at once', async () => {
    const failing = path.join(dir, 'failing.mjs');
    writeFileSync(
      failing,
      `process.stderr.write('x'.repeat(20_000) + 'The agent cannot start.'); process.exit(3);`
    );
    const run = () =>
      new Promise<string>((resolve) => {
        const child = forkWithStdin(host, failing, { serviceName: 'failing' });
        let text = '';
        child.stderr!.on('data', (chunk: Buffer) => {
          text += chunk.toString();
        });
        child.once('close', () => resolve(text));
      });
    // The order of the two events changes from run to run.
    const texts = await Promise.all(Array.from({ length: 12 }, run));
    expect(
      texts.filter((text) => !text.endsWith('The agent cannot start.'))
    ).toHaveLength(0);
  }, 30_000);

  it('stops on kill', async () => {
    const child = forkWithStdin(host, echo, { serviceName: 'echo' });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await expect(exited).resolves.toEqual(expect.any(Number));
  });
});
