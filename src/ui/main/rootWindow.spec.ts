/* eslint-disable @typescript-eslint/no-var-requires */
import { app, autoUpdater, screen } from 'electron';

import { ROOT_WINDOW_STATE_CHANGED } from '../actions';

jest.mock('electron', () => ({
  app: {
    quit: jest.fn(),
    addListener: jest.fn(),
    name: 'Test App',
    getAppPath: jest.fn(() => '/app'),
    commandLine: { hasSwitch: jest.fn(() => false) },
  },
  autoUpdater: {
    addListener: jest.fn(),
  },
  BrowserWindow: jest.fn(),
  nativeImage: {
    createEmpty: jest.fn(),
    createFromPath: jest.fn(),
  },
  nativeTheme: {
    shouldUseDarkColors: false,
  },
  screen: {
    getPrimaryDisplay: jest.fn(() => ({
      workAreaSize: { width: 1920, height: 1080 },
    })),
    getAllDisplays: jest.fn(() => []),
  },
}));

jest.mock('../../store', () => ({
  select: jest.fn(),
  watch: jest.fn(() => jest.fn()),
  listen: jest.fn(() => jest.fn()),
  dispatchLocal: jest.fn(),
  dispatch: jest.fn(),
}));

jest.mock('./icons', () => ({
  getTrayIconPath: jest.fn(),
}));

