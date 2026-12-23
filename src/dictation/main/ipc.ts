import path from 'path';

import type { MenuItem } from 'electron';
import { app, clipboard, Menu } from 'electron';
import { t } from 'i18next';

import { handle } from '../../ipc/main';
import { dispatch, listen, select, watch } from '../../store';
import { formatAcceleratorForDisplay } from '../../telephony/acceleratorDisplay';
import { isSameAccelerator } from '../../telephony/shortcuts';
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
import { isDictationActive } from '../selectors';
import {
  isDictationSupported,
  stopDictationEngine,
  transcribe,
} from './engine';
import type { ModelFile } from './modelStore';
import { cancelModelDownloads, setupDictationModelStore } from './modelStore';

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

// Electron gives these roles a key when the menu item sets none.
const ROLE_ACCELERATORS: Record<string, string> = {
  undo: 'CommandOrControl+Z',
  redo:
    process.platform === 'darwin'
      ? 'Shift+CommandOrControl+Z'
      : 'CommandOrControl+Y',
  cut: 'CommandOrControl+X',
  copy: 'CommandOrControl+C',
  paste: 'CommandOrControl+V',
  selectall: 'CommandOrControl+A',
  hide: 'Command+H',
  hideothers: 'Command+Alt+H',
  minimize: 'CommandOrControl+M',
  close: 'CommandOrControl+W',
};

const menuAccelerators = (items: MenuItem[]): string[] =>
  items.flatMap((item) => [
    ...(item.accelerator ? [String(item.accelerator)] : []),
    ...(!item.accelerator && item.role
      ? [ROLE_ACCELERATORS[item.role.toLowerCase()]].filter(Boolean)
      : []),
    ...(item.submenu ? menuAccelerators(item.submenu.items) : []),
  ]);

export const setupDictation = (): void => {
  if (isDictationSupported()) {
    dispatch({ type: DICTATION_SUPPORTED });
    void setupDictationModelStore(getModelFiles());
    listen(SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED, ({ payload }) => {
      if (!payload) void stopDictationEngine();
    });
    // The engine and the downloads belong to Developer Mode too; the model files stay for the next time.
    watch(
      ({ isDeveloperModeEnabled }) => isDeveloperModeEnabled,
      (isEnabled) => {
        if (isEnabled) return;
        void stopDictationEngine();
        cancelModelDownloads();
      }
    );
  }

  handle('dictation/is-available', async () => {
    const shortcut = select(({ dictationShortcut }) => dictationShortcut);
    return {
      available: select(
        (state) =>
          isDictationActive(state) &&
          state.dictationModels[state.dictationModel]?.status === 'ready'
      ),
      shortcut,
      labels: {
        listening: t('dictation.listening', {
          shortcut: formatAcceleratorForDisplay(shortcut),
        }),
        transcribing: t('dictation.transcribing'),
        failed: t('dictation.failed'),
        micBlocked: t('dictation.micBlocked'),
        copied: t('dictation.copied'),
      },
    };
  });

  // The menu takes its accelerators before the page sees the key, so dictation would never start.
  // The telephony global shortcut takes the key from the whole system, the same way.
  handle('dictation/is-shortcut-taken', async (_webContents, accelerator) => {
    // With telephony off, main registers no global shortcut, so the key is free.
    const telephony = select(
      ({ isTelephonyEnabled, telephonyGlobalShortcutConfig }) => ({
        ...telephonyGlobalShortcutConfig,
        enabled: isTelephonyEnabled && telephonyGlobalShortcutConfig.enabled,
      })
    );
    return [
      ...menuAccelerators(Menu.getApplicationMenu()?.items ?? []),
      ...(telephony.enabled && telephony.accelerator
        ? [telephony.accelerator]
        : []),
    ].some((taken) => isSameAccelerator(taken, accelerator));
  });

  handle('dictation/transcribe', async (_webContents, pcm) => {
    if (!(pcm instanceof Float32Array) || pcm.length === 0) {
      throw new Error('dictation audio must be non-empty 16 kHz float32 PCM');
    }
    if (pcm.length > MAX_CLIP_SECONDS * SAMPLE_RATE) {
      throw new Error(`dictation audio is longer than ${MAX_CLIP_SECONDS} s`);
    }
    // A recording that started before the user turned dictation off or removed the model must not start the engine again.
    if (
      !select(
        (state) =>
          isDictationActive(state) &&
          state.dictationModels[state.dictationModel]?.status === 'ready'
      )
    ) {
      throw new Error('dictation is turned off or its model is not ready');
    }
    const { text } = await transcribe({
      modelPath: getModelPath(select(({ dictationModel }) => dictationModel)),
      pcm,
    });
    return text;
  });

  // The text field went away during the recording: keep the words for the user to paste.
  handle('dictation/copy', async (_webContents, text) => {
    if (
      typeof text === 'string' &&
      select(({ isDeveloperModeEnabled }) => isDeveloperModeEnabled)
    ) {
      clipboard.writeText(text);
    }
  });
};
