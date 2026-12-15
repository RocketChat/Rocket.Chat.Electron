import type { Reducer } from 'redux';

import { APP_SETTINGS_LOADED } from '../app/actions';
import type { ActionOf } from '../store/actions';
import { normalizeTelephonyShortcutAccelerator } from '../telephony/shortcuts';
import type { DictationModelState } from './actions';
import {
  DEFAULT_DICTATION_SHORTCUT,
  DICTATION_MODEL_STATE_CHANGED,
  DICTATION_SUPPORTED,
  SETTINGS_SET_DICTATION_MODEL_CHANGED,
  SETTINGS_SET_DICTATION_SHORTCUT_CHANGED,
  SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED,
} from './actions';
import type { DictationModelKey } from './models';
import { DEFAULT_DICTATION_MODEL, isDictationModelKey } from './models';

export const isDictationEnabled: Reducer<
  boolean,
  | ActionOf<typeof SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED>
  | ActionOf<typeof APP_SETTINGS_LOADED>
> = (state = false, action) => {
  switch (action.type) {
    case APP_SETTINGS_LOADED:
      return action.payload.isDictationEnabled ?? state;
    case SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED:
      return action.payload;
    default:
      return state;
  }
};

/** The model dictation transcribes with; a stored key no longer in the catalog is ignored. */
export const dictationModel: Reducer<
  DictationModelKey,
  | ActionOf<typeof SETTINGS_SET_DICTATION_MODEL_CHANGED>
  | ActionOf<typeof APP_SETTINGS_LOADED>
> = (state = DEFAULT_DICTATION_MODEL, action) => {
  switch (action.type) {
    case APP_SETTINGS_LOADED:
      return isDictationModelKey(action.payload.dictationModel)
        ? action.payload.dictationModel
        : state;
    case SETTINGS_SET_DICTATION_MODEL_CHANGED:
      return isDictationModelKey(action.payload) ? action.payload : state;
    default:
      return state;
  }
};

/** The key combination that starts and stops dictation; it can never be empty. */
export const dictationShortcut: Reducer<
  string,
  | ActionOf<typeof SETTINGS_SET_DICTATION_SHORTCUT_CHANGED>
  | ActionOf<typeof APP_SETTINGS_LOADED>
> = (state = DEFAULT_DICTATION_SHORTCUT, action) => {
  switch (action.type) {
    case APP_SETTINGS_LOADED:
      return (
        normalizeTelephonyShortcutAccelerator(
          action.payload.dictationShortcut
        ) ?? state
      );
    case SETTINGS_SET_DICTATION_SHORTCUT_CHANGED:
      return normalizeTelephonyShortcutAccelerator(action.payload) ?? state;
    default:
      return state;
  }
};

export const isDictationSupported: Reducer<
  boolean,
  ActionOf<typeof DICTATION_SUPPORTED>
> = (state = false, action) =>
  action.type === DICTATION_SUPPORTED ? true : state;

/** Download state of each catalog model; a model with no entry is not downloaded. */
export const dictationModels: Reducer<
  Partial<Record<DictationModelKey, DictationModelState>>,
  ActionOf<typeof DICTATION_MODEL_STATE_CHANGED>
> = (state = {}, action) => {
  switch (action.type) {
    case DICTATION_MODEL_STATE_CHANGED:
      return { ...state, [action.payload.key]: action.payload.state };
    default:
      return state;
  }
};
