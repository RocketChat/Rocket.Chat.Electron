import { spawn } from 'child_process';
import * as fs from 'fs';
import { join } from 'path';

import { app, session, BrowserWindow } from 'electron';
import { rimraf } from 'rimraf';

// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore:next-line
// eslint-disable-next-line import/order, @typescript-eslint/no-unused-vars
import electronBuilderJson from '../../../electron-builder.json';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore:next-line
// eslint-disable-next-line import/order, @typescript-eslint/no-unused-vars
import packageJson from '../../../package.json';
import { JITSI_SERVER_CAPTURE_SCREEN_PERMISSIONS_CLEARED } from '../../jitsi/actions';
import { dispatch, listen } from '../../store';
import { readSetting } from '../../store/readSetting';
import {
  SETTINGS_CLEAR_PERMITTED_SCREEN_CAPTURE_PERMISSIONS,
  SETTINGS_NTLM_CREDENTIALS_CHANGED,
  SETTINGS_SET_HARDWARE_ACCELERATION_OPT_IN_CHANGED,
  SETTINGS_SET_IS_VIDEO_CALL_SCREEN_CAPTURE_FALLBACK_ENABLED_CHANGED,
} from '../../ui/actions';
import {
  askForClearScreenCapturePermission,
  selectWebAuthnAccount,
} from '../../ui/main/dialogs';
import { getRootWindow } from '../../ui/main/rootWindow';
import { preloadBrowsersList } from '../../utils/browserLauncher';
import {
  APP_ALLOWED_NTLM_CREDENTIALS_DOMAINS_SET,
  APP_MAIN_WINDOW_TITLE_SET,
  APP_PATH_SET,
  APP_VERSION_SET,
  APP_SCREEN_CAPTURE_FALLBACK_FORCED_SET,
} from '../actions';
import { readOverriddenSettingsSync } from './overriddenSettings';

export const packageJsonInformation = {
  productName: packageJson.productName,
  goUrlShortener: packageJson.goUrlShortener,
};

export const electronBuilderJsonInformation = {
  appId: electronBuilderJson.appId,
  protocol: (electronBuilderJson.protocols as Array<{ schemes: string[] }>)[0]
    .schemes[0],
  protocols: (
    electronBuilderJson.protocols as Array<{ schemes: string[] }>
  ).flatMap((p) => p.schemes),
};

export const TELEPHONY_SCHEMES = ['tel', 'callto'] as const;

let isScreenCaptureFallbackForced = false;

const EXIT_WAIT_TICKS = 100;
const EXIT_WAIT_TICK_SECONDS = 0.1;
// Waits for the process id in $0 to exit, then runs "$@", so that the new
// instance gets the single-instance lock.
const RELAUNCH_AFTER_EXIT_SCRIPT = `i=0; while [ "$i" -lt ${EXIT_WAIT_TICKS} ] && kill -0 "$0" 2>/dev/null; do sleep ${EXIT_WAIT_TICK_SECONDS}; i=$((i+1)); done; exec "$@"`;

let saveSettingsBeforeRelaunch: (() => void) | undefined;

/**
 * Registers the save that a relaunch runs first, because `app.exit()` skips
 * `before-quit` and would drop a setting change that is not on disk yet. Only
 * the settings persistence registers it, after it loads the saved values, so
 * a relaunch at startup cannot replace them with defaults.
 */
export const setSaveSettingsBeforeRelaunch = (save: () => void): void => {
  saveSettingsBeforeRelaunch = save;
};

export const relaunchApp = (...args: string[]): void => {
  saveSettingsBeforeRelaunch?.();

  const command = process.argv.slice(1, app.isPackaged ? 1 : 2);

  // Electron starts its relaunch helper with PR_SET_NO_NEW_PRIVS, and the new
  // process inherits it. The setuid chrome-sandbox then cannot start the
  // zygote, and the new process aborts at startup. A detached shell does not
  // set that bit. An AppImage must start again from its image file.
  // https://github.com/electron/electron/blob/v43.9.2/shell/browser/relauncher.cc#L113-L117
  if (process.platform === 'linux') {
    const executable = process.env.APPIMAGE || process.execPath;
    const executableArgs = process.env.APPIMAGE ? args : [...command, ...args];
    console.log('Relaunching:', { executable, args: executableArgs });

    spawn(
      '/bin/sh',
      [
        '-c',
        RELAUNCH_AFTER_EXIT_SCRIPT,
        String(process.pid),
        executable,
        ...executableArgs,
      ],
      { detached: true, stdio: 'ignore' }
    ).unref();

    app.exit();
    return;
  }

  app.relaunch({ args: [...command, ...args] });
  app.exit();
};

