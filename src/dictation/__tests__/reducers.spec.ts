import { APP_SETTINGS_LOADED } from '../../app/actions';
import {
  DEFAULT_DICTATION_SHORTCUT,
  DICTATION_MODEL_STATE_CHANGED,
  DICTATION_SUPPORTED,
  SETTINGS_SET_DICTATION_MODEL_CHANGED,
  SETTINGS_SET_DICTATION_SHORTCUT_CHANGED,
  SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED,
} from '../actions';
import {
  dictationModel,
  dictationModels,
  dictationShortcut,
  isDictationEnabled,
  isDictationSupported,
} from '../reducers';

describe('isDictationEnabled', () => {
  it('is off by default', () => {
    expect(isDictationEnabled(undefined, { type: 'UNKNOWN' } as any)).toBe(
      false
    );
  });

  it('reads the persisted value and keeps the state when it is absent', () => {
    expect(
      isDictationEnabled(false, {
        type: APP_SETTINGS_LOADED,
        payload: { isDictationEnabled: true },
      })
    ).toBe(true);
    expect(
      isDictationEnabled(true, { type: APP_SETTINGS_LOADED, payload: {} })
    ).toBe(true);
  });

  it('follows the settings toggle', () => {
    expect(
      isDictationEnabled(false, {
        type: SETTINGS_SET_IS_DICTATION_ENABLED_CHANGED,
        payload: true,
      })
    ).toBe(true);
  });
});

describe('dictationModel', () => {
  it('uses the most accurate model by default', () => {
    expect(dictationModel(undefined, { type: 'UNKNOWN' } as any)).toBe(
      'whisper-large-v3-turbo'
    );
  });

  it('reads a persisted catalog key and ignores one the catalog lacks', () => {
    expect(
      dictationModel(undefined, {
        type: APP_SETTINGS_LOADED,
        payload: { dictationModel: 'whisper-tiny' },
      })
    ).toBe('whisper-tiny');
    expect(
      dictationModel('whisper-base', {
        type: APP_SETTINGS_LOADED,
        payload: { dictationModel: 'whisper-huge' as any },
      })
    ).toBe('whisper-base');
  });

  it('follows the model the user chooses', () => {
    expect(
      dictationModel(undefined, {
        type: SETTINGS_SET_DICTATION_MODEL_CHANGED,
        payload: 'whisper-small',
      })
    ).toBe('whisper-small');
  });
});

describe('dictationShortcut', () => {
  it('starts with the default and never becomes empty', () => {
    const initial = dictationShortcut(undefined, { type: 'UNKNOWN' } as any);
    expect(initial).toBe(DEFAULT_DICTATION_SHORTCUT);
    expect(
      dictationShortcut(initial, {
        type: SETTINGS_SET_DICTATION_SHORTCUT_CHANGED,
        payload: '  ',
      })
    ).toBe(DEFAULT_DICTATION_SHORTCUT);
    expect(
      dictationShortcut(initial, {
        type: APP_SETTINGS_LOADED,
        payload: { dictationShortcut: 'Alt+D' },
      })
    ).toBe('Alt+D');
  });
});

describe('isDictationSupported', () => {
  it('is false until the main process reports support', () => {
    expect(isDictationSupported(undefined, { type: 'UNKNOWN' } as any)).toBe(
      false
    );
    expect(isDictationSupported(false, { type: DICTATION_SUPPORTED })).toBe(
      true
    );
  });
});

describe('dictationModels', () => {
  it('updates one model without touching the others', () => {
    const state = dictationModels(
      { 'whisper-tiny': { status: 'ready', sizeBytes: 1 } },
      {
        type: DICTATION_MODEL_STATE_CHANGED,
        payload: {
          key: 'whisper-base',
          state: { status: 'downloading', receivedBytes: 1, totalBytes: 2 },
        },
      }
    );
    expect(state).toEqual({
      'whisper-tiny': { status: 'ready', sizeBytes: 1 },
      'whisper-base': {
        status: 'downloading',
        receivedBytes: 1,
        totalBytes: 2,
      },
    });
  });
});
