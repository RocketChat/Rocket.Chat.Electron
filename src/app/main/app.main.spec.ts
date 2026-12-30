import * as fs from 'fs';

import type { Session } from 'electron';
import { app } from 'electron';

import { readSetting } from '../../store/readSetting';
import { selectWebAuthnAccount } from '../../ui/main/dialogs';
import { performElectronStartup } from './app';
import { readOverriddenSettingsSync } from './overriddenSettings';

jest.mock('fs');

jest.mock('electron', () => ({
  app: {
    configureWebAuthn: jest.fn(),
    getAppPath: jest.fn(() => '/test/path'),
    on: jest.fn(),
    setAsDefaultProtocolClient: jest.fn(),
    setAppUserModelId: jest.fn(),
    commandLine: {
      appendSwitch: jest.fn(),
      getSwitchValue: jest.fn(() => ''),
      hasSwitch: jest.fn(),
    },
    disableHardwareAcceleration: jest.fn(),
    requestSingleInstanceLock: jest.fn(() => true),
    getPath: jest.fn(() => '/test/path'),
    isPackaged: false,
  },
}));

jest.mock('../../ui/main/dialogs', () => ({
  selectWebAuthnAccount: jest.fn(),
}));

jest.mock('../../store/readSetting', () => ({
  readSetting: jest.fn(() => undefined),
}));

jest.mock('./overriddenSettings', () => ({
  readOverriddenSettingsSync: jest.fn(() => ({})),
}));

jest.mock('rimraf', () => ({
  rimraf: {
    sync: jest.fn(),
  },
}));

const originalPlatform = process.platform;
const originalEnv = process.env;
const originalArgv = process.argv;
const originalConsoleLog = console.log;

