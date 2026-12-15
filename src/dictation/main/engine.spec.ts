import { EventEmitter } from 'events';

import { utilityProcess } from 'electron';

import {
  isDictationSupported,
  stopDictationEngine,
  transcribe,
} from './engine';

jest.mock('electron', () => ({
  app: { getAppPath: () => '/app' },
  utilityProcess: { fork: jest.fn() },
}));

jest.mock('../../logging/scopes', () => ({
  createScopedLogger: () => ({ warn: jest.fn() }),
}));

class FakeChild extends EventEmitter {
  postMessage = jest.fn();

  kill = jest.fn();
}

let children: FakeChild[];
const originalPlatform = process.platform;
const originalArch = process.arch;

const request = { modelPath: '/model.gguf', pcm: new Float32Array(1) };

beforeAll(() => {
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  Object.defineProperty(process, 'arch', { value: 'arm64' });
});

afterAll(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform });
  Object.defineProperty(process, 'arch', { value: originalArch });
});

beforeEach(() => {
  children = [];
  jest.mocked(utilityProcess.fork).mockImplementation(() => {
    const child = new FakeChild();
    children.push(child);
    return child as unknown as ReturnType<typeof utilityProcess.fork>;
  });
});

afterEach(async () => {
  const stopped = stopDictationEngine();
  children.forEach((child) => child.emit('exit', 0));
  await stopped;
});

describe('isDictationSupported', () => {
  it.each([
    ['darwin', 'arm64', true],
    ['win32', 'x64', true],
    ['darwin', 'x64', false],
    ['win32', 'ia32', false],
    ['win32', 'arm64', false],
    ['linux', 'x64', false],
  ] as const)('%s-%s is %s', (platform, arch, expected) => {
    expect(isDictationSupported(platform, arch)).toBe(expected);
  });
});

describe('stopDictationEngine', () => {
  it('resolves at once when no engine runs', async () => {
    await expect(stopDictationEngine()).resolves.toBeUndefined();
  });

  it('resolves only after the engine process has exited', async () => {
    const pending = transcribe(request);
    let stopped = false;
    const stopping = stopDictationEngine().then(() => {
      stopped = true;
    });

    await Promise.resolve();
    expect(children[0].kill).toHaveBeenCalled();
    expect(stopped).toBe(false);

    children[0].emit('exit', 0);
    await stopping;
    expect(stopped).toBe(true);
    await expect(pending).rejects.toThrow('exited with code 0');
  });
});

describe('transcribe', () => {
  it('keeps a new engine and its requests when an old engine exits late', async () => {
    const old = transcribe(request);
    const stopping = stopDictationEngine();
    const current = transcribe(request);
    expect(children).toHaveLength(2);

    children[0].emit('exit', 0);
    await stopping;
    await expect(old).rejects.toThrow('exited');

    const [{ id }] = children[1].postMessage.mock.calls[0];
    children[1].emit('message', { id, text: 'hello' });
    await expect(current).resolves.toEqual({ id, text: 'hello' });

    const next = transcribe(request);
    expect(children).toHaveLength(2);
    const [{ id: nextId }] = children[1].postMessage.mock.calls[1];
    children[1].emit('message', { id: nextId, text: 'again' });
    await expect(next).resolves.toEqual({ id: nextId, text: 'again' });
  });
});

describe('idle stop', () => {
  afterEach(() => jest.useRealTimers());

  it('keeps the engine while a long transcription still runs', async () => {
    jest.useFakeTimers();
    const pending = transcribe(request);
    jest.advanceTimersByTime(6 * 60_000);
    expect(children[0].kill).not.toHaveBeenCalled();

    const [{ id }] = children[0].postMessage.mock.calls[0];
    children[0].emit('message', { id, text: 'long' });
    await expect(pending).resolves.toEqual({ id, text: 'long' });
    await Promise.resolve();
    jest.advanceTimersByTime(5 * 60_000);
    expect(children[0].kill).toHaveBeenCalled();
  });
});

describe('stopDictationEngine with a model file', () => {
  it('keeps an engine that never loaded that model', async () => {
    void transcribe(request).catch(() => undefined);
    await stopDictationEngine('/other.gguf');
    expect(children[0].kill).not.toHaveBeenCalled();
    const stopping = stopDictationEngine('/model.gguf');
    children[0].emit('exit', 0);
    await stopping;
    expect(children[0].kill).toHaveBeenCalled();
  });
});