describe('rootWindow close event handler', () => {
  let mockWindow: any;
  let mockEvent: any;
  let selectMock: any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockWindow = {
      addListener: jest.fn(),
      removeAllListeners: jest.fn(),
      close: jest.fn(),
      hide: jest.fn(),
      minimize: jest.fn(),
      blur: jest.fn(),
      isFullScreen: jest.fn(() => false),
      isDestroyed: jest.fn(() => false),
      setFullScreen: jest.fn(),
      once: jest.fn(),
      flashFrame: jest.fn(),
      setIcon: jest.fn(),
      setTitle: jest.fn(),
      setOverlayIcon: jest.fn(),
      autoHideMenuBar: false,
      setMenuBarVisibility: jest.fn(),
    };

    mockEvent = {
      preventDefault: jest.fn(),
    };

    selectMock = require('../../store').select;
  });

  describe('Linux platform with tray icon disabled', () => {
    beforeEach(() => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        configurable: true,
      });
    });

    it('should call event.preventDefault() and app.quit() when tray icon is disabled', async () => {
      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );

      expect(closeListenerCall).toBeDefined();

      const closeHandler = closeListenerCall[1];
      await closeHandler(mockEvent);

      expect(mockEvent.preventDefault).toHaveBeenCalled();
      expect(app.quit).toHaveBeenCalled();
      expect(mockWindow.hide).not.toHaveBeenCalled();
      expect(mockWindow.minimize).not.toHaveBeenCalled();
    });

    it('should hide window when tray icon is enabled', async () => {
      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: true };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      await closeHandler(mockEvent);

      expect(mockWindow.hide).toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();
      expect(mockEvent.preventDefault).not.toHaveBeenCalled();
    });
  });

  describe('macOS platform', () => {
    beforeEach(() => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        configurable: true,
      });
    });

    it('should always hide window on macOS regardless of tray icon setting', async () => {
      // Setup: tray icon disabled (shouldn't matter on macOS)
      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      await closeHandler(mockEvent);

      expect(mockWindow.hide).toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();
      expect(mockEvent.preventDefault).not.toHaveBeenCalled();
    });
  });

  describe('Windows platform', () => {
    beforeEach(() => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        configurable: true,
      });
    });

    it('should minimize window when tray icon disabled and minimize on close enabled', async () => {
      // Setup: tray icon disabled, minimize on close enabled
      selectMock.mockImplementation((selector: any) => {
        const mockState = {
          isTrayIconEnabled: false,
          isMinimizeOnCloseEnabled: true,
        };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      await closeHandler(mockEvent);

      expect(mockWindow.minimize).toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();
      expect(mockEvent.preventDefault).not.toHaveBeenCalled();
    });

    it('should call event.preventDefault() and quit app when tray icon disabled and minimize on close disabled', async () => {
      // Setup: tray icon disabled, minimize on close disabled
      selectMock.mockImplementation((selector: any) => {
        const mockState = {
          isTrayIconEnabled: false,
          isMinimizeOnCloseEnabled: false,
        };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      await closeHandler(mockEvent);

      expect(mockEvent.preventDefault).toHaveBeenCalled();
      expect(app.quit).toHaveBeenCalled();
      expect(mockWindow.minimize).not.toHaveBeenCalled();
    });
  });

  describe('fullscreen handling', () => {
    it('should exit fullscreen before processing close event', async () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        configurable: true,
      });

      // Setup: window in fullscreen, tray icon disabled
      mockWindow.isFullScreen.mockReturnValue(true);
      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      // Mock the promise for leaving fullscreen
      mockWindow.once.mockImplementation(
        (event: string, callback: () => void) => {
          if (event === 'leave-full-screen') {
            // Simulate async fullscreen exit
            setTimeout(callback, 0);
          }
        }
      );

      await closeHandler(mockEvent);

      // Should attempt to exit fullscreen first
      expect(mockWindow.setFullScreen).toHaveBeenCalledWith(false);
      expect(mockEvent.preventDefault).toHaveBeenCalled();
      expect(app.quit).toHaveBeenCalled();
    });
  });

  describe('error handling', () => {
    beforeEach(() => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        configurable: true,
      });
    });

    it('should handle destroyed window gracefully', async () => {
      // Setup: tray icon disabled
      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      // Mock window that reports as destroyed
      mockWindow.isDestroyed.mockReturnValue(true);

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      await closeHandler(mockEvent);

      expect(mockWindow.hide).not.toHaveBeenCalled();
      expect(mockWindow.minimize).not.toHaveBeenCalled();
      expect(mockEvent.preventDefault).not.toHaveBeenCalled();
    });

    it('should handle state access errors gracefully', async () => {
      // Setup: selector that throws an error
      selectMock.mockImplementation(() => {
        throw new Error('State access error');
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const closeListenerCall = mockWindow.addListener.mock.calls.find(
        (call: any) => call[0] === 'close'
      );
      const closeHandler = closeListenerCall[1];

      await closeHandler(mockEvent);

      expect(mockWindow.hide).toHaveBeenCalled();
      expect(app.quit).not.toHaveBeenCalled();
    });
  });

  describe('new error handling', () => {
    const ORIGINAL_PLATFORM = process.platform;

    beforeEach(() => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        configurable: true,
      });
    });

    afterAll(() => {
      Object.defineProperty(process, 'platform', {
        value: ORIGINAL_PLATFORM,
        configurable: true,
      });
    });

    it('should handle destroyed window in unsubscriber without crashing', async () => {
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const beforeQuitCall = (app.addListener as jest.Mock).mock.calls.find(
        (call: any) => call[0] === 'before-quit'
      );
      expect(beforeQuitCall).toBeDefined();

      const beforeQuitHandler = beforeQuitCall[1];

      mockWindow.isDestroyed.mockReturnValue(true);

      expect(() => beforeQuitHandler()).not.toThrow();

      consoleErrorSpy.mockRestore();
    });

    it('should handle errors in unsubscribers during before-quit', async () => {
      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const beforeQuitCall = (app.addListener as jest.Mock).mock.calls.find(
        (call: any) => call[0] === 'before-quit'
      );

      const beforeQuitHandler = beforeQuitCall[1];

      mockWindow.removeAllListeners.mockImplementation(() => {
        throw new Error('Test error in removeAllListeners');
      });

      expect(() => beforeQuitHandler()).not.toThrow();

      const warnCalls = consoleWarnSpy.mock.calls;
      const errorCalls = consoleErrorSpy.mock.calls;

      const hasExpectedLog =
        warnCalls.some((call) =>
          call[0]?.includes('Unsubscriber error during quit')
        ) ||
        errorCalls.some((call) =>
          call[0]?.includes('Error during root window cleanup')
        );

      expect(hasExpectedLog).toBe(true);

      consoleWarnSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    it('should call setImmediate for deferred cleanup in unsubscriber', async () => {
      const setImmediateSpy = jest.spyOn(global, 'setImmediate');

      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');
      const getRootWindowMock = jest.fn().mockResolvedValue(mockWindow);
      require('./rootWindow').getRootWindow = getRootWindowMock;

      setupRootWindow();
      await Promise.resolve();

      const beforeQuitCall = (app.addListener as jest.Mock).mock.calls.find(
        (call: any) => call[0] === 'before-quit'
      );

      const beforeQuitHandler = beforeQuitCall[1];
      mockWindow.isDestroyed.mockReturnValue(false);

      beforeQuitHandler();

      expect(setImmediateSpy).toHaveBeenCalled();

      setImmediateSpy.mockRestore();
    });

    it('should use safeWindowOperation pattern in callbacks', () => {
      selectMock.mockImplementation((selector: any) => {
        const mockState = { isTrayIconEnabled: false };
        return selector(mockState);
      });

      const { setupRootWindow } = require('./rootWindow');

      expect(() => setupRootWindow()).not.toThrow();
    });
  });

  describe('quit for update', () => {
    const findListener = (emitter: any, eventName: string) =>
      emitter.addListener.mock.calls.find(
        (call: any) => call[0] === eventName
      )?.[1];

    beforeEach(() => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        configurable: true,
      });
      selectMock.mockImplementation((selector: any) =>
        selector({ isTrayIconEnabled: true })
      );
    });

    it('releases the close guard when a quit-for-update starts', async () => {
      const { setupRootWindow } = require('./rootWindow');
      require('./rootWindow').getRootWindow = jest
        .fn()
        .mockResolvedValue(mockWindow);

      setupRootWindow();
      await Promise.resolve();

      const onBeforeQuitForUpdate = findListener(
        autoUpdater,
        'before-quit-for-update'
      );
      expect(onBeforeQuitForUpdate).toBeDefined();

      onBeforeQuitForUpdate();

      expect(mockWindow.removeAllListeners).toHaveBeenCalledTimes(1);
    });

    it('tears down only once when before-quit follows the quit-for-update', async () => {
      const { setupRootWindow } = require('./rootWindow');
      require('./rootWindow').getRootWindow = jest
        .fn()
        .mockResolvedValue(mockWindow);

      setupRootWindow();
      await Promise.resolve();

      findListener(autoUpdater, 'before-quit-for-update')();
      findListener(app, 'before-quit')();

      expect(mockWindow.removeAllListeners).toHaveBeenCalledTimes(1);
    });
  });
});