const appendMergedFeatureSwitch = (
  switchName: 'disable-features' | 'enable-features',
  features: readonly string[]
): void => {
  const existingFeatures = app.commandLine
    .getSwitchValue(switchName)
    .split(',')
    .map((feature) => feature.trim())
    .filter(Boolean);
  const mergedFeatures = Array.from(
    new Set([...features, ...existingFeatures])
  );

  app.commandLine.appendSwitch(switchName, mergedFeatures.join(','));
};

export const performElectronStartup = (): void => {
  for (const scheme of electronBuilderJsonInformation.protocols) {
    if ((TELEPHONY_SCHEMES as readonly string[]).includes(scheme)) {
      continue;
    }
    app.setAsDefaultProtocolClient(scheme);
  }
  app.setAppUserModelId(electronBuilderJsonInformation.appId);

  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

  const disabledChromiumFeatures = [
    'HardwareMediaKeyHandling',
    'MediaSessionService',
  ];

  if (process.platform === 'darwin' && process.mas) {
    app.commandLine.appendSwitch('disable-accelerated-video-decode');
  }

  const args = process.argv.slice(app.isPackaged ? 1 : 2);

  if (args.includes('--reset-app-data')) {
    rimraf.sync(app.getPath('userData'));
    relaunchApp();
    return;
  }

  const canStart = process.mas || app.requestSingleInstanceLock();

  if (!canStart) {
    app.exit();
    return;
  }

  // The Keychain group is authorized by the App Store distribution profile.
  if (process.platform === 'darwin' && app.isPackaged && process.mas) {
    app.configureWebAuthn({
      touchID: { keychainAccessGroup: 'S6UPZG7ZR3.chat.rocket.webauthn' },
    });
    app.on('session-created', (createdSession) => {
      createdSession.registerPreloadScript({
        type: 'frame',
        filePath: join(app.getAppPath(), 'app/passkeyPreload.js'),
      });
      createdSession.on('select-webauthn-account', selectWebAuthnAccount);
    });
  }

  // The store loads the administrator overrides after the app is ready, too
  // late for this switch, so read them here as well.
  const { isHardwareAccelerationEnabled: overriddenHardwareAcceleration } =
    readOverriddenSettingsSync();
  const isHardwareAccelerationEnabled =
    typeof overriddenHardwareAcceleration === 'boolean'
      ? overriddenHardwareAcceleration
      : readSetting('isHardwareAccelerationEnabled');
  const isScreenCaptureFallbackEnabled = readSetting(
    'isVideoCallScreenCaptureFallbackEnabled'
  );

  isScreenCaptureFallbackForced = false;

  if (
    args.includes('--disable-gpu') ||
    isHardwareAccelerationEnabled === false
  ) {
    console.log('Disabling Hardware acceleration');
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch('disable-2d-canvas-image-chromium');
    app.commandLine.appendSwitch('disable-accelerated-2d-canvas');
    app.commandLine.appendSwitch('disable-gpu');
  }

  if (process.platform === 'win32') {
    const sessionName = process.env.SESSIONNAME;
    const isRdpSession =
      typeof sessionName === 'string' && sessionName !== 'Console';

    isScreenCaptureFallbackForced = isRdpSession;

    if (isScreenCaptureFallbackEnabled || isRdpSession) {
      console.log(
        'Disabling Windows Graphics Capture for video calls',
        JSON.stringify({
          reason: isScreenCaptureFallbackEnabled
            ? 'user-setting'
            : 'rdp-session',
          sessionName,
        })
      );
      disabledChromiumFeatures.push('WebRtcAllowWgcDesktopCapturer');
      disabledChromiumFeatures.push('WebRtcAllowWgcScreenCapturer');
    }
  }

  appendMergedFeatureSwitch('disable-features', disabledChromiumFeatures);

  if (process.platform === 'linux') {
    appendMergedFeatureSwitch('enable-features', ['WebRTCPipeWireCapturer']);

    // Detect display server and force X11 if not in Wayland session.
    // Must happen BEFORE Electron auto-selects a platform to prevent segfaults
    // when Wayland is attempted but unavailable.
    // Note: ELECTRON_OZONE_PLATFORM_HINT was removed in Electron 38
    const hasOzonePlatformOverride = args.some((arg) =>
      arg.startsWith('--ozone-platform=')
    );

    if (!hasOzonePlatformOverride) {
      const sessionType = process.env.XDG_SESSION_TYPE;
      const waylandDisplay = process.env.WAYLAND_DISPLAY;

      const normalizedSessionType = sessionType?.trim() || '';
      const normalizedWaylandDisplay = waylandDisplay?.trim() || '';

      // Only use Wayland when session type is wayland AND the socket exists
      const checkWaylandSocket = (): boolean => {
        if (
          normalizedSessionType !== 'wayland' ||
          normalizedWaylandDisplay === ''
        ) {
          return false;
        }
        try {
          const runtimeDir =
            process.env.XDG_RUNTIME_DIR ||
            `/run/user/${process.getuid?.() ?? 1000}`;
          const socketPath = `${runtimeDir}/${normalizedWaylandDisplay}`;
          const stats = fs.statSync(socketPath);
          return stats.isSocket();
        } catch {
          return false;
        }
      };
      const isWaylandSession = checkWaylandSocket();

      if (isWaylandSession) {
        console.log(
          'Using Wayland platform',
          JSON.stringify({
            sessionType: normalizedSessionType,
            waylandDisplay: normalizedWaylandDisplay,
          })
        );
      } else {
        let reason: string;
        if (
          normalizedSessionType === 'wayland' &&
          normalizedWaylandDisplay !== ''
        ) {
          reason = 'socket-not-found';
        } else if (normalizedSessionType === 'wayland') {
          reason = 'no-wayland-display';
        } else if (normalizedSessionType === 'x11') {
          reason = 'x11-session';
        } else if (normalizedSessionType === '') {
          reason = 'no-session-type';
        } else {
          reason = 'invalid-session-type';
        }

        console.log(
          'Forcing X11 platform',
          JSON.stringify({
            sessionType: normalizedSessionType || 'unset',
            waylandDisplay: normalizedWaylandDisplay || 'unset',
            reason,
          })
        );
        app.commandLine.appendSwitch('ozone-platform', 'x11');
      }
    }
  }
};