describe('performElectronStartup - Platform Detection', () => {
  let appendSwitchMock: jest.Mock;
  let getSwitchValueMock: jest.Mock;
  let consoleLogMock: jest.Mock;
  let statSyncMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    appendSwitchMock = app.commandLine.appendSwitch as jest.Mock;
    getSwitchValueMock = app.commandLine.getSwitchValue as jest.Mock;
    getSwitchValueMock.mockReset();
    getSwitchValueMock.mockReturnValue('');
    consoleLogMock = jest.fn();
    console.log = consoleLogMock;

    statSyncMock = fs.statSync as jest.Mock;
    statSyncMock.mockReturnValue({ isSocket: () => true });

    Object.defineProperty(process, 'platform', {
      value: 'linux',
      writable: true,
      configurable: true,
    });
    process.env = { ...originalEnv };
    process.argv = ['node', 'script.js'];

    delete process.env.XDG_SESSION_TYPE;
    delete process.env.WAYLAND_DISPLAY;
    delete process.env.DISPLAY;
    process.env.XDG_RUNTIME_DIR = '/run/user/1000';
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      writable: true,
      configurable: true,
    });
    process.env = originalEnv;
    process.argv = originalArgv;
    console.log = originalConsoleLog;
  });

  it.each([
    ['darwin', true, true, true],
    ['darwin', true, false, false],
    ['darwin', false, true, false],
    ['win32', true, false, false],
    ['linux', true, false, false],
  ] as const)(
    'configures Touch ID on %s with isPackaged=%s and mas=%s',
    (platform, packaged, mas, enabled) => {
      Object.defineProperty(process, 'platform', { value: platform });
      const originalMas = Object.getOwnPropertyDescriptor(process, 'mas');
      const originalPackaged = app.isPackaged;
      try {
        Object.defineProperty(process, 'mas', {
          configurable: true,
          value: mas,
        });
        Object.defineProperty(app, 'isPackaged', { value: packaged });
        performElectronStartup();

        if (!enabled) {
          expect(app.configureWebAuthn).not.toHaveBeenCalled();
          expect(app.on).not.toHaveBeenCalledWith(
            'session-created',
            expect.anything()
          );
          return;
        }

        expect(app.configureWebAuthn).toHaveBeenCalledWith({
          touchID: { keychainAccessGroup: 'S6UPZG7ZR3.chat.rocket.webauthn' },
        });
        expect(app.on).toHaveBeenCalledWith(
          'session-created',
          expect.any(Function)
        );
        const [, onSessionCreated] = (app.on as jest.Mock).mock.calls.find(
          ([event]) => event === 'session-created'
        )!;
        const browserSession = {
          on: jest.fn(),
          registerPreloadScript: jest.fn(),
        };
        const workspaceSession = {
          on: jest.fn(),
          registerPreloadScript: jest.fn(),
        };
        onSessionCreated(browserSession as unknown as Session);
        onSessionCreated(workspaceSession as unknown as Session);
        for (const createdSession of [browserSession, workspaceSession]) {
          expect(createdSession.registerPreloadScript).toHaveBeenCalledWith({
            type: 'frame',
            filePath: expect.stringMatching(/passkeyPreload\.js$/),
          });
          expect(createdSession.on).toHaveBeenCalledTimes(1);
          expect(createdSession.on).toHaveBeenCalledWith(
            'select-webauthn-account',
            selectWebAuthnAccount
          );
        }
      } finally {
        Object.defineProperty(app, 'isPackaged', { value: originalPackaged });
        if (originalMas) {
          Object.defineProperty(process, 'mas', originalMas);
        } else {
          Reflect.deleteProperty(process, 'mas');
        }
      }
    }
  );

  describe('Manual Override Detection', () => {
    it('should respect --ozone-platform=x11 flag', () => {
      process.argv = ['node', 'script.js', '--ozone-platform=x11'];
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);
    });

    it('should respect --ozone-platform=wayland flag', () => {
      process.argv = ['node', 'script.js', '--ozone-platform=wayland'];
      process.env.XDG_SESSION_TYPE = 'x11';

      performElectronStartup();

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);
    });

    it('should respect --ozone-platform=auto flag', () => {
      process.argv = ['node', 'script.js', '--ozone-platform=auto'];
      process.env.XDG_SESSION_TYPE = 'x11';

      performElectronStartup();

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);
    });

    it('should not override when manual flag is present', () => {
      process.argv = ['node', 'script.js', '--ozone-platform=x11'];
      delete process.env.XDG_SESSION_TYPE;
      delete process.env.WAYLAND_DISPLAY;

      performElectronStartup();

      const waylandLogs = consoleLogMock.mock.calls.filter((call) =>
        call[0]?.includes('Wayland')
      );
      const x11Logs = consoleLogMock.mock.calls.filter((call) =>
        call[0]?.includes('X11')
      );
      expect(waylandLogs).toHaveLength(0);
      expect(x11Logs).toHaveLength(0);
    });

    // Note: ELECTRON_OZONE_PLATFORM_HINT tests removed - env var deprecated in Electron 38
  });

  describe('Wayland Detection', () => {
    it('should use Wayland when XDG_SESSION_TYPE=wayland AND WAYLAND_DISPLAY is set', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);

      const waylandLog = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Using Wayland platform')
      );
      expect(waylandLog).toBeDefined();
      expect(JSON.parse(waylandLog[1])).toEqual({
        sessionType: 'wayland',
        waylandDisplay: 'wayland-0',
      });
    });

    it('should force X11 when XDG_SESSION_TYPE=wayland but WAYLAND_DISPLAY is unset', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      delete process.env.WAYLAND_DISPLAY;

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('no-wayland-display');
      expect(logData.sessionType).toBe('wayland');
      expect(logData.waylandDisplay).toBe('unset');
    });

    it('should force X11 when XDG_SESSION_TYPE=wayland but WAYLAND_DISPLAY is empty string', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = '';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('no-wayland-display');
    });

    it('should force X11 when XDG_SESSION_TYPE=wayland but WAYLAND_DISPLAY is whitespace only', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = '   ';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('no-wayland-display');
    });

    it('should force X11 when Wayland socket does not exist', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';
      statSyncMock.mockImplementation(() => {
        throw new Error('ENOENT');
      });

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('socket-not-found');
    });

    it('should force X11 when path exists but is not a socket', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';
      statSyncMock.mockReturnValue({ isSocket: () => false });

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('socket-not-found');
    });
  });

  describe('X11 Detection', () => {
    it('should force X11 when XDG_SESSION_TYPE=x11', () => {
      process.env.XDG_SESSION_TYPE = 'x11';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('x11-session');
      expect(logData.sessionType).toBe('x11');
    });

    it('should force X11 when XDG_SESSION_TYPE is unset', () => {
      delete process.env.XDG_SESSION_TYPE;

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('no-session-type');
      expect(logData.sessionType).toBe('unset');
    });

    it('should force X11 when XDG_SESSION_TYPE is empty string', () => {
      process.env.XDG_SESSION_TYPE = '';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('no-session-type');
    });
  });

  describe('Invalid Session Type Handling', () => {
    it('should force X11 when XDG_SESSION_TYPE=tty', () => {
      process.env.XDG_SESSION_TYPE = 'tty';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('invalid-session-type');
      expect(logData.sessionType).toBe('tty');
    });

    it('should force X11 when XDG_SESSION_TYPE=mir', () => {
      process.env.XDG_SESSION_TYPE = 'mir';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('invalid-session-type');
    });

    it('should force X11 for any invalid session type', () => {
      process.env.XDG_SESSION_TYPE = 'unknown';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.reason).toBe('invalid-session-type');
      expect(logData.sessionType).toBe('unknown');
    });
  });

  describe('Normalization', () => {
    it('should trim whitespace from XDG_SESSION_TYPE', () => {
      process.env.XDG_SESSION_TYPE = '  wayland  ';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      const waylandLog = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Using Wayland platform')
      );
      expect(waylandLog).toBeDefined();
      const logData = JSON.parse(waylandLog[1]);
      expect(logData.sessionType).toBe('wayland');
    });

    it('should trim whitespace from WAYLAND_DISPLAY', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = '  wayland-0  ';

      performElectronStartup();

      const waylandLog = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Using Wayland platform')
      );
      expect(waylandLog).toBeDefined();
      const logData = JSON.parse(waylandLog[1]);
      expect(logData.waylandDisplay).toBe('wayland-0');
    });

    it('should handle XDG_SESSION_TYPE with leading/trailing spaces', () => {
      process.env.XDG_SESSION_TYPE = ' x11 ';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      const logData = JSON.parse(x11Log[1]);
      expect(logData.sessionType).toBe('x11');
    });

    it('should handle WAYLAND_DISPLAY with leading/trailing spaces', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = ' wayland-0 ';

      performElectronStartup();

      const waylandLog = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Using Wayland platform')
      );
      expect(waylandLog).toBeDefined();
      const logData = JSON.parse(waylandLog[1]);
      expect(logData.waylandDisplay).toBe('wayland-0');
    });
  });

  describe('Logging', () => {
    it('should log messages with valid JSON structure', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      const waylandLog = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Using Wayland platform')
      );
      expect(waylandLog).toBeDefined();
      expect(waylandLog).toHaveLength(2);
      expect(typeof waylandLog[0]).toBe('string');
      const logData = JSON.parse(waylandLog[1]);
      expect(logData).toHaveProperty('sessionType');
      expect(logData).toHaveProperty('waylandDisplay');
    });

    it('should log X11 messages with reason code in JSON', () => {
      process.env.XDG_SESSION_TYPE = 'x11';

      performElectronStartup();

      const x11Log = consoleLogMock.mock.calls.find((call) =>
        call[0]?.includes('Forcing X11 platform')
      );
      expect(x11Log).toBeDefined();
      expect(x11Log).toHaveLength(2);
      expect(typeof x11Log[0]).toBe('string');
      const logData = JSON.parse(x11Log[1]);
      expect(logData).toHaveProperty('reason');
      expect(logData).toHaveProperty('sessionType');
    });
  });

  describe('Platform-Specific Behavior', () => {
    it('should only run detection on Linux platform', () => {
      Object.defineProperty(process, 'platform', {
        value: 'darwin',
        writable: true,
        configurable: true,
      });
      process.env.XDG_SESSION_TYPE = 'x11';

      performElectronStartup();

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);
    });

    it('should not affect non-Linux platforms', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);
    });
  });

  describe('Telephony scheme gating', () => {
    it('registers rocketchat at startup', () => {
      performElectronStartup();

      expect(app.setAsDefaultProtocolClient).toHaveBeenCalledWith('rocketchat');
    });

    it('does NOT register tel at startup', () => {
      performElectronStartup();

      expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalledWith('tel');
    });

    it('does NOT register callto at startup', () => {
      performElectronStartup();

      expect(app.setAsDefaultProtocolClient).not.toHaveBeenCalledWith('callto');
    });
  });

  describe('Integration', () => {
    it('should work correctly with PipeWire feature enabled', () => {
      process.env.XDG_SESSION_TYPE = 'x11';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'enable-features',
        'WebRTCPipeWireCapturer'
      );
      expect(appendSwitchMock).toHaveBeenCalledWith('ozone-platform', 'x11');
    });

    it('should not interfere with other command line switches', () => {
      process.env.XDG_SESSION_TYPE = 'wayland';
      process.env.WAYLAND_DISPLAY = 'wayland-0';

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'autoplay-policy',
        'no-user-gesture-required'
      );
      expect(appendSwitchMock).toHaveBeenCalledWith(
        'enable-features',
        'WebRTCPipeWireCapturer'
      );

      const ozonePlatformCalls = appendSwitchMock.mock.calls.filter(
        (call) => call[0] === 'ozone-platform'
      );
      expect(ozonePlatformCalls).toHaveLength(0);
    });
  });

  describe('Disabled Chromium Features Preservation', () => {
    it('sets default disabled features when no disable-features switch is present', () => {
      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'disable-features',
        'HardwareMediaKeyHandling,MediaSessionService'
      );
    });

    it('preserves user-supplied AudioServiceSandbox alongside default disabled features', () => {
      getSwitchValueMock.mockReturnValue('AudioServiceSandbox');

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'disable-features',
        'HardwareMediaKeyHandling,MediaSessionService,AudioServiceSandbox'
      );
    });

    it('trims whitespace, removes empty entries, and preserves multiple user entries in order', () => {
      getSwitchValueMock.mockReturnValue(
        ' AudioServiceSandbox , , WebRtcHideLocalIpsWithMdns , '
      );

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'disable-features',
        'HardwareMediaKeyHandling,MediaSessionService,AudioServiceSandbox,WebRtcHideLocalIpsWithMdns'
      );
    });

    it('deduplicates repeated entries and entries already in default disabled features', () => {
      getSwitchValueMock.mockReturnValue(
        'AudioServiceSandbox,HardwareMediaKeyHandling,AudioServiceSandbox,MediaSessionService'
      );

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'disable-features',
        'HardwareMediaKeyHandling,MediaSessionService,AudioServiceSandbox'
      );
    });

    it('preserves user-supplied AudioServiceSandbox when Windows RDP disables WGC features', () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });
      process.env.SESSIONNAME = 'RDP-Tcp#0';
      getSwitchValueMock.mockReturnValue('AudioServiceSandbox');

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'disable-features',
        'HardwareMediaKeyHandling,MediaSessionService,WebRtcAllowWgcDesktopCapturer,WebRtcAllowWgcScreenCapturer,AudioServiceSandbox'
      );
    });
  });

  describe('Enabled Chromium Features Preservation on Linux', () => {
    it('sets default enabled features on Linux when no enable-features switch is present', () => {
      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'enable-features',
        'WebRTCPipeWireCapturer'
      );
    });

    it('preserves user-supplied enable-features entries alongside WebRTCPipeWireCapturer', () => {
      getSwitchValueMock.mockImplementation((switchName: string) =>
        switchName === 'enable-features' ? 'VaapiVideoDecodeLinuxGL' : ''
      );

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'enable-features',
        'WebRTCPipeWireCapturer,VaapiVideoDecodeLinuxGL'
      );
    });

    it('trims whitespace, removes empty entries, and deduplicates enable-features entries', () => {
      getSwitchValueMock.mockImplementation((switchName: string) =>
        switchName === 'enable-features'
          ? ' VaapiVideoDecodeLinuxGL , , WebRTCPipeWireCapturer , VaapiVideoDecodeLinuxGL '
          : ''
      );

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'enable-features',
        'WebRTCPipeWireCapturer,VaapiVideoDecodeLinuxGL'
      );
    });

    it('preserves user-supplied enable-features and disable-features switches independently on Linux', () => {
      getSwitchValueMock.mockImplementation((switchName: string) => {
        if (switchName === 'enable-features') {
          return 'VaapiVideoDecodeLinuxGL';
        }
        if (switchName === 'disable-features') {
          return 'AudioServiceSandbox';
        }
        return '';
      });

      performElectronStartup();

      expect(appendSwitchMock).toHaveBeenCalledWith(
        'disable-features',
        'HardwareMediaKeyHandling,MediaSessionService,AudioServiceSandbox'
      );
      expect(appendSwitchMock).toHaveBeenCalledWith(
        'enable-features',
        'WebRTCPipeWireCapturer,VaapiVideoDecodeLinuxGL'
      );
    });
  });
});

