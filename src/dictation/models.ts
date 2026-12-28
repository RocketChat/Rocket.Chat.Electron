/** The multilingual Whisper models dictation offers, from most to least accurate. */
export const DICTATION_MODELS = {
  'whisper-large-v3-turbo': {
    name: 'Whisper Large v3 Turbo',
    quality: 'best',
    id: 'handy-computer/whisper-large-v3-turbo-gguf',
    revision: '5eaf945c7978e564bae5b28a5b1639dd93c2bfb1',
    filename: 'whisper-large-v3-turbo-Q8_0.gguf',
    size: 886381760,
    sha256: 'b2e30cc286bc9f3aba4db9099fc7403543497c05ce7100d0d83091ddfd25a183',
  },
  'whisper-small': {
    name: 'Whisper Small',
    quality: 'balanced',
    id: 'handy-computer/whisper-small-gguf',
    revision: 'c0214bd34be9296695486f838e0142f900803159',
    filename: 'whisper-small-Q8_0.gguf',
    size: 269751136,
    sha256: '9b9c8811bbcc82a7766f0fb0925614bdacb0923b2cc630daeac17108b655b860',
  },
  'whisper-base': {
    name: 'Whisper Base',
    quality: 'fast',
    id: 'handy-computer/whisper-base-gguf',
    revision: 'e0f69524f648720eca44c024d1d0dbb7027d1fa0',
    filename: 'whisper-base-Q8_0.gguf',
    size: 84962880,
    sha256: '81c069428bc8a24551a8169cf31cf09bcfd9d4cf50389ae281323c9aa9648c81',
  },
  'whisper-tiny': {
    name: 'Whisper Tiny',
    quality: 'fastest',
    id: 'handy-computer/whisper-tiny-gguf',
    revision: '6687f30c99641ee265df421e582354adbc8848fc',
    filename: 'whisper-tiny-Q8_0.gguf',
    size: 45981088,
    sha256: '325b9c7997cd1eff81ef709d55766565e71be696130cc3a3d444713798706834',
  },
} as const;

export type DictationModelKey = keyof typeof DICTATION_MODELS;

export const DICTATION_MODEL_KEYS = Object.keys(
  DICTATION_MODELS
) as DictationModelKey[];

export const DEFAULT_DICTATION_MODEL: DictationModelKey =
  'whisper-large-v3-turbo';

export const isDictationModelKey = (
  value: unknown
): value is DictationModelKey =>
  DICTATION_MODEL_KEYS.includes(value as DictationModelKey);

export const getDictationModelUrl = (key: DictationModelKey): string => {
  const { id, revision, filename } = DICTATION_MODELS[key];
  return `https://huggingface.co/${id}/resolve/${revision}/${filename}`;
};