describe('applyRootWindowState', () => {
  const { applyRootWindowState } = require('./rootWindow');
  const { loggers } = require('../../logging/scopes');

  const savedState = {
    focused: false,
    visible: false,
    maximized: false,
    minimized: false,
    fullscreen: false,
    normal: true,
    bounds: { x: 100, y: 100, width: 1000, height: 600 },
  };

  let mockWindow: any;
  let infoSpy: jest.SpyInstance;

  const applyWith = (
    isTrayIconEnabled: boolean,
    rootWindowState = savedState
  ) => {
    (require('../../store').select as jest.Mock).mockImplementation(
      (selector: (state: unknown) => unknown) =>
        selector({ rootWindowState, isTrayIconEnabled })
    );
    applyRootWindowState(mockWindow);
    const [, details] = infoSpy.mock.calls.find(
      ([message]) => message === 'Root window state applied'
    );
    return JSON.parse(details);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (screen.getAllDisplays as jest.Mock).mockReturnValue([
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    ]);
    mockWindow = {
      isVisible: jest.fn(() => false),
      isMinimized: jest.fn(() => false),
      setBounds: jest.fn(),
      maximize: jest.fn(),
      minimize: jest.fn(),
      setFullScreen: jest.fn(),
      show: jest.fn(),
      focus: jest.fn(),
    };
    infoSpy = jest.spyOn(loggers.ui, 'info').mockImplementation(() => {});
  });

  afterEach(() => {
    infoSpy.mockRestore();
  });

  it('logs that a saved hidden state keeps the window in the tray', () => {
    const details = applyWith(true);

    expect(mockWindow.show).not.toHaveBeenCalled();
    expect(details).toMatchObject({
      savedVisible: false,
      isTrayIconEnabled: true,
      isRecentered: false,
      bounds: { x: 100, y: 100, width: 1000, height: 600 },
      shown: false,
      isVisible: false,
    });
  });

  it('restores a saved minimized mode outside a hidden launch', () => {
    applyWith(true, { ...savedState, minimized: true });

    expect(mockWindow.minimize).toHaveBeenCalledTimes(1);
    expect(mockWindow.show).not.toHaveBeenCalled();
  });

  it('logs that the window is shown when the tray icon is disabled', () => {
    const details = applyWith(false);

    expect(mockWindow.show).toHaveBeenCalled();
    expect(details).toMatchObject({
      savedVisible: false,
      isTrayIconEnabled: false,
      shown: true,
    });
  });
});

