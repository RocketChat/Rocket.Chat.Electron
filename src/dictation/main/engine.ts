import path from 'path';

import type { UtilityProcess } from 'electron';
import { app, utilityProcess } from 'electron';

import { createScopedLogger } from '../../logging/scopes';
import type { WorkerReply, WorkerRequest } from '../protocol';

const logger = createScopedLogger('dictation');

/** Dictation ships only where transcribe-cpp has a prebuilt engine we package. */
export const isDictationSupported = (
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): boolean =>
  (platform === 'darwin' && arch === 'arm64') ||
  (platform === 'win32' && arch === 'x64');

type Pending = {
  resolve: (reply: Extract<WorkerReply, { text: string }>) => void;
  reject: (error: Error) => void;
};

let worker: UtilityProcess | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

const startWorker = (): UtilityProcess => {
  const child = utilityProcess.fork(
    path.join(app.getAppPath(), 'app', 'dictation-worker.js'),
    [],
    { serviceName: 'Rocket.Chat Dictation', stdio: 'inherit' }
  );
  child.on('message', (reply: WorkerReply) => {
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    if ('error' in reply) entry.reject(new Error(reply.error));
    else entry.resolve(reply);
  });
  child.on('exit', (code) => {
    logger.warn('dictation engine exited', { code });
    worker = undefined;
    for (const entry of pending.values()) {
      entry.reject(new Error(`dictation engine exited with code ${code}`));
    }
    pending.clear();
  });
  return child;
};

export const transcribe = (
  request: Omit<WorkerRequest, 'id'>
): Promise<Extract<WorkerReply, { text: string }>> => {
  if (!isDictationSupported()) {
    return Promise.reject(
      new Error(
        `dictation is not available on ${process.platform}-${process.arch}`
      )
    );
  }
  worker ??= startWorker();
  const id = nextId++;
  const target = worker;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    target.postMessage({ ...request, id } satisfies WorkerRequest);
  });
};

export const stopDictationEngine = (): void => {
  worker?.kill();
  worker = undefined;
};
