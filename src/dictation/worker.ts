import { join } from 'path';

import type { TranscribeModel } from 'transcribe-cpp';

import type { WorkerReply, WorkerRequest } from './protocol';

// Runs in an Electron utility process: a native crash or hang here never takes the app down.
let model: { path: string; instance: TranscribeModel } | undefined;

const loadModel = async (path: string): Promise<TranscribeModel> => {
  if (model?.path === path) return model.instance;
  model?.instance.dispose();
  model = undefined;
  const { TranscribeModel: Model, artifactDir } = await import(
    'transcribe-cpp'
  );
  // koffi opens the library with the system loader, which cannot read inside app.asar.
  const dir = artifactDir();
  const unpacked = dir.replace(/\.asar([\\/])/, '.asar.unpacked$1');
  if (unpacked !== dir) {
    process.env.TRANSCRIBE_LIBRARY = join(
      unpacked,
      process.platform === 'win32' ? 'transcribe.dll' : 'libtranscribe.dylib'
    );
  }
  model = { path, instance: await Model.load(path) };
  return model.instance;
};

const reply = (message: WorkerReply): void =>
  process.parentPort.postMessage(message);

const handle = async (data: WorkerRequest): Promise<void> => {
  try {
    const instance = await loadModel(data.modelPath);
    const result = await instance.transcribe(data.pcm);
    reply({ id: data.id, text: result.text.trim() });
  } catch (error) {
    reply({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

// One request at a time, so a model swap never disposes a model another request is using.
let queue = Promise.resolve();

process.parentPort.on('message', ({ data }: { data: WorkerRequest }) => {
  queue = queue.then(() => handle(data)).catch(() => undefined);
});