export const initializeScreenCaptureFallbackState = (): void => {
  dispatch({
    type: APP_SCREEN_CAPTURE_FALLBACK_FORCED_SET,
    payload: isScreenCaptureFallbackForced,
  });
};

const relaunchWithoutGpu = (): void => {
  // Forcing X11 with no X server makes the new process exit at once. Without
  // DISPLAY, keep the current platform: Wayland renders with the GPU off.
  const platformArgs = process.env.DISPLAY ? ['--ozone-platform=x11'] : [];
  const userArgs = process.argv.slice(app.isPackaged ? 1 : 2);
  relaunchApp('--disable-gpu', ...platformArgs, ...userArgs);
};

export const setupGpuCrashHandler = (): void => {
  if (process.platform !== 'linux') {
    return;
  }

  // Startup also appends this switch when settings disable acceleration.
  // Appended Chromium switches are not reflected in process.argv.
  if (app.commandLine.hasSwitch('disable-gpu')) {
    return;
  }

  app.on('child-process-gone', (_event, details) => {
    if (details.type !== 'GPU') {
      return;
    }

    console.log('GPU process crashed, disabling GPU and relaunching');
    relaunchWithoutGpu();
  });

  app.once('gpu-info-update', () => {
    const gpuFeatures = app.getGPUFeatureStatus();
    const { gpu_compositing: gpuCompositing, webgl } = gpuFeatures;

    // Includes _software variants of disabled/unavailable
    const isGpuBroken = (status: string | undefined): boolean =>
      !status ||
      status.startsWith('disabled') ||
      status.startsWith('unavailable');

    if (isGpuBroken(gpuCompositing) || isGpuBroken(webgl)) {
      console.log(
        'GPU features unavailable, disabling GPU and relaunching',
        JSON.stringify(gpuFeatures)
      );
      relaunchWithoutGpu();
      return;
    }

    console.log('GPU features status:', JSON.stringify(gpuFeatures));
  });
};

