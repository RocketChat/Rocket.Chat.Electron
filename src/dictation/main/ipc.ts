import path from 'path';

import { app } from 'electron';
import { t } from 'i18next';

import { handle } from '../../ipc/main';
import { dispatch, listen, select } from '../../store';
import {
  DICTATION_SUPPORTED,
  SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED,
} from '../actions';
import type { DictationModelKey } from '../models';
import {
  DICTATION_MODEL_KEYS,
  DICTATION_MODELS,
  getDictationModelUrl,
} from '../models';
import {
  isDictationSupported,
  stopDictationEngine,
  transcribe,
} from './engine';
import type { ModelFile } from './modelStore';
import { setupDictationModelStore } from './modelStore';

const SAMPLE_RATE = 16_000;
const MAX_CLIP_SECONDS = 10 * 60;

const getModelPath = (key: DictationModelKey): string =>
  path.join(
    app.getPath('userData'),
    'speech',
    'models',
    DICTATION_MODELS[key].filename
  );

const getModelFiles = (): Record<DictationModelKey, ModelFile> =>
  Object.fromEntries(
    DICTATION_MODEL_KEYS.map((key) => [
      key,
      {
        url: getDictationModelUrl(key),
        path: getModelPath(key),
        sha256: DICTATION_MODELS[key].sha256,
      },
    ])
  ) as Record<DictationModelKey, ModelFile>;

export const setupDictation = (): void => {
  if (isDictationSupported()) {
    dispatch({ type: DICTATION_SUPPORTED });
    void setupDictationModelStore(getModelFiles());
    listen(SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED, ({ payload }) => {
      if (!payload) void stopDictationEngine();
    });
  }

  handle('dictation/is-available', async () => ({
    available: select(
      ({
        isDictationSupported,
        isDictationEnabled,
        dictationModel,
        dictationModels,
      }) =>
        isDictationSupported &&
        isDictationEnabled &&
        dictationModels[dictationModel]?.status === 'ready'
    ),
    labels: {
      listening: t('dictation.listening', {
        shortcut: process.platform === 'darwin' ? '⇧⌘D' : 'Ctrl+Shift+D',
      }),
      transcribing: t('dictation.transcribing'),
    },
  }));

  handle('dictation/transcribe', async (_webContents, pcm) => {
    if (!(pcm instanceof Float32Array) || pcm.length === 0) {
      throw new Error('dictation audio must be non-empty 16 kHz float32 PCM');
    }
    if (pcm.length > MAX_CLIP_SECONDS * SAMPLE_RATE) {
      throw new Error(`dictation audio is longer than ${MAX_CLIP_SECONDS} s`);
    }
    const { text } = await transcribe({
      modelPath: getModelPath(select(({ dictationModel }) => dictationModel)),
      pcm,
    });
    return text;
  });
};
