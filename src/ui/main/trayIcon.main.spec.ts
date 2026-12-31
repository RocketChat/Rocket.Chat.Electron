export {};

const select = jest.fn();
const dispatch = jest.fn();
const watchCallbacks = new Map<unknown, Function>();
const getCurrentRootWindow = jest.fn();
const getTrayIconPath = jest.fn((..._args: any[]) => '/icon.png');
const getAppIconPath = jest.fn((..._args: any[]) => '/app.png');

const trayMethods = {
  addListener: jest.fn(),
  setImage: jest.fn(),
  setTitle: jest.fn(),
  setToolTip: jest.fn(),
  setContextMenu: jest.fn(),
  displayBalloon: jest.fn(),
  destroy: jest.fn(),
  popUpContextMenu: jest.fn(),
};

jest.mock('electron', () => ({
  app: {
    name: 'Rocket.Chat',
    quit: jest.fn(),
  },
  Menu: {
    buildFromTemplate: jest.fn((template) => template),
  },
  nativeImage: {
    createEmpty: jest.fn(() => ({})),
    createFromPath: jest.fn(() => ({})),
  },
  Tray: jest.fn(() => trayMethods),
  webContents: {
    fromId: jest.fn(() => undefined),
  },
}));

jest.mock('i18next', () => ({
  t: (key: string) => key,
}));

jest.mock('../../store', () => {
  class Service {
    protected watch(selector: unknown, cb: Function) {
      watchCallbacks.set(selector, cb);
      // immediately invoke with a default to mirror store watch first-fire
      try {
        cb(true);
      } catch {
        // ignore
      }
    }

    protected initialize(): void {}

    setUp() {
      this.initialize();
    }

    protected destroy(): void {}
  }
  return {
    Service,
    select: (...args: unknown[]) => select(...args),
    dispatch: (...args: unknown[]) => dispatch(...args),
    watch: jest.fn((selector: unknown, cb: Function) => {
      watchCallbacks.set(selector, cb);
      return jest.fn();
    }),
  };
});

jest.mock('../selectors', () => ({
  selectGlobalBadge: (state: any) => state.globalBadge,
  selectActiveServerPresence: (state: any) =>
    state.activeServerPresence ?? { hasServers: false },
  selectIsTrayIconUnreadCounterEnabled: (state: any) =>
    state.isTrayIconUnreadCounterEnabled ?? false,
  selectIsMenuBarUnreadCountEnabled: (state: any) =>
    state.isMenuBarUnreadCountEnabled ?? true,
}));

jest.mock('./icons', () => ({
  getTrayIconPath: (...args: any[]) => getTrayIconPath(...args),
  getAppIconPath: (...args: any[]) => getAppIconPath(...args),
  getPresenceMenuIconPath: (presence: string) => `/presence/${presence}.png`,
}));

jest.mock('./rootWindow', () => ({
  getCurrentRootWindow: () => getCurrentRootWindow(),
}));

jest.mock('./macOSTrayGlyph', () => ({
  applyMacOSMenuBarGlyphAppearance: jest.fn((image: unknown) => image),
}));

