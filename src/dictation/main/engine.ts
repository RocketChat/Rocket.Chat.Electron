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

type Worker = {
  child: UtilityProcess;
  pending: Map<number, Pending>;
  exited: Promise<void>;
  // Every model file this process was asked to load; it can still hold any of them open.
  modelPaths: Set<string>;
};

/** Frees the model's memory after this long without a transcription. */
const IDLE_MS = 5 * 60_000;

let worker: Worker | undefined;
let nextId = 1;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

const startWorker = (): Worker => {
  const child = utilityProcess.fork(
    path.join(app.getAppPath(), 'app', 'dictation-worker.js'),
    [],
    { serviceName: 'Rocket.Chat Dictation', stdio: 'inherit' }
  );
  const pending = new Map<number, Pending>();
  const exited = new Promise<void>((resolve) => {
    child.on('exit', (code) => {
      logger.warn('dictation engine exited', { code });
      if (worker?.child === child) worker = undefined;
      for (const entry of pending.values()) {
        entry.reject(new Error(`dictation engine exited with code ${code}`));
      }
      pending.clear();
      resolve();
    });
  });
  child.on('message', (reply: WorkerReply) => {
    const entry = pending.get(reply.id);
    if (!entry) return;
    pending.delete(reply.id);
    if ('error' in reply) entry.reject(new Error(reply.error));
    else entry.resolve(reply);
  });
  return { child, pending, exited, modelPaths: new Set() };
};

/** Stops the engine and resolves once its process is gone, so its model file is no longer open. Given a model file, stops only an engine that could hold it. */
export const stopDictationEngine = (modelPath?: string): Promise<void> => {
  const current = worker;
  if (!current || (modelPath && !current.modelPaths.has(modelPath))) {
    return Promise.resolve();
  }
  clearTimeout(idleTimer);
  worker = undefined;
  current.child.kill();
  return current.exited;
};

const restartIdleTimer = (): void => {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    // A long clip can take more than IDLE_MS; the last request restarts the timer when it ends.
    if (!worker?.pending.size) void stopDictationEngine();
  }, IDLE_MS);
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
  const { child, pending, modelPaths } = worker;
  modelPaths.add(request.modelPath);
  const id = nextId++;
  restartIdleTimer();
  return new Promise<Extract<WorkerReply, { text: string }>>(
    (resolve, reject) => {
      pending.set(id, { resolve, reject });
      child.postMessage({ ...request, id } satisfies WorkerRequest);
    }
  ).finally(restartIdleTimer);
};
