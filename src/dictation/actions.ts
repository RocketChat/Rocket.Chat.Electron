import type { DictationModelKey } from './models';

export const SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED =
  'settings/set-is-dictation-enabled-changed';
export const SETTINGS_SET_DICTATION_MODEL_CHANGED =
  'settings/set-dictation-model-changed';
export const SETTINGS_SET_DICTATION_SHORTCUT_CHANGED =
  'settings/set-dictation-shortcut-changed';
export const DICTATION_SUPPORTED = 'dictation/supported';

export const DEFAULT_DICTATION_SHORTCUT = 'CommandOrControl+Shift+Space';
export const DICTATION_MODEL_STATE_CHANGED = 'dictation/model-state-changed';
export const DICTATION_MODEL_DOWNLOAD_REQUESTED =
  'dictation/model-download-requested';
export const DICTATION_MODEL_DOWNLOAD_CANCELLED =
  'dictation/model-download-cancelled';
export const DICTATION_MODEL_REMOVE_REQUESTED =
  'dictation/model-remove-requested';

export type DictationModelState =
  | { status: 'missing' }
  | { status: 'downloading'; receivedBytes: number; totalBytes: number }
  | { status: 'ready'; sizeBytes: number }
  | { status: 'error'; message: string };

export type DictationActionTypeToPayloadMap = {
  [SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_DICTATION_MODEL_CHANGED]: DictationModelKey;
  [SETTINGS_SET_DICTATION_SHORTCUT_CHANGED]: string;
  [DICTATION_SUPPORTED]: void;
  [DICTATION_MODEL_STATE_CHANGED]: {
    key: DictationModelKey;
    state: DictationModelState;
  };
  [DICTATION_MODEL_DOWNLOAD_REQUESTED]: DictationModelKey;
  [DICTATION_MODEL_DOWNLOAD_CANCELLED]: DictationModelKey;
  [DICTATION_MODEL_REMOVE_REQUESTED]: DictationModelKey;
};