describe('ui/main/trayIcon', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    watchCallbacks.clear();
    getCurrentRootWindow.mockReturnValue({
      isVisible: () => true,
      show: jest.fn(),
      hide: jest.fn(),
    });
    select.mockImplementation((selector: any) => {
      if (typeof selector === 'function') {
        return selector({
          rootWindowState: { visible: true },
          hasHideOnTrayNotificationShown: false,
          globalBadge: 3,
          activeServerPresence: { hasServers: false },
        });
      }
      return undefined;
    });
    jest.resetModules();
  });

  it('exports a tray icon service', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const service = require('./trayIcon').default;
    expect(service).toBeDefined();
    expect(typeof service.setUp).toBe('function');
  });

  it('creates tray when enabled via initialize watch', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { Tray } = require('electron');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const service = require('./trayIcon').default;
    service.setUp();
    // Allow manageTrayIcon promise to resolve
    await new Promise((r) => setTimeout(r, 20));
    expect(Tray).toHaveBeenCalled();
    expect(trayMethods.setImage).toHaveBeenCalled();
  });

  describe('disconnected icon wiring', () => {
    const triggerActiveServerPresence = (activeServerPresence: any) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectActiveServerPresence } = require('../selectors');
      const cb = watchCallbacks.get(selectActiveServerPresence);
      cb?.(activeServerPresence);
    };

    beforeEach(() => {
      select.mockImplementation((selector: any) => {
        if (typeof selector === 'function') {
          return selector({
            rootWindowState: { visible: true },
            hasHideOnTrayNotificationShown: false,
            globalBadge: undefined,
            activeServerPresence: { hasServers: false },
          });
        }
        return undefined;
      });
    });

    const setUpService = async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));
      getTrayIconPath.mockClear();
    };

    it('requests the disconnected icon when connection is disconnected', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        presence: 'online',
        connection: 'disconnected',
        loggedIn: true,
        supported: true,
      });

      expect(getTrayIconPath).toHaveBeenCalledWith(
        expect.objectContaining({ disconnected: true })
      );
    });

    it('requests the disconnected icon when connection is connecting', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        presence: 'online',
        connection: 'connecting',
        loggedIn: true,
        supported: true,
      });

      expect(getTrayIconPath).toHaveBeenCalledWith(
        expect.objectContaining({ disconnected: true })
      );
    });

    it('does not request the disconnected icon when connection is unknown (fresh boot)', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        presence: 'online',
        connection: undefined,
        loggedIn: true,
        supported: true,
      });

      expect(getTrayIconPath).toHaveBeenCalledWith(
        expect.objectContaining({ disconnected: false })
      );
    });

    it('does not request the disconnected icon when unsupported, even if disconnected', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        presence: 'online',
        connection: 'disconnected',
        loggedIn: true,
        supported: false,
      });

      expect(getTrayIconPath).toHaveBeenCalledWith(
        expect.objectContaining({ disconnected: false, presence: undefined })
      );
    });

    it('does not request the disconnected icon when there is no active server url', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: false,
        connection: 'disconnected',
      });

      expect(getTrayIconPath).toHaveBeenCalledWith(
        expect.objectContaining({ disconnected: false })
      );
    });

    it('does not request the disconnected icon when logged out, even if disconnected', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        connection: 'disconnected',
        loggedIn: false,
        supported: true,
      });

      expect(getTrayIconPath).toHaveBeenCalledWith(
        expect.objectContaining({ disconnected: false })
      );
    });

    it('reverts to the last known presence icon once the connection is restored', async () => {
      await setUpService();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        presence: 'online',
        connection: 'disconnected',
        loggedIn: true,
        supported: true,
      });

      expect(getTrayIconPath).toHaveBeenLastCalledWith(
        expect.objectContaining({ disconnected: true })
      );

      getTrayIconPath.mockClear();

      triggerActiveServerPresence({
        hasServers: true,
        url: 'https://server.test',
        presence: 'online',
        connection: 'connected',
        loggedIn: true,
        supported: true,
      });

      expect(getTrayIconPath).toHaveBeenLastCalledWith(
        expect.objectContaining({ disconnected: false, presence: 'online' })
      );
    });
  });

  describe('unread counter setting wiring', () => {
    const state = {
      rootWindowState: { visible: true },
      hasHideOnTrayNotificationShown: false,
      globalBadge: 4,
      isTrayIconUnreadCounterEnabled: false,
      activeServerPresence: {
        hasServers: true,
        url: 'https://server.test',
        presence: 'busy',
        connection: 'connected',
        loggedIn: true,
        supported: true,
      },
    };

    beforeEach(() => {
      select.mockImplementation((selector: any) =>
        typeof selector === 'function' ? selector(state) : undefined
      );
    });

    const setUpService = async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));
      getTrayIconPath.mockClear();
      trayMethods.setImage.mockClear();
    };

    it('re-renders the icon with the counter as soon as the setting turns on', async () => {
      await setUpService();

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectIsTrayIconUnreadCounterEnabled } = require('../selectors');
      watchCallbacks.get(selectIsTrayIconUnreadCounterEnabled)?.(true);

      expect(trayMethods.setImage).toHaveBeenCalledTimes(1);
      expect(getTrayIconPath).toHaveBeenLastCalledWith(
        expect.objectContaining({
          badge: 4,
          presence: 'busy',
          showUnreadCounter: true,
        })
      );
    });

    it('passes the current setting when the badge changes', async () => {
      await setUpService();

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectGlobalBadge } = require('../selectors');
      watchCallbacks.get(selectGlobalBadge)?.(4);

      expect(getTrayIconPath).toHaveBeenLastCalledWith(
        expect.objectContaining({ badge: 4, showUnreadCounter: false })
      );
    });
  });

  describe('menu bar unread count setting wiring', () => {
    const state = {
      rootWindowState: { visible: true },
      hasHideOnTrayNotificationShown: false,
      globalBadge: 7,
      isMenuBarUnreadCountEnabled: true,
      activeServerPresence: { hasServers: false },
    };

    beforeEach(() => {
      select.mockImplementation((selector: any) =>
        typeof selector === 'function' ? selector(state) : undefined
      );
    });

    const setUpService = async () => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));
      trayMethods.setTitle.mockClear();
    };

    it('shows the count in the title when enabled', async () => {
      await setUpService();

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectGlobalBadge } = require('../selectors');
      watchCallbacks.get(selectGlobalBadge)?.(7);

      expect(trayMethods.setTitle).toHaveBeenLastCalledWith('7');
    });

    it('clears the title as soon as the setting turns off', async () => {
      await setUpService();

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectIsMenuBarUnreadCountEnabled } = require('../selectors');
      watchCallbacks.get(selectIsMenuBarUnreadCountEnabled)?.(false);

      expect(trayMethods.setTitle).toHaveBeenLastCalledWith('');
    });

    it('restores the count when the setting turns back on', async () => {
      await setUpService();

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectIsMenuBarUnreadCountEnabled } = require('../selectors');
      watchCallbacks.get(selectIsMenuBarUnreadCountEnabled)?.(true);

      expect(trayMethods.setTitle).toHaveBeenLastCalledWith('7');
    });
  });

  describe('status change request', () => {
    const checkedLabels = (template: any[]) =>
      template[0].submenu
        .filter((item: any) => item.checked)
        .map((item: any) => item.label);

    it('builds the menu from the store again after a click, so a refused change does not keep the check', async () => {
      const activeServerPresence = {
        hasServers: true,
        url: 'https://server.test',
        presence: 'away',
        connection: 'connected',
        loggedIn: true,
        supported: true,
      };
      select.mockImplementation((selector: any) =>
        typeof selector === 'function'
          ? selector({
              rootWindowState: { visible: true },
              hasHideOnTrayNotificationShown: false,
              globalBadge: undefined,
              activeServerPresence,
              servers: [],
            })
          : undefined
      );

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectActiveServerPresence } = require('../selectors');
      watchCallbacks.get(selectActiveServerPresence)?.(activeServerPresence);

      const template = trayMethods.setContextMenu.mock.lastCall?.[0];
      expect(checkedLabels(template)).toEqual(['tray.presence.away']);

      // Electron moves the radio check before it calls the click handler.
      const busy = template[0].submenu.find(
        (item: any) => item.label === 'tray.presence.busy'
      );
      template[0].submenu.forEach((item: any) => {
        item.checked = item === busy;
      });
      const menusBeforeClick = trayMethods.setContextMenu.mock.calls.length;
      busy.click();
      await new Promise((r) => setTimeout(r, 5));

      // The server refused the change, so the store still reports away.
      expect(trayMethods.setContextMenu.mock.calls.length).toBeGreaterThan(
        menusBeforeClick
      );
      expect(
        checkedLabels(trayMethods.setContextMenu.mock.lastCall?.[0])
      ).toEqual(['tray.presence.away']);
    });
  });

  describe('status expiry', () => {
    const hasExpiryLine = (template: any[]) =>
      template.some((item) => item.label === 'tray.presence.expiresAt');

    afterEach(() => {
      jest.useRealTimers();
    });

    it('rebuilds the menu without the end time when the status expires', async () => {
      const expiresAt = new Date(Date.now() + 60 * 1000).toISOString();
      const activeServerPresence = {
        hasServers: true,
        url: 'https://server.test',
        presence: 'busy',
        statusText: 'In a meeting',
        statusExpiresAt: expiresAt,
        connection: 'connected',
        loggedIn: true,
        supported: true,
      };
      select.mockImplementation((selector: any) =>
        typeof selector === 'function'
          ? selector({
              rootWindowState: { visible: true },
              hasHideOnTrayNotificationShown: false,
              globalBadge: undefined,
              activeServerPresence,
            })
          : undefined
      );

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));

      jest.useFakeTimers({ now: Date.now() });
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectActiveServerPresence } = require('../selectors');
      watchCallbacks.get(selectActiveServerPresence)?.(activeServerPresence);

      expect(hasExpiryLine(trayMethods.setContextMenu.mock.lastCall?.[0])).toBe(
        true
      );

      jest.advanceTimersByTime(61 * 1000);

      expect(hasExpiryLine(trayMethods.setContextMenu.mock.lastCall?.[0])).toBe(
        false
      );
    });
  });

  describe('visibility toggling', () => {
    it('toggles rapidly from live window visibility even if store state is stale', async () => {
      let visible = true;
      const mockWindow = {
        isVisible: jest.fn(() => visible),
        show: jest.fn(() => {
          visible = true;
        }),
        hide: jest.fn(() => {
          visible = false;
        }),
      };
      getCurrentRootWindow.mockReturnValue(mockWindow);

      // Keep Redux state stale (`visible: true`) throughout rapid clicks.
      select.mockImplementation((selector: any) =>
        typeof selector === 'function'
          ? selector({
              rootWindowState: { visible: true },
              hasHideOnTrayNotificationShown: false,
              globalBadge: undefined,
              activeServerPresence: { hasServers: false },
            })
          : undefined
      );

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));

      const clickHandler = trayMethods.addListener.mock.calls.find(
        ([event]) => event === 'click'
      )?.[1];
      const balloonClickHandler = trayMethods.addListener.mock.calls.find(
        ([event]) => event === 'balloon-click'
      )?.[1];

      if (clickHandler) {
        clickHandler();
        clickHandler();
        clickHandler();

        expect(mockWindow.hide).toHaveBeenCalledTimes(2);
        expect(mockWindow.show).toHaveBeenCalledTimes(1);
        expect(visible).toBe(false);
      } else {
        // On macOS there is no left-click toggle; exercise balloon-click instead.
        balloonClickHandler();
        balloonClickHandler();

        expect(mockWindow.hide).toHaveBeenCalledTimes(1);
        expect(mockWindow.show).toHaveBeenCalledTimes(1);
      }
    });

    it('toggles from the tray menu Hide/Show item using live window visibility', async () => {
      let visible = false;
      const mockWindow = {
        isVisible: jest.fn(() => visible),
        show: jest.fn(() => {
          visible = true;
        }),
        hide: jest.fn(() => {
          visible = false;
        }),
      };
      getCurrentRootWindow.mockReturnValue(mockWindow);

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const service = require('./trayIcon').default;
      service.setUp();
      await new Promise((r) => setTimeout(r, 20));

      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { selectActiveServerPresence } = require('../selectors');
      watchCallbacks.get(selectActiveServerPresence)?.({ hasServers: false });

      const template = trayMethods.setContextMenu.mock.lastCall?.[0];
      const toggleItem = template.find(
        (item: any) =>
          item.label === 'tray.menu.hide' || item.label === 'tray.menu.show'
      );

      toggleItem.click();
      expect(mockWindow.show).toHaveBeenCalledTimes(1);

      toggleItem.click();
      expect(mockWindow.hide).toHaveBeenCalledTimes(1);
    });
  });
});
