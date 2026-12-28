import { clipboard, Menu } from 'electron';

import { handle } from '../../ipc/main';
import { select, watch } from '../../store';
import {
  isDictationSupported,
  stopDictationEngine,
  transcribe,
} from './engine';
import { setupDictation } from './ipc';
import { cancelModelDownloads } from './modelStore';

jest.mock('electron', () => ({
  app: { getPath: () => '/user-data' },
  clipboard: { writeText: jest.fn() },
  Menu: { getApplicationMenu: jest.fn(() => null) },
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../../ipc/main', () => ({ handle: jest.fn() }));
jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
  select: jest.fn(),
  watch: jest.fn(),
}));
jest.mock('./engine', () => ({
  isDictationSupported: jest.fn(() => false),
  stopDictationEngine: jest.fn(),
  transcribe: jest.fn(async () => ({ id: 1, text: 'hello' })),
}));
jest.mock('./modelStore', () => ({
  setupDictationModelStore: jest.fn(),
  cancelModelDownloads: jest.fn(),
}));

const handlerOf = (channel: string) => {
  const call = jest
    .mocked(handle)
    .mock.calls.find(([name]) => name === channel);
  return call![1] as (...args: unknown[]) => Promise<unknown>;
};

beforeAll(() => setupDictation());

describe('dictation/transcribe', () => {
  const pcm = new Float32Array(16_000).fill(0.5);

  it('refuses a clip when dictation was turned off during the recording', async () => {
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        isDictationEnabled: false,
        dictationModel: 'whisper-base',
      } as any)
    );
    await expect(handlerOf('dictation/transcribe')({}, pcm)).rejects.toThrow(
      'turned off'
    );
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('transcribes when dictation is on', async () => {
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        isDeveloperModeEnabled: true,
        isDictationSupported: true,
        isDictationEnabled: true,
        dictationModel: 'whisper-base',
        dictationModels: { 'whisper-base': { status: 'ready' } },
      } as any)
    );
    await expect(handlerOf('dictation/transcribe')({}, pcm)).resolves.toBe(
      'hello'
    );
  });
});

it('refuses a clip while its model is being removed', async () => {
  jest.mocked(transcribe).mockClear();
  jest.mocked(select).mockImplementation((selector) =>
    selector({
      isDictationEnabled: true,
      dictationModel: 'whisper-base',
      dictationModels: { 'whisper-base': { status: 'missing' } },
    } as any)
  );
  await expect(
    handlerOf('dictation/transcribe')({}, new Float32Array(16_000).fill(0.5))
  ).rejects.toThrow('not ready');
  expect(transcribe).not.toHaveBeenCalled();
});

describe('dictation/is-shortcut-taken', () => {
  const withTelephony = (enabled: boolean) =>
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        isTelephonyEnabled: true,
        telephonyGlobalShortcutConfig: {
          enabled,
          accelerator: 'CommandOrControl+Shift+Space',
        },
      } as any)
    );

  it('reports the telephony global shortcut as taken while it is on', async () => {
    withTelephony(true);
    await expect(
      handlerOf('dictation/is-shortcut-taken')(
        {},
        'CommandOrControl+Shift+Space'
      )
    ).resolves.toBe(true);
  });

  it('frees the key when the telephony global shortcut is off', async () => {
    withTelephony(false);
    await expect(
      handlerOf('dictation/is-shortcut-taken')(
        {},
        'CommandOrControl+Shift+Space'
      )
    ).resolves.toBe(false);
  });
});

it('reports the default key of a menu role as taken', async () => {
  jest.mocked(select).mockImplementation((selector) =>
    selector({
      telephonyGlobalShortcutConfig: { enabled: false, accelerator: null },
    } as any)
  );
  jest.mocked(Menu.getApplicationMenu).mockReturnValueOnce({
    items: [{ role: 'hide' }],
  } as any);
  await expect(
    handlerOf('dictation/is-shortcut-taken')({}, 'Command+H')
  ).resolves.toBe(true);
});

it('frees the telephony key when the telephony feature is off', async () => {
  jest.mocked(select).mockImplementation((selector) =>
    selector({
      isTelephonyEnabled: false,
      telephonyGlobalShortcutConfig: {
        enabled: true,
        accelerator: 'CommandOrControl+Shift+Space',
      },
    } as any)
  );
  await expect(
    handlerOf('dictation/is-shortcut-taken')({}, 'CommandOrControl+Shift+Space')
  ).resolves.toBe(false);
});

describe('dictation with Developer Mode off', () => {
  const dictationState = (isDeveloperModeEnabled: boolean) =>
    ({
      isDeveloperModeEnabled,
      isDictationSupported: true,
      isDictationEnabled: true,
      dictationShortcut: 'CommandOrControl+Shift+Space',
      dictationModel: 'whisper-base',
      dictationModels: { 'whisper-base': { status: 'ready' } },
    }) as any;
  const useState = (isDeveloperModeEnabled: boolean) =>
    jest
      .mocked(select)
      .mockImplementation((selector) =>
        selector(dictationState(isDeveloperModeEnabled))
      );

  it('is available with Developer Mode on', async () => {
    useState(true);
    await expect(
      handlerOf('dictation/is-available')({})
    ).resolves.toMatchObject({ available: true });
  });

  it('is not available with Developer Mode off', async () => {
    useState(false);
    await expect(
      handlerOf('dictation/is-available')({})
    ).resolves.toMatchObject({ available: false });
  });

  it('refuses a clip with Developer Mode off, even with the model ready', async () => {
    jest.mocked(transcribe).mockClear();
    useState(false);
    await expect(
      handlerOf('dictation/transcribe')({}, new Float32Array(16_000).fill(0.5))
    ).rejects.toThrow('turned off');
    expect(transcribe).not.toHaveBeenCalled();
  });

  it('copies nothing with Developer Mode off', async () => {
    jest.mocked(clipboard.writeText).mockClear();
    useState(false);
    await handlerOf('dictation/copy')({}, 'words');
    expect(clipboard.writeText).not.toHaveBeenCalled();
  });

  it('stops the engine and the downloads when Developer Mode turns off', () => {
    jest.mocked(isDictationSupported).mockReturnValue(true);
    jest.mocked(stopDictationEngine).mockClear();
    jest.mocked(cancelModelDownloads).mockClear();
    setupDictation();
    const onChange = jest
      .mocked(watch)
      .mock.calls.slice(-1)[0][1] as unknown as (isEnabled: boolean) => void;

    onChange(true);
    expect(stopDictationEngine).not.toHaveBeenCalled();
    onChange(false);
    expect(stopDictationEngine).toHaveBeenCalledTimes(1);
    expect(cancelModelDownloads).toHaveBeenCalledTimes(1);
    jest.mocked(isDictationSupported).mockReturnValue(false);
  });
});
