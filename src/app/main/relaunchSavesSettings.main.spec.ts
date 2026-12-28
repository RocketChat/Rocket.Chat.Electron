import { app } from 'electron';

import { relaunchApp } from './app';
import { watchAndPersistChanges } from './data';

const mockStoreSet = jest.fn();
let mockState: Record<string, unknown> = {};

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => '/test/userData'),
    getVersion: jest.fn(() => '1.0.0'),
    isPackaged: true,
    relaunch: jest.fn(),
    exit: jest.fn(),
  },
}));

jest.mock('electron-store', () =>
  jest.fn().mockImplementation(() => ({
    store: {},
    set: mockStoreSet,
    get: jest.fn(),
    path: '/test/userData/config.json',
  }))
);

// Store subscribers run in the order they subscribed, and the relaunch
// listeners subscribe before the persistence watcher. The watcher below is
// never called again, so a relaunch sees the change before the watcher does.
jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
  select: jest.fn((selector: (state: unknown) => unknown) =>
    selector(mockState)
  ),
  watch: jest.fn(
    (
      selector: (state: unknown) => unknown,
      watcher: (curr: unknown, prev: unknown) => void
    ) => {
      watcher(selector(mockState), undefined);
      return () => undefined;
    }
  ),
}));

jest.mock('../../logging', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock('../../store/readSetting', () => ({
  readSetting: jest.fn(),
}));

const originalPlatform = process.platform;

describe('relaunchApp', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(10_000);
    jest.clearAllMocks();
    Object.defineProperty(process, 'platform', {
      value: 'darwin',
      configurable: true,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      configurable: true,
    });
  });

  it('does not write settings before the saved values are loaded', () => {
    mockState = { isHardwareAccelerationEnabled: true };

    relaunchApp('--disable-gpu');

    expect(mockStoreSet).not.toHaveBeenCalled();
    expect(app.exit).toHaveBeenCalledTimes(1);
  });

  it('writes a setting changed less than 1 s after a save before it exits', () => {
    mockState = { isHardwareAccelerationEnabled: true };
    watchAndPersistChanges();
    expect(mockStoreSet).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(200);
    mockState = { isHardwareAccelerationEnabled: false };
    relaunchApp();

    expect(mockStoreSet).toHaveBeenLastCalledWith(
      expect.objectContaining({ isHardwareAccelerationEnabled: false })
    );
    expect(Math.max(...mockStoreSet.mock.invocationCallOrder)).toBeLessThan(
      (app.exit as jest.Mock).mock.invocationCallOrder[0]
    );
  });
});
