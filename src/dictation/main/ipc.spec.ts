import { handle } from '../../ipc/main';
import { select } from '../../store';
import { transcribe } from './engine';
import { setupDictation } from './ipc';

jest.mock('electron', () => ({
  app: { getPath: () => '/user-data' },
  clipboard: { writeText: jest.fn() },
  Menu: { getApplicationMenu: () => null },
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
      } as any)
    );
    await expect(handlerOf('dictation/transcribe')({}, pcm)).resolves.toBe(
      'hello'
    );
  });
});
