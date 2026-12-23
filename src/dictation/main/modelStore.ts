import { createHash } from 'crypto';
import { createReadStream, createWriteStream } from 'fs';
import { mkdir, rename, rm, stat } from 'fs/promises';
import path from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import type { ReadableStream as NodeReadableStream } from 'stream/web';

import { net } from 'electron';

import { dispatch, listen, select } from '../../store';
import type { DictationModelState } from '../actions';
import {
  DICTATION_MODEL_DOWNLOAD_CANCELLED,
  DICTATION_MODEL_DOWNLOAD_REQUESTED,
  DICTATION_MODEL_REMOVE_REQUESTED,
  DICTATION_MODEL_STATE_CHANGED,
} from '../actions';
import type { DictationModelKey } from '../models';
import { isDictationModelKey } from '../models';
import { stopDictationEngine } from './engine';

export type ModelFile = {
  url: string;
  path: string;
  sha256: string;
};

const report = (key: DictationModelKey, state: DictationModelState): void => {
  dispatch({ type: DICTATION_MODEL_STATE_CHANGED, payload: { key, state } });
};

const sha256Of = async (file: string): Promise<string> => {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
};

/**
 * Downloads the model into `<path>.part`, continuing a partial file from an
 * earlier attempt, and moves it to `path` only when its SHA-256 matches.
 */
export const downloadModelFile = async (
  model: ModelFile,
  {
    signal,
    onProgress,
  }: {
    signal: AbortSignal;
    onProgress: (receivedBytes: number, totalBytes: number) => void;
  }
): Promise<number> => {
  const partPath = `${model.path}.part`;
  await mkdir(path.dirname(model.path), { recursive: true });
  const offset = await stat(partPath).then(
    ({ size }) => size,
    () => 0
  );

  const response = await net.fetch(model.url, {
    signal,
    headers: offset > 0 ? { Range: `bytes=${offset}-` } : {},
  });
  const resumed = offset > 0 && response.status === 206;
  // The partial file already holds every byte; the hash check below decides if they are right.
  const complete = offset > 0 && response.status === 416;
  if (!resumed && !complete && response.status !== 200) {
    throw new Error(`The server responded ${response.status}`);
  }

  if (!complete) {
    if (!response.body) {
      throw new Error('The server sent no data');
    }
    const start = resumed ? offset : 0;
    const totalBytes =
      start + Number(response.headers.get('content-length') ?? 0);
    let receivedBytes = start;
    onProgress(receivedBytes, totalBytes);
    await pipeline(
      Readable.fromWeb(response.body as NodeReadableStream<Uint8Array>),
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          receivedBytes += chunk.length;
          onProgress(receivedBytes, totalBytes);
          callback(null, chunk);
        },
      }),
      createWriteStream(partPath, { flags: resumed ? 'a' : 'w' }),
      { signal }
    );
  }

  if ((await sha256Of(partPath)) !== model.sha256) {
    await rm(partPath, { force: true });
    throw new Error('The downloaded file is damaged');
  }
  await rename(partPath, model.path);
  return (await stat(model.path)).size;
};

const activeDownloads = new Map<
  DictationModelKey,
  { controller: AbortController; done: Promise<void> }
>();

const runDownload = async (
  key: DictationModelKey,
  model: ModelFile,
  controller: AbortController
): Promise<void> => {
  let reportedPercent = -1;
  report(key, { status: 'downloading', receivedBytes: 0, totalBytes: 0 });
  try {
    const sizeBytes = await downloadModelFile(model, {
      signal: controller.signal,
      onProgress: (receivedBytes, totalBytes) => {
        // One update per percent keeps an 886 MB download from flooding the renderers with actions.
        const percent =
          totalBytes > 0 ? Math.floor((receivedBytes / totalBytes) * 100) : 0;
        if (percent === reportedPercent) return;
        reportedPercent = percent;
        report(key, { status: 'downloading', receivedBytes, totalBytes });
      },
    });
    report(key, { status: 'ready', sizeBytes });
  } catch (error) {
    report(
      key,
      controller.signal.aborted
        ? { status: 'missing' }
        : {
            status: 'error',
            message: error instanceof Error ? error.message : String(error),
          }
    );
  }
};

export const downloadModel = (
  key: DictationModelKey,
  model: ModelFile
): Promise<void> => {
  const active = activeDownloads.get(key);
  if (active) return active.done;
  const controller = new AbortController();
  // A removal still running would delete the new partial file.
  const done = (removals.get(key) ?? Promise.resolve())
    .then(() => runDownload(key, model, controller))
    .finally(() => activeDownloads.delete(key));
  activeDownloads.set(key, { controller, done });
  return done;
};

export const cancelModelDownload = (key: DictationModelKey): void => {
  activeDownloads.get(key)?.controller.abort();
};

export const cancelModelDownloads = (): void => {
  activeDownloads.forEach((_, key) => cancelModelDownload(key));
};

const removals = new Map<DictationModelKey, Promise<void>>();

/** Deletes the model and any partial download of it, stopping that download first. */
export const removeModel = (
  key: DictationModelKey,
  model: ModelFile
): Promise<void> => {
  const removal = runRemoval(key, model).finally(() => {
    if (removals.get(key) === removal) removals.delete(key);
  });
  removals.set(key, removal);
  return removal;
};

const runRemoval = async (
  key: DictationModelKey,
  model: ModelFile
): Promise<void> => {
  const active = activeDownloads.get(key);
  if (active) {
    active.controller.abort();
    await active.done;
  }
  try {
    // Missing first, so no new dictation loads the file while it is deleted.
    report(key, { status: 'missing' });
    // The engine can hold the model file open, and Windows refuses to delete an open file.
    await stopDictationEngine(model.path);
    await rm(model.path, { force: true });
    await rm(`${model.path}.part`, { force: true });
  } catch (error) {
    report(key, {
      status: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
};

export const readModelState = (
  model: ModelFile
): Promise<DictationModelState> =>
  stat(model.path).then(
    ({ size }): DictationModelState => ({ status: 'ready', sizeBytes: size }),
    (): DictationModelState => ({ status: 'missing' })
  );

export const setupDictationModelStore = async (
  models: Record<DictationModelKey, ModelFile>
): Promise<void> => {
  listen(DICTATION_MODEL_DOWNLOAD_REQUESTED, ({ payload: key }) => {
    const isDeveloperModeEnabled = select(
      (state) => state.isDeveloperModeEnabled
    );
    if (isDeveloperModeEnabled && isDictationModelKey(key)) {
      void downloadModel(key, models[key]);
    }
  });
  listen(DICTATION_MODEL_DOWNLOAD_CANCELLED, ({ payload: key }) => {
    cancelModelDownload(key);
  });
  listen(DICTATION_MODEL_REMOVE_REQUESTED, ({ payload: key }) => {
    if (isDictationModelKey(key)) void removeModel(key, models[key]);
  });
  await Promise.all(
    (Object.keys(models) as DictationModelKey[]).map(async (key) =>
      report(key, await readModelState(models[key]))
    )
  );
};