describe('showRootWindow', () => {
  const rootWindowModule = require('./rootWindow');
  const { loggers } = require('../../logging/scopes');
  const originalGetRootWindow = rootWindowModule.getRootWindow;

  let mockWindow: any;
  let emitReadyToShow: () => void;
  let emitDidFinishLoad: () => void;
  let infoSpy: jest.SpyInstance;

  const launch = async () => {
    const shown = rootWindowModule.showRootWindow();
    await Promise.resolve();
    if (
      mockWindow.once.mock.calls.some(
        ([event]: [string]) => event === 'ready-to-show'
      )
    ) {
      emitReadyToShow();
    } else {
      emitDidFinishLoad();
    }
    await shown;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (screen.getAllDisplays as jest.Mock).mockReturnValue([
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    ]);
    (require('../../store').select as jest.Mock).mockImplementation(
      (selector: (state: unknown) => unknown) =>
        selector({
          rootWindowState: {
            focused: true,
            visible: false,
            maximized: false,
            minimized: false,
            fullscreen: false,
            normal: true,
            bounds: { x: 100, y: 100, width: 1000, height: 600 },
          },
          isTrayIconEnabled: true,
        })
    );
    mockWindow = {
      webContents: {
        on: jest.fn(),
        once: jest.fn((event: string, listener: () => void) => {
          if (event === 'did-finish-load') emitDidFinishLoad = listener;
        }),
      },
      loadFile: jest.fn(),
      once: jest.fn((event: string, listener: () => void) => {
        if (event === 'ready-to-show') emitReadyToShow = listener;
      }),
      addListener: jest.fn(),
      isVisible: jest.fn(() => false),
      isMinimized: jest.fn(() => false),
      isDestroyed: jest.fn(() => false),
      setBounds: jest.fn(),
      maximize: jest.fn(),
      minimize: jest.fn(),
      setFullScreen: jest.fn(),
      show: jest.fn(),
      hide: jest.fn(),
      focus: jest.fn(),
    };
    rootWindowModule.getRootWindow = jest.fn().mockResolvedValue(mockWindow);
    infoSpy = jest.spyOn(loggers.ui, 'info').mockImplementation(() => {});
  });

  afterEach(() => {
    rootWindowModule.getRootWindow = originalGetRootWindow;
    infoSpy.mockRestore();
  });

  it('opens the window on launch even if it was last hidden in the tray', async () => {
    await launch();

    expect(mockWindow.show).toHaveBeenCalled();
    expect(mockWindow.hide).not.toHaveBeenCalled();
  });

  it('keeps the window in the tray when launched with --start-hidden', async () => {
    (app.commandLine.hasSwitch as jest.Mock).mockImplementation(
      (name: string) => name === 'start-hidden'
    );

    await launch();

    expect(mockWindow.show).not.toHaveBeenCalled();
    expect(mockWindow.isVisible()).toBe(false);
    expect(mockWindow.webContents.once).toHaveBeenCalledWith(
      'did-finish-load',
      expect.any(Function)
    );
    expect(mockWindow.once).not.toHaveBeenCalledWith(
      'ready-to-show',
      expect.any(Function)
    );
    expect(
      mockWindow.webContents.once.mock.invocationCallOrder[0]
    ).toBeLessThan(mockWindow.loadFile.mock.invocationCallOrder[0]);
  });

  it('keeps the window visible if revealed before hidden startup finishes', async () => {
    (app.commandLine.hasSwitch as jest.Mock).mockReturnValue(true);
    const startup = rootWindowModule.showRootWindow();
    await Promise.resolve();

    expect(mockWindow.loadFile).toHaveBeenCalledTimes(1);
    // A second instance can reveal the window before the shell finishes loading.
    mockWindow.isVisible.mockReturnValue(true);
    mockWindow.hide.mockImplementation(() => {
      mockWindow.isVisible.mockReturnValue(false);
    });
    emitDidFinishLoad();
    await startup;

    expect(mockWindow.isVisible()).toBe(true);
    expect(mockWindow.addListener).toHaveBeenCalledWith(
      'close',
      expect.any(Function)
    );
  });

  it('honors a reset before the first tray reveal', async () => {
    (app.commandLine.hasSwitch as jest.Mock).mockReturnValue(true);
    const { select } = require('../../store');
    const saved = select.getMockImplementation()((state: unknown) => state);
    saved.rootWindowState.maximized = true;
    saved.rootWindowState.fullscreen = true;
    select.mockImplementation((selector: (state: unknown) => unknown) =>
      selector(saved)
    );
    await launch();
    saved.rootWindowState = {
      ...saved.rootWindowState,
      maximized: false,
      fullscreen: false,
    };
    const [, reveal] = mockWindow.once.mock.calls.find(
      ([event]: [string]) => event === 'show'
    );
    reveal();
    expect(mockWindow.maximize).not.toHaveBeenCalled();
    expect(mockWindow.setFullScreen).not.toHaveBeenCalled();
  });

  it('restores saved maximization only when a hidden launch is first shown', async () => {
    (app.commandLine.hasSwitch as jest.Mock).mockReturnValue(true);
    const { select } = require('../../store');
    const saved = select.getMockImplementation()((state: unknown) => state);
    saved.rootWindowState.maximized = true;
    saved.rootWindowState.fullscreen = true;
    saved.rootWindowState.minimized = true;
    select.mockImplementation((selector: (state: unknown) => unknown) =>
      selector(saved)
    );

    // Electron also shows the window when maximize() is called while hidden.
    let visible = false;
    let onShow: (() => void) | undefined;
    mockWindow.once.mockImplementation(
      (event: string, listener: () => void) => {
        if (event === 'show') onShow = listener;
      }
    );
    mockWindow.show.mockImplementation(() => {
      if (visible) return;
      visible = true;
      onShow?.();
    });
    mockWindow.maximize.mockImplementation(() => {
      if (!visible) mockWindow.show();
    });

    await launch();
    expect(mockWindow.show).not.toHaveBeenCalled();
    expect(mockWindow.setFullScreen).not.toHaveBeenCalled();
    expect(mockWindow.minimize).not.toHaveBeenCalled();
    expect(mockWindow.focus).not.toHaveBeenCalled();

    mockWindow.show();
    expect(mockWindow.maximize).toHaveBeenCalledTimes(1);
    expect(mockWindow.setFullScreen).toHaveBeenCalledWith(true);
    expect(mockWindow.minimize).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'publishes the correct window state during hidden startup (%s)',
    async (hiddenStartup) => {
      jest.useFakeTimers();
      try {
        const { select, dispatchLocal } = require('../../store');
        const saved = select.getMockImplementation()((state: unknown) => state);
        saved.isRootWindowInHiddenStartup = hiddenStartup;
        saved.rootWindowState.maximized = true;
        saved.rootWindowState.fullscreen = true;
        saved.rootWindowState.normal = false;
        select.mockImplementation((selector: (state: unknown) => unknown) =>
          selector(saved)
        );
        const bounds = { x: 120, y: 130, width: 1024, height: 720 };
        mockWindow.isFocused = jest.fn(() => false);
        mockWindow.isMaximized = jest.fn(() => false);
        mockWindow.isFullScreen = jest.fn(() => false);
        mockWindow.isNormal = jest.fn(() => true);
        mockWindow.getNormalBounds = jest.fn(() => bounds);

        rootWindowModule.setupRootWindow();
        await jest.advanceTimersByTimeAsync(1000);

        expect(dispatchLocal).toHaveBeenCalledWith({
          type: ROOT_WINDOW_STATE_CHANGED,
          payload: {
            focused: false,
            visible: false,
            maximized: hiddenStartup,
            minimized: false,
            fullscreen: hiddenStartup,
            normal: !hiddenStartup,
            bounds,
          },
        });
      } finally {
        jest.useRealTimers();
      }
    }
  );

  it('opens normally with --start-hidden when the tray is disabled', async () => {
    (app.commandLine.hasSwitch as jest.Mock).mockReturnValue(true);
    const { select } = require('../../store');
    const previous = select.getMockImplementation();
    select.mockImplementation((selector: (state: unknown) => unknown) =>
      selector({
        ...previous((state: unknown) => state),
        isTrayIconEnabled: false,
      })
    );
    await launch();
    expect(mockWindow.show).toHaveBeenCalled();
    expect(mockWindow.hide).not.toHaveBeenCalled();
    expect(mockWindow.once).toHaveBeenCalledWith(
      'ready-to-show',
      expect.any(Function)
    );
    expect(mockWindow.webContents.once).toHaveBeenCalledWith(
      'did-finish-load',
      expect.any(Function)
    );
  });
});

