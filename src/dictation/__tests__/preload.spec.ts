import { invoke } from '../../ipc/renderer';
import {
  isDictationShortcut,
  listenToDictationShortcut,
  start,
  stop,
} from '../preload';

jest.mock('../../ipc/renderer', () => ({ invoke: jest.fn() }));

const labels = {
  listening: 'listening',
  transcribing: 'transcribing',
  failed: 'failed',
  micBlocked: 'micBlocked',
  copied: 'copied',
};

class FakeRecorder extends EventTarget {
  state: 'inactive' | 'recording' = 'inactive';

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    const data = new Event('dataavailable');
    Object.assign(data, { data: new Blob(['audio']) });
    this.dispatchEvent(data);
    this.dispatchEvent(new Event('stop'));
  }
}

class FakeAudioContext {
  async decodeAudioData() {
    return {
      length: 4,
      numberOfChannels: 1,
      getChannelData: () => Float32Array.from([0.5, -0.5, 0.5, -0.5]),
    };
  }

  async close() {
    return undefined;
  }
}

const transcribeWith = (result: () => Promise<string>) =>
  jest.mocked(invoke).mockImplementation((async (channel: string) => {
    if (channel === 'dictation/is-available') {
      return { available: true, shortcut: 'Alt+D', labels };
    }
    if (channel === 'dictation/transcribe') return result();
    return undefined;
  }) as typeof invoke);

const pill = () =>
  [...document.querySelectorAll<HTMLElement>('div[role=status]')].map(
    (element) => element.textContent
  );

let field: HTMLTextAreaElement;

beforeAll(() => {
  Object.assign(window, {
    MediaRecorder: FakeRecorder,
    AudioContext: FakeAudioContext,
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: jest.fn(async () => ({
        getTracks: () => [{ stop: jest.fn() }],
      })),
    },
  });
});

beforeEach(() => {
  jest.mocked(invoke).mockReset();
  document.body.innerHTML = '';
  field = document.createElement('textarea');
  document.body.append(field);
  field.focus();
});

it('inserts the transcript into the field the user dictated in', async () => {
  transcribeWith(async () => 'hello there');
  await start();
  expect(pill()).toEqual(['listening']);
  await stop();
  expect(field.value).toBe('hello there');
  expect(pill()).toEqual([]);
});

it('tells the user when the transcription fails', async () => {
  transcribeWith(async () => {
    throw new Error('engine exited');
  });
  await start();
  await stop();
  expect(pill()).toEqual(['failed']);
});

it('copies the transcript when the field left the page and nothing can take it', async () => {
  transcribeWith(async () => 'keep me');
  await start();
  field.remove();
  await stop();
  expect(invoke).toHaveBeenCalledWith('dictation/copy', 'keep me');
  expect(pill()).toEqual(['copied']);
});

it('copies the transcript when the user moved to another room', async () => {
  transcribeWith(async () => 'for room A');
  history.pushState(null, '', '/channel/a');
  await start();
  history.pushState(null, '', '/channel/b');
  await stop();
  expect(field.value).toBe('');
  expect(invoke).toHaveBeenCalledWith('dictation/copy', 'for room A');
  expect(pill()).toEqual(['copied']);
});

it('copies the transcript when the room changes on a workspace served from a subpath', async () => {
  transcribeWith(async () => 'for room A');
  history.pushState(null, '', '/chat/channel/a');
  await start();
  history.pushState(null, '', '/chat/channel/b');
  await stop();
  expect(field.value).toBe('');
  expect(invoke).toHaveBeenCalledWith('dictation/copy', 'for room A');
});

it('asks for microphone access when the system blocks it', async () => {
  transcribeWith(async () => 'unused');
  jest
    .mocked(navigator.mediaDevices.getUserMedia)
    .mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
  await start();
  expect(pill()).toEqual(['micBlocked']);
});

it('matches a shortcut written in another order or spelling', async () => {
  jest.mocked(invoke).mockResolvedValue({
    available: false,
    shortcut: 'Shift+CmdOrCtrl+D',
    labels,
  });
  await start();
  const press = new KeyboardEvent('keydown', {
    key: 'D',
    code: 'KeyD',
    shiftKey: true,
    metaKey: process.platform === 'darwin',
    ctrlKey: process.platform !== 'darwin',
  });
  expect(isDictationShortcut(press)).toBe(true);
});

it('does not take Control for Command on macOS', async () => {
  jest.mocked(invoke).mockResolvedValue({
    available: false,
    shortcut: 'CommandOrControl+Shift+Space',
    labels,
  });
  await start();
  const press = (modifier: 'metaKey' | 'ctrlKey') =>
    isDictationShortcut(
      new KeyboardEvent('keydown', {
        key: ' ',
        code: 'Space',
        shiftKey: true,
        [modifier]: true,
      })
    );
  const own = process.platform === 'darwin' ? 'metaKey' : 'ctrlKey';
  const other = own === 'metaKey' ? 'ctrlKey' : 'metaKey';
  expect(press(own)).toBe(true);
  expect(press(other)).toBe(false);
});

it('inserts the transcript when a panel of the same room opened', async () => {
  transcribeWith(async () => 'same room');
  history.pushState(null, '', '/channel/general');
  await start();
  history.pushState(null, '', '/channel/general/members-list');
  await stop();
  expect(field.value).toBe('same room');
});

describe('a Developer Mode change seen by the page', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const answerWith = (available: boolean) =>
    jest
      .mocked(invoke)
      .mockImplementation((async (channel: string) =>
        channel === 'dictation/is-available'
          ? { available, shortcut: 'Shift+CmdOrCtrl+D', labels }
          : undefined) as typeof invoke);
  const press = () => {
    const preventDefault = jest.fn();
    const event = {
      isTrusted: true,
      repeat: false,
      key: 'D',
      code: 'KeyD',
      shiftKey: true,
      metaKey: process.platform === 'darwin',
      ctrlKey: process.platform !== 'darwin',
      altKey: false,
      preventDefault,
      stopPropagation: jest.fn(),
    };
    return { event: event as unknown as KeyboardEvent, preventDefault };
  };

  it('sees dictation turned on at the next shortcut press', async () => {
    answerWith(false);
    const add = jest.spyOn(window, 'addEventListener');
    listenToDictationShortcut();
    const onKeydown = add.mock.calls.find(
      ([type]) => type === 'keydown'
    )![1] as (event: KeyboardEvent) => void;
    add.mockRestore();
    await flush();

    // Developer Mode turned on in main while the page keeps its focus.
    answerWith(true);
    jest.mocked(invoke).mockClear();
    const first = press();
    onKeydown(first.event);
    expect(invoke).toHaveBeenCalledWith('dictation/is-available');
    expect(first.preventDefault).not.toHaveBeenCalled();
    await flush();

    const second = press();
    onKeydown(second.event);
    expect(second.preventDefault).toHaveBeenCalled();
    await flush();
    await stop();
  });
});