describe('performElectronStartup - hardware acceleration', () => {
  const readSettingMock = readSetting as jest.Mock;
  const readOverriddenSettingsSyncMock =
    readOverriddenSettingsSync as jest.Mock;
  const disableHardwareAccelerationMock =
    app.disableHardwareAcceleration as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    console.log = jest.fn();
    process.argv = ['node', 'script.js'];
    (fs.statSync as jest.Mock).mockReturnValue({ isSocket: () => true });
  });

  afterEach(() => {
    readSettingMock.mockImplementation(() => undefined);
    readOverriddenSettingsSyncMock.mockImplementation(() => ({}));
    process.argv = originalArgv;
    console.log = originalConsoleLog;
  });

  const withSettings = (
    persisted: boolean | undefined,
    overridden: Record<string, unknown>
  ) => {
    readSettingMock.mockImplementation((key: string) =>
      key === 'isHardwareAccelerationEnabled' ? persisted : undefined
    );
    readOverriddenSettingsSyncMock.mockImplementation(() => overridden);
  };

  it('turns it off at launch when the administrator sets it to false', () => {
    withSettings(true, { isHardwareAccelerationEnabled: false });

    performElectronStartup();

    expect(disableHardwareAccelerationMock).toHaveBeenCalledTimes(1);
  });

  it('keeps it on when the administrator sets it to true', () => {
    withSettings(false, { isHardwareAccelerationEnabled: true });

    performElectronStartup();

    expect(disableHardwareAccelerationMock).not.toHaveBeenCalled();
  });

  it('uses the stored setting when no administrator value exists', () => {
    withSettings(false, {});

    performElectronStartup();

    expect(disableHardwareAccelerationMock).toHaveBeenCalledTimes(1);
  });
});
