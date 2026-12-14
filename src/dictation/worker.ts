import type { TranscribeModel } from 'transcribe-cpp';

import type { WorkerReply, WorkerRequest } from './protocol';

// Runs in an Electron utility process: a native crash or hang here never takes the app down.
let model: { path: string; instance: TranscribeModel } | undefined;

const loadModel = async (path: string): Promise<TranscribeModel> => {
  if (model?.path === path) return model.instance;
  model?.instance.dispose();
  model = undefined;
  const { TranscribeModel: Model } = await import('transcribe-cpp');
  model = { path, instance: await Model.load(path) };
  return model.instance;
};

const reply = (message: WorkerReply): void =>
  process.parentPort.postMessage(message);

process.parentPort.on('message', async ({ data }: { data: WorkerRequest }) => {
  try {
    const startedAt = performance.now();
    const instance = await loadModel(data.modelPath);
    const loadedAt = performance.now();
    const result = await instance.transcribe(data.pcm, {
      ...(data.language && { language: data.language }),
    });
    reply({
      id: data.id,
      text: result.text.trim(),
      loadMs: Math.round(loadedAt - startedAt),
      transcribeMs: Math.round(performance.now() - loadedAt),
    });
  } catch (error) {
    reply({
      id: data.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
