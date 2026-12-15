import { createHash } from 'crypto';
import { existsSync } from 'fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';

import { net } from 'electron';

import { dispatch } from '../../store';
import type { DictationModelState } from '../actions';
import { DICTATION_MODEL_STATE_CHANGED } from '../actions';
import type { DictationModelKey } from '../models';
import { stopDictationEngine } from './engine';
import type { ModelFile } from './modelStore';
import { downloadModel, removeModel } from './modelStore';

jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
}));

jest.mock('./engine', () => ({
  stopDictationEngine: jest.fn(async () => undefined),
}));

const content = Buffer.from('a whisper model, but much smaller');
const sha256 = createHash('sha256').update(content).digest('hex');

let dir: string;

const fileFor = (key: DictationModelKey): ModelFile => ({
  url: `https://models.example/${key}.gguf`,
  path: path.join(dir, 'models', `${key}.gguf`),
  sha256,
});

const lastStateOf = (
  key: DictationModelKey
): DictationModelState | undefined => {
  const states = jest
    .mocked(dispatch)
    .mock.calls.map(([action]) => action)
    .filter((action) => action.type === DICTATION_MODEL_STATE_CHANGED)
    .map((action) => ('payload' in action ? action.payload : undefined))
    .filter(
      (
        payload
      ): payload is { key: DictationModelKey; state: DictationModelState } =>
        typeof payload === 'object' &&
        payload !== null &&
        'key' in payload &&
        payload.key === key
    );
  return states[states.length - 1]?.state;
};

const rangeOf = (init?: RequestInit) => new Headers(init?.headers).get('range');

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'dictation-model-'));
  jest.mocked(dispatch).mockClear();
});

afterEach(async () => {
  jest.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('downloadModel', () => {
  it('moves the verified file into place and reports it ready', async () => {
    const fetch = jest.spyOn(net, 'fetch').mockResolvedValue(
      new Response(content, {
        status: 200,
        headers: { 'content-length': String(content.length) },
      })
    );
    const model = fileFor('whisper-tiny');

    await downloadModel('whisper-tiny', model);

    expect(rangeOf(fetch.mock.calls[0][1])).toBe(null);
    expect(await readFile(model.path)).toEqual(content);
    expect(existsSync(`${model.path}.part`)).toBe(false);
    expect(lastStateOf('whisper-tiny')).toEqual({
      status: 'ready',
      sizeBytes: content.length,
    });
  });

  it('continues a partial file with a Range request', async () => {
    const offset = 10;
    const model = fileFor('whisper-tiny');
    await mkdir(path.dirname(model.path), { recursive: true });
    await writeFile(`${model.path}.part`, content.subarray(0, offset));
    const fetch = jest.spyOn(net, 'fetch').mockResolvedValue(
      new Response(content.subarray(offset), {
        status: 206,
        headers: { 'content-length': String(content.length - offset) },
      })
    );

    await downloadModel('whisper-tiny', model);

    expect(rangeOf(fetch.mock.calls[0][1])).toBe(`bytes=${offset}-`);
    expect(await readFile(model.path)).toEqual(content);
    expect(lastStateOf('whisper-tiny')).toEqual({
      status: 'ready',
      sizeBytes: content.length,
    });
  });

  it('deletes a download whose hash does not match and reports an error', async () => {
    jest
      .spyOn(net, 'fetch')
      .mockResolvedValue(
        new Response(Buffer.from('not the model'), { status: 200 })
      );
    const model = fileFor('whisper-tiny');

    await downloadModel('whisper-tiny', model);

    expect(existsSync(`${model.path}.part`)).toBe(false);
    expect(existsSync(model.path)).toBe(false);
    expect(lastStateOf('whisper-tiny')).toEqual({
      status: 'error',
      message: 'The downloaded file is damaged',
    });
  });
});

describe('two models', () => {
  it('keeps their states apart, and removing a running download cancels it', async () => {
    jest.spyOn(net, 'fetch').mockImplementation(async (input) =>
      String(input).includes('whisper-tiny')
        ? // Sends half the file, then never finishes.
          new Response(
            new ReadableStream({
              start: (controller) =>
                controller.enqueue(content.subarray(0, 10)),
            }),
            {
              status: 200,
              headers: { 'content-length': String(content.length) },
            }
          )
        : new Response(content, { status: 200 })
    );
    const tiny = fileFor('whisper-tiny');
    const base = fileFor('whisper-base');

    const tinyDone = downloadModel('whisper-tiny', tiny);
    await downloadModel('whisper-base', base);

    expect(lastStateOf('whisper-base')).toEqual({
      status: 'ready',
      sizeBytes: content.length,
    });
    expect(lastStateOf('whisper-tiny')).toMatchObject({
      status: 'downloading',
    });

    await removeModel('whisper-tiny', tiny);
    await tinyDone;

    expect(lastStateOf('whisper-tiny')).toEqual({ status: 'missing' });
    expect(existsSync(`${tiny.path}.part`)).toBe(false);
    expect(existsSync(base.path)).toBe(true);
  });
});

describe('removeModel', () => {
  it('stops the engine first and reports an error when the file cannot be deleted', async () => {
    const model = fileFor('whisper-small');
    // A directory with content is something rm without `recursive` refuses to delete.
    await mkdir(model.path, { recursive: true });
    await writeFile(path.join(model.path, 'inside'), 'x');

    await removeModel('whisper-small', model);

    expect(stopDictationEngine).toHaveBeenCalledWith(model.path);
    expect(lastStateOf('whisper-small')).toMatchObject({ status: 'error' });
    expect(existsSync(model.path)).toBe(true);
  });
});

it('reports the model missing before it stops the engine', async () => {
  const model = fileFor('whisper-base');
  let stateAtStop: unknown;
  jest.mocked(stopDictationEngine).mockImplementationOnce(async () => {
    stateAtStop = lastStateOf('whisper-base');
  });
  await removeModel('whisper-base', model);
  expect(stateAtStop).toEqual({ status: 'missing' });
});

it('starts a download only after a removal of the same model ends', async () => {
  const model = fileFor('whisper-tiny');
  let engineStopped: () => void = () => undefined;
  jest.mocked(stopDictationEngine).mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        engineStopped = resolve;
      })
  );
  jest.spyOn(net, 'fetch').mockResolvedValue(
    new Response(content, {
      status: 200,
      headers: { 'content-length': String(content.length) },
    })
  );

  const removal = removeModel('whisper-tiny', model);
  const download = downloadModel('whisper-tiny', model);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(net.fetch).not.toHaveBeenCalled();

  engineStopped();
  await removal;
  await download;
  expect(await readFile(model.path)).toEqual(content);
  expect(lastStateOf('whisper-tiny')).toMatchObject({ status: 'ready' });
});