export const setupApp = (): void => {
  // The About menu item shows the system panel on macOS; without this it would
  // report Electron's own name and version in an unpackaged run, since those
  // otherwise come from the bundle's Info.plist.
  if (process.platform === 'darwin') {
    app.setAboutPanelOptions({
      applicationName: packageJson.productName,
      applicationVersion: app.getVersion(),
      copyright: packageJson.copyright,
    });
  }

  app.addListener('activate', async () => {
    try {
      const browserWindow = await getRootWindow();
      if (!browserWindow.isVisible()) {
        const wasMinimized = browserWindow.isMinimized();
        const wasMaximized = browserWindow.isMaximized();
        browserWindow.showInactive();
        if (wasMinimized) browserWindow.minimize();
        if (wasMaximized) browserWindow.maximize();
      }
      browserWindow.focus();
    } catch (error) {
      console.warn('Could not activate window:', error);
    }
  });

  app.addListener('window-all-closed', () => {
    // Delay quit so a video-call window close during first launch does not
    // exit before the main window is established.
    setTimeout(() => {
      const allWindows = BrowserWindow.getAllWindows();

      if (allWindows.length === 0) {
        console.log('No windows remaining after delay, quitting application');
        app.quit();
      } else {
        console.log(`${allWindows.length} window(s) still exist, not quitting`);
      }
    }, 100);
  });

  app.whenReady().then(() => preloadBrowsersList());

  listen(SETTINGS_SET_HARDWARE_ACCELERATION_OPT_IN_CHANGED, () => {
    relaunchApp();
  });

  listen(
    SETTINGS_SET_IS_VIDEO_CALL_SCREEN_CAPTURE_FALLBACK_ENABLED_CHANGED,
    (action) => {
      const newSettingValue = action.payload;
      const currentPersistedSetting = readSetting(
        'isVideoCallScreenCaptureFallbackEnabled'
      );
      const sessionName = process.env.SESSIONNAME;
      const isRdpSession =
        typeof sessionName === 'string' && sessionName !== 'Console';

      if (newSettingValue !== currentPersistedSetting && !isRdpSession) {
        relaunchApp();
      } else if (isRdpSession) {
        console.log(
          'Screen Capture Fallback setting changed in RDP session. Change will apply when running locally. No restart needed now since WGC is already disabled by RDP detection.'
        );
      }
    }
  );

  listen(APP_ALLOWED_NTLM_CREDENTIALS_DOMAINS_SET, (action) => {
    if (action.payload.length > 0) {
      session.defaultSession.allowNTLMCredentialsForDomains(action.payload);
    }
  });

  listen(SETTINGS_NTLM_CREDENTIALS_CHANGED, (action) => {
    if (action.payload === true) {
      const allowedNTLMCredentialsDomains = readSetting(
        'allowedNTLMCredentialsDomains'
      );
      if (allowedNTLMCredentialsDomains) {
        console.log('Setting NTLM credentials', allowedNTLMCredentialsDomains);
        session.defaultSession.allowNTLMCredentialsForDomains(
          allowedNTLMCredentialsDomains
        );
      }
    } else {
      console.log('Clearing NTLM credentials');
      session.defaultSession.allowNTLMCredentialsForDomains('');
    }
  });

  listen(SETTINGS_CLEAR_PERMITTED_SCREEN_CAPTURE_PERMISSIONS, async () => {
    const permitted = await askForClearScreenCapturePermission();
    if (permitted) {
      dispatch({
        type: JITSI_SERVER_CAPTURE_SCREEN_PERMISSIONS_CLEARED,
        payload: {},
      });
    }
  });

  const allowedNTLMCredentialsDomains = readSetting(
    'allowedNTLMCredentialsDomains'
  );

  const isNTLMCredentialsEnabled = readSetting('isNTLMCredentialsEnabled');

  if (isNTLMCredentialsEnabled && allowedNTLMCredentialsDomains.length > 0) {
    console.log('Setting NTLM credentials', allowedNTLMCredentialsDomains);
    session.defaultSession.allowNTLMCredentialsForDomains(
      allowedNTLMCredentialsDomains
    );
  }

  dispatch({ type: APP_PATH_SET, payload: app.getAppPath() });
  dispatch({ type: APP_VERSION_SET, payload: app.getVersion() });
  dispatch({ type: APP_MAIN_WINDOW_TITLE_SET, payload: 'Rocket.Chat' });
};
