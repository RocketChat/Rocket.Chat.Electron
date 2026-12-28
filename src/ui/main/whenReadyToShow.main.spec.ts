import { EventEmitter } from 'events';

import type { BrowserWindow } from 'electron';

import { whenReadyToShow } from './whenReadyToShow';

const createWindow = () => {
  const window = new EventEmitter();
  const webContents = new EventEmitter();
  Object.assign(window, { webContents });
  return {
    window: window as unknown as BrowserWindow,
    emitWindow: (event: string) => window.emit(event),
    emitWebContents: (event: string) => webContents.emit(event),
  };
};

const isSettled = async (promise: Promise<void>): Promise<boolean> => {
  let settled = false;
  promise.then(() => {
    settled = true;
  });
  await Promise.resolve();
  return settled;
};

describe('whenReadyToShow', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('resolves when the window fires ready-to-show', async () => {
    const { window, emitWindow } = createWindow();
    const ready = whenReadyToShow(window, 1000);

    emitWindow('ready-to-show');

    await expect(ready).resolves.toBeUndefined();
  });

  it('resolves after the fallback delay when the page loads and no paint comes', async () => {
    const { window, emitWebContents } = createWindow();
    const ready = whenReadyToShow(window, 1000);

    emitWebContents('did-finish-load');
    jest.advanceTimersByTime(999);
    expect(await isSettled(ready)).toBe(false);

    jest.advanceTimersByTime(1);
    expect(await isSettled(ready)).toBe(true);
  });

  it('does not resolve before the page loads', async () => {
    const { window } = createWindow();
    const ready = whenReadyToShow(window, 1000);

    jest.advanceTimersByTime(60_000);

    expect(await isSettled(ready)).toBe(false);
  });
});
