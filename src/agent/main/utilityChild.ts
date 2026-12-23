import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { finished } from 'node:stream/promises';

import { utilityProcess } from 'electron';

/** How long `close` waits for output that another process still holds open. */
const OUTPUT_WAIT_MS = 1000;

/**
 * Runs an ES module that talks over stdin and stdout on the app's own Node.js, so the user
 * needs no Node.js. `hostPath` is adapter-host.mjs. The result has the parts of a
 * ChildProcess that the agent code uses: stdin, stdout, stderr, pid, exit codes, kill and
 * the error, exit and close events.
 */
export const forkWithStdin = (
  hostPath: string,
  entry: string,
  {
    cwd,
    env,
    serviceName,
  }: { cwd?: string; env?: NodeJS.ProcessEnv; serviceName: string }
): ChildProcess => {
  // fork refuses an option that is present but undefined.
  const child = utilityProcess.fork(hostPath, [entry], {
    ...(cwd && { cwd }),
    ...(env && { env }),
    stdio: 'pipe',
    serviceName,
  });
  const events = new EventEmitter();
  // Messages sent before the process starts would be lost.
  let queued: (Uint8Array | null)[] | null = [];
  const post = (data: Uint8Array | null) =>
    queued ? queued.push(data) : child.postMessage(data);
  child.once('spawn', () => {
    const pending = queued ?? [];
    queued = null;
    pending.forEach((data) => child.postMessage(data));
  });
  const stdin = new Writable({
    write(chunk: Buffer, _encoding, done) {
      // A copy, so the message does not carry the rest of Node's shared buffer pool.
      post(new Uint8Array(chunk));
      done();
    },
    final(done) {
      post(null);
      done();
    },
  });
  const proxy = Object.assign(events, {
    stdin,
    stdout: child.stdout,
    stderr: child.stderr,
    exitCode: null as number | null,
    signalCode: null,
    kill: () => child.kill(),
  });
  Object.defineProperty(proxy, 'pid', { get: () => child.pid });
  // The last output can arrive after the exit, and it often says why the process ended.
  const outputEnd = Promise.allSettled(
    [child.stdout, child.stderr].map((stream) => stream && finished(stream))
  );
  child.once('exit', (code) => {
    proxy.exitCode = code;
    events.emit('exit', code, null);
    void Promise.race([
      outputEnd,
      new Promise((resolve) => setTimeout(resolve, OUTPUT_WAIT_MS)),
    ]).then(() => events.emit('close', code, null));
  });
  child.on('error', (type, location) =>
    events.emit('error', new Error(`${type} at ${location}`))
  );
  return proxy as unknown as ChildProcess;
};