describe('isInsideSomeScreen', () => {
  const { isInsideSomeScreen } = require('./rootWindow');

  const setDisplays = (
    displays: {
      bounds: { x: number; y: number; width: number; height: number };
    }[]
  ) => (screen.getAllDisplays as jest.Mock).mockReturnValue(displays);

  it('returns true when the window is fully inside a display', () => {
    setDisplays([{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]);
    expect(
      isInsideSomeScreen({ x: 100, y: 100, width: 800, height: 600 })
    ).toBe(true);
  });

  it('returns true when the window is only partially visible at a screen edge', () => {
    setDisplays([{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]);
    expect(
      isInsideSomeScreen({ x: 1800, y: 1000, width: 800, height: 600 })
    ).toBe(true);
  });

  it('returns true when the window spans two displays', () => {
    setDisplays([
      { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      { bounds: { x: 1920, y: 0, width: 1920, height: 1080 } },
    ]);
    expect(
      isInsideSomeScreen({ x: 1800, y: 100, width: 400, height: 600 })
    ).toBe(true);
  });

  it('returns false when the window is entirely off every display', () => {
    setDisplays([{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]);
    expect(
      isInsideSomeScreen({ x: 3000, y: 2000, width: 800, height: 600 })
    ).toBe(false);
  });
});

describe('getRootWindowAppearanceOptions', () => {
  const { getRootWindowAppearanceOptions } = require('./rootWindow');

  it('keeps the default macOS window opaque', () => {
    expect(
      getRootWindowAppearanceOptions({
        platform: 'darwin',
        isTransparentWindowEnabled: false,
        shouldUseDarkColors: true,
      })
    ).toEqual({ backgroundColor: '#2f343d' });
  });

  it('enables macOS vibrancy only when transparency is enabled', () => {
    expect(
      getRootWindowAppearanceOptions({
        platform: 'darwin',
        isTransparentWindowEnabled: true,
        shouldUseDarkColors: false,
      })
    ).toEqual({
      transparent: true,
      backgroundColor: '#00000000',
      vibrancy: 'sidebar',
      visualEffectState: 'active',
    });
  });

  it('preserves transparent client chrome on Linux', () => {
    expect(
      getRootWindowAppearanceOptions({
        platform: 'linux',
        isTransparentWindowEnabled: false,
        shouldUseDarkColors: false,
      })
    ).toEqual({
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: true,
    });
  });
});
