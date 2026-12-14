import { access } from 'fs/promises';
import path from 'path';

import { app } from 'electron';

import { handle } from '../../ipc/main';
import { isDictationSupported, transcribe } from './engine';

/** Multilingual and correct on pt-BR in the phase 1 timing; 886 MB. */
export const DEFAULT_MODEL = {
  id: 'handy-computer/whisper-large-v3-turbo-gguf',
  revision: '5eaf945c7978e564bae5b28a5b1639dd93c2bfb1',
  filename: 'whisper-large-v3-turbo-Q8_0.gguf',
  sha256: 'b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183',
} as const;

const SAMPLE_RATE = 16_000;
const MAX_CLIP_SECONDS = 10 * 60;

export const getModelPath = (): string =>
  path.join(
    app.getPath('userData'),
    'speech',
    'models',
    DEFAULT_MODEL.filename
  );

const isModelInstalled = (): Promise<boolean> =>
  access(getModelPath()).then(
    () => true,
    () => false
  );

export const setupDictation = (): void => {
  handle(
    'dictation/is-available',
    async () => isDictationSupported() && isModelInstalled()
  );

  handle('dictation/transcribe', async (_webContents, pcm) => {
    if (!(pcm instanceof Float32Array) || pcm.length === 0) {
      throw new Error('dictation audio must be non-empty 16 kHz float32 PCM');
    }
    if (pcm.length > MAX_CLIP_SECONDS * SAMPLE_RATE) {
      throw new Error(`dictation audio is longer than ${MAX_CLIP_SECONDS} s`);
    }
    const { text } = await transcribe({ modelPath: getModelPath(), pcm });
    return text;
  });
};
