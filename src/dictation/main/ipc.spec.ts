import { Menu } from 'electron';

import { handle } from '../../ipc/main';
import { select } from '../../store';
import { transcribe } from './engine';
import { setupDictation } from './ipc';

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
}));
jest.mock('./engine', () => ({
  isDictationSupported: () => false,
  stopDictationEngine: jest.fn(),
  transcribe: jest.fn(async () => ({ id: 1, text: 'hello' })),
}));
jest.mock('./modelStore', () => ({ setupDictationModelStore: jest.fn() }));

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
