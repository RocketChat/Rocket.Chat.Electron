import fs from 'fs';
import path from 'path';

import type {
  BrowserWindow,
  ContextMenuParams,
  DownloadItem,
  Event,
  Input,
  MediaAccessPermissionRequest,
  OpenExternalPermissionRequest,
  RenderProcessGoneDetails,
  UploadFile,
  UploadRawData,
  WebContents,
  WebContentsAudioStateChangedEventParams,
  WebPreferences,
} from 'electron';
import { app, clipboard, webContents } from 'electron';

import { handle, setTrustedSenderCheck } from '../../../ipc/main';
import { loggers } from '../../../logging/scopes';
import { CERTIFICATES_CLEARED } from '../../../navigation/actions';
import { isProtocolAllowed } from '../../../navigation/main';
import { setupServerViewDisplayMedia } from '../../../screenSharing/serverViewScreenSharing';
import { SERVER_DOCUMENT_VIEWER_OPEN_URL } from '../../../servers/actions';
import { attachBootWatchdog } from '../../../servers/bootWatchdog';
import type { Server } from '../../../servers/common';
import { getServerLoadUrl, redactServerUrl } from '../../../servers/common';
import { reloadAfterStorageWipe } from '../../../servers/reloadAfterStorageWipe';
import {
  withoutUrlSecrets,
  withoutUrlSecretsInText,
} from '../../../servers/withoutUrlSecrets';
import { dispatch, listen, select } from '../../../store';
import { openExternal } from '../../../utils/browserLauncher';
import {
  LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED,
  SIDE_BAR_REMOVE_SERVER_CLICKED,
  WEBVIEW_READY,
  WEBVIEW_BECAME_RESPONSIVE,
  WEBVIEW_DID_FAIL_LOAD,
  WEBVIEW_DID_NAVIGATE,
  WEBVIEW_DID_START_LOADING,
  WEBVIEW_ATTACHED,
  WEBVIEW_ZOOM_LEVEL_CHANGED,
  WEBVIEW_SERVER_RELOADED,
  CLEAR_CACHE_TRIGGERED,
  WEBVIEW_PAGE_TITLE_CHANGED,
  SIDE_BAR_SERVER_RELOAD,
  SIDE_BAR_SERVER_COPY_URL,
  SIDE_BAR_SERVER_OPEN_DEV_TOOLS,
  SIDE_BAR_SERVER_FORCE_RELOAD,
  SIDE_BAR_SERVER_REMOVE,
  SIDE_BAR_SERVER_TOGGLE_MUTE,
  WEBVIEW_FORCE_RELOAD_WITH_CACHE_CLEAR,
  WEBVIEW_AUDIO_STATE_CHANGED,
  WEBVIEW_AUDIO_MUTED_CHANGED,
  WEBVIEW_MEDIA_CAPTURE_CHANGED,
} from '../../actions';
import { selectIsContextMenuEnabled } from '../../selectors';
import { handleMediaPermissionRequest } from '../mediaPermissions';
import { getRootWindow } from '../rootWindow';
import {
  isConferenceCallPageUrl,
  requestConferenceWindow,
  takePendingConferenceUrl,
} from './conferenceWindow';
import {
  consumeRecoveryKill,
  markResponsive,
  markUnresponsive,
  startHeartbeat,
  terminateIfUnresponsive,
} from './hangRecovery';
import { isMarkdownViewerDownloadUrl } from './isMarkdownViewerDownloadUrl';
import { createPopupMenuForServerView } from './popupMenu';
import { createServerFailureTracker } from './serverFailure';
import type { ReconnectBackoff } from './stuckNavigation';
import {
  isUnreachableError,
  waitUntilReachable,
  watchStuckNavigation,
} from './stuckNavigation';

const webContentsByServerUrl = new Map<Server['url'], WebContents>();

const VIDEO_CALL_PRELOAD_PATH = 'app/preload/preload.js';

// Chrome keeps its tab audio icon for ~2s after audio goes quiet, so a brief
// silent gap mid speech (observed ~500ms mid voice-message on the dev app)
// doesn't blink the indicator off and back on.
const AUDIBLE_HOLD_MS = 2000;

/**
 * Determines if a webview is a video call webview based on partition and frame name.
 */
const isVideoCallWebview = (
  partition?: string,
  frameName?: string
): boolean => {
  if (partition === 'persist:video-call-session') {
    return true;
  }

  if (frameName === 'Video Call') {
    return true;
  }

  return false;
};

/**
 * Resolves and validates preload file paths, falling back to safe defaults.
 * Returns the preload path or null if no valid preload is available.
 */
const resolvePreloadPath = (isVideoCall: boolean): string | null => {
  const appPath = app.getAppPath();
  const defaultPreload = path.join(appPath, 'app/preload.js');
  const videoCallPreload = path.join(appPath, VIDEO_CALL_PRELOAD_PATH);

  const targetPreload = isVideoCall ? videoCallPreload : defaultPreload;
  const fallbackPreload = isVideoCall ? defaultPreload : null;

  if (fs.existsSync(targetPreload)) {
    return targetPreload;
  }

  if (fallbackPreload && fs.existsSync(fallbackPreload)) {
    console.warn(
      `Preload file not found: ${targetPreload}, falling back to: ${fallbackPreload}`
    );
    return fallbackPreload;
  }

  console.warn(
    `Preload file not found: ${targetPreload}${
      fallbackPreload ? ` or fallback: ${fallbackPreload}` : ''
    }. Preload will be disabled.`
  );
  return null;
};

/**
 * Determines if a permission request's origin matches a configured server.
 * Used to gate permissions (geolocation, notifications, fullscreen) that
 * Electron would otherwise grant unconditionally, regardless of which
 * origin — including a compromised or unexpected one — asked for them.
 */
export const isRequestFromKnownServer = (
  requestingUrl: string | undefined,
  servers: ReadonlyArray<Pick<Server, 'url'>>
): boolean => {
  if (!requestingUrl) {
    return false;
  }
  try {
    const requestingOrigin = new URL(requestingUrl).origin;
    return servers.some((server) => {
      if (!server.url) {
        return false;
      }
      try {
        return new URL(server.url).origin === requestingOrigin;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
};

/**
 * Fullscreen also accepts a subframe of a server page. Embedded players
 * (YouTube, Vimeo) request fullscreen from their own cross-origin iframe, and
 * Blink lets an iframe ask only when the embedding page delegated it with
 * `allowfullscreen`. The embedding page is the trusted server, so its origin
 * decides.
 */
export const isFullscreenRequestAllowed = (
  {
    requestingUrl,
    isMainFrame,
    topLevelUrl,
  }: {
    requestingUrl: string | undefined;
    isMainFrame: boolean;
    topLevelUrl: string | undefined;
  },
  servers: ReadonlyArray<Pick<Server, 'url'>>
): boolean =>
  isRequestFromKnownServer(requestingUrl, servers) ||
  (!isMainFrame && isRequestFromKnownServer(topLevelUrl, servers));

// Set by the video call window: importing it here would create an import cycle.
let isVideoCallGuest: (webContents: WebContents | undefined) => boolean = () =>
  false;

export const setVideoCallGuestMatcher = (
  matcher: (webContents: WebContents | undefined) => boolean
): void => {
  isVideoCallGuest = matcher;
};

export const getWebContentsByServerUrl = (
  url: string
): WebContents | undefined => webContentsByServerUrl.get(url);

export const getServerUrlByWebContentsId = (
  webContentsId: number
): string | undefined => {
  const targetWebContents = webContents.fromId(webContentsId);
  if (!targetWebContents) {
    return undefined;
  }
  return Array.from(webContentsByServerUrl.entries()).find(
    ([, wc]) => wc === targetWebContents
  )?.[0];
};

export const setupServerViewPermissionHandler = (
  guestWebContents: WebContents,
  rootWindow: BrowserWindow
): void => {
  guestWebContents.session.setPermissionRequestHandler(
    async (requestingWebContents, permission, callback, details) => {
      if (process.env.NODE_ENV === 'development') {
        console.log('Permission request', permission, details);
      }
      switch (permission) {
        case 'media': {
          const { requestingUrl } = details;
          const servers = select(({ servers }) => servers);
          if (
            !isRequestFromKnownServer(requestingUrl, servers) &&
            !isVideoCallGuest(requestingWebContents)
          ) {
            callback(false);
            return;
          }
          const { mediaTypes = [] } = details as MediaAccessPermissionRequest;
          try {
            await handleMediaPermissionRequest(
              mediaTypes as ReadonlyArray<'audio' | 'video'>,
              rootWindow,
              'recordMessage',
              callback
            );
          } catch (error) {
            console.error(
              'Error handling media permission request in server view:',
              error
            );
            callback(false);
          }
          return;
        }

        case 'midiSysex':
        case 'pointerLock':
          callback(true);
          return;

        case 'geolocation':
        case 'notifications': {
          const { requestingUrl } = details;
          const servers = select(({ servers }) => servers);
          callback(isRequestFromKnownServer(requestingUrl, servers));
          return;
        }

        case 'fullscreen': {
          const { requestingUrl, isMainFrame } = details;
          const servers = select(({ servers }) => servers);
          callback(
            isFullscreenRequestAllowed(
              {
                requestingUrl,
                isMainFrame,
                topLevelUrl: requestingWebContents?.getURL(),
              },
              servers
            )
          );
          return;
        }

        case 'openExternal': {
          const { externalURL } = details as OpenExternalPermissionRequest;
          if (!externalURL) {
            callback(false);
            return;
          }

          try {
            const allowed = await isProtocolAllowed(externalURL);
            callback(allowed);
          } catch (error) {
            console.error(
              'Failed to validate external protocol request:',
              error
            );
            callback(false);
          }
          return;
        }

        default:
          callback(false);
      }
    }
  );
};

const initializeServerWebContentsAfterReady = (
  _serverUrl: string,
  guestWebContents: WebContents,
  rootWindow: BrowserWindow
): void => {
  const handleContextMenu = async (
    event: Event,
    params: ContextMenuParams
  ): Promise<void> => {
    event.preventDefault();
    if (!select(selectIsContextMenuEnabled)) {
      return;
    }
    const menu = createPopupMenuForServerView(guestWebContents, params);
    menu.popup({ window: rootWindow });
  };
  guestWebContents.addListener('context-menu', handleContextMenu);

  guestWebContents.on('page-title-updated', (_event, pageTitle) => {
    dispatch({
      type: WEBVIEW_PAGE_TITLE_CHANGED,
      payload: { url: _serverUrl, pageTitle },
    });
  });
};

export const serverReloadView = async (
  serverUrl: Server['url']
): Promise<void> => {
  const url = new URL(serverUrl).href;
  const guestWebContents = getWebContentsByServerUrl(url);
  if (!guestWebContents) {
    return;
  }
  await terminateIfUnresponsive(guestWebContents);
  try {
    await guestWebContents.loadURL(getServerLoadUrl(url));
  } catch (error) {
    console.error(
      'Failed to load URL for guestWebContents:',
      withoutUrlSecretsInText(String(error))
    );
  }
  dispatch({
    type: WEBVIEW_SERVER_RELOADED,
    payload: { url },
  });
};

const initializeServerWebContentsAfterAttach = (
  serverUrl: string,
  guestWebContents: WebContents,
  rootWindow: BrowserWindow
): void => {
  webContentsByServerUrl.set(serverUrl, guestWebContents);
  attachBootWatchdog(serverUrl, guestWebContents);

  let audibleHoldTimer: NodeJS.Timeout | undefined;

  const webviewSession = guestWebContents.session;

  // Intercept markdown file downloads and open in document viewer
  const handleMarkdownDownload = (_event: Event, item: DownloadItem) => {
    const downloadUrl = item.getURL();
    if (!isMarkdownViewerDownloadUrl(downloadUrl, item.getFilename())) return;
    item.cancel();
    dispatch({
      type: SERVER_DOCUMENT_VIEWER_OPEN_URL,
      payload: {
        server: serverUrl,
        documentUrl: downloadUrl,
        documentFormat: 'markdown',
      },
    });
  };
  webviewSession.on('will-download', handleMarkdownDownload);

  guestWebContents.addListener('destroyed', () => {
    guestWebContents.removeAllListeners();
    // The persist: session outlives this webview and keeps the download listeners.
    webviewSession.off('will-download', handleMarkdownDownload);

    if (audibleHoldTimer) {
      clearTimeout(audibleHoldTimer);
      audibleHoldTimer = undefined;
    }

    // A replacement webview for the same server may already have attached and
    // taken over the mapping. The outgoing webContents must not clear state
    // that now belongs to its replacement.
    if (webContentsByServerUrl.get(serverUrl) !== guestWebContents) {
      return;
    }

    webContentsByServerUrl.delete(serverUrl);

    dispatch({
      type: WEBVIEW_AUDIO_STATE_CHANGED,
      payload: { url: serverUrl, isAudible: false },
    });

    dispatch({
      type: WEBVIEW_MEDIA_CAPTURE_CHANGED,
      payload: { url: serverUrl, source: 'workspace', state: null },
    });

    const canPurge = select(
      ({ servers }) => !servers.some((server) => server.url === serverUrl)
    );

    if (canPurge) {
      webviewSession.clearStorageData();
      return;
    }

    webviewSession.flushStorageData();
  });

  // While the server is unreachable, keep probing it and reload the moment
  // it answers, instead of waiting for the OS online event or the failure
  // view's countdown. Any load that starts in the meantime takes over.
  let stopWaitingForServer: (() => void) | undefined;
  const reconnectBackoff: ReconnectBackoff = { serverFailures: 0 };

  const stopReconnecting = (): void => {
    stopWaitingForServer?.();
    stopWaitingForServer = undefined;
  };

  const reloadServerView = async (): Promise<void> => {
    await terminateIfUnresponsive(guestWebContents);
    if (guestWebContents.isDestroyed()) {
      return;
    }
    // A failure here is reported by did-fail-load; an abort means another
    // load took over.
    guestWebContents
      .loadURL(getServerLoadUrl(serverUrl))
      .catch(() => undefined);
  };

  const reloadWhenReachable = (): void => {
    stopReconnecting();
    stopWaitingForServer = waitUntilReachable(guestWebContents, serverUrl, {
      onReachable: () => {
        stopWaitingForServer = undefined;
        loggers.servers.info(
          `Server is reachable again: ${redactServerUrl(serverUrl)}`
        );
        reloadServerView();
      },
      backoff: reconnectBackoff,
    });
  };

  const failures = createServerFailureTracker();

  guestWebContents.addListener('destroyed', stopReconnecting);
  // Electron keeps the zoom level per host, so each load can bring a
  // different one.
  guestWebContents.addListener('dom-ready', () => {
    dispatch({
      type: WEBVIEW_ZOOM_LEVEL_CHANGED,
      payload: { url: serverUrl, zoomLevel: guestWebContents.getZoomLevel() },
    });
  });
  // A committed navigation is not an error page (Electron emits
  // did-fail-load for those), so the server answered.
  guestWebContents.addListener('did-navigate', () => {
    reconnectBackoff.serverFailures = 0;
    failures.clear();
  });

  const handleDidStartLoading = (): void => {
    stopReconnecting();
    dispatch({ type: WEBVIEW_DID_START_LOADING, payload: { url: serverUrl } });
    rootWindow.webContents.send(WEBVIEW_DID_START_LOADING, serverUrl);
  };

  const handleDidFailLoad = (
    _event: Event,
    errorCode: number,
    errorDescription: string,
    validatedURL: string,
    isMainFrame: boolean,
    _frameProcessId: number,
    _frameRoutingId: number
  ): void => {
    if (errorCode === -3) {
      console.warn(
        'Ignoring likely spurious did-fail-load with errorCode -3, cf https://github.com/electron/electron/issues/14004'
      );
      return;
    }

    if (isMainFrame) {
      loggers.servers.warn(
        `Server view failed to load (${errorDescription}, ${errorCode}): ${withoutUrlSecrets(validatedURL)}`
      );
      if (isUnreachableError(errorDescription)) {
        reloadWhenReachable();
      }
    }

    dispatch({
      type: WEBVIEW_DID_FAIL_LOAD,
      payload: {
        url: serverUrl,
        isMainFrame,
        ...(isMainFrame && {
          failure: failures.create({
            kind: 'load-failed',
            errorCode,
            errorDescription,
            url: validatedURL,
          }),
        }),
      },
    });
  };

  // A hung or crashed renderer leaves a frozen or blank pane with no way out;
  // the failure view replaces it and its reload starts a fresh renderer.
  const isServerStillAdded = (): boolean =>
    select(({ servers }) => servers.some((server) => server.url === serverUrl));

  const handleUnresponsive = (): void => {
    markUnresponsive(guestWebContents);
    loggers.servers.warn(
      `Server view became unresponsive: ${redactServerUrl(serverUrl)}`
    );
    if (!isServerStillAdded()) {
      return;
    }
    dispatch({
      type: WEBVIEW_DID_FAIL_LOAD,
      payload: {
        url: serverUrl,
        isMainFrame: true,
        failure: failures.create({ kind: 'unresponsive' }),
      },
    });
  };

  const handleResponsive = (): void => {
    markResponsive(guestWebContents);
    failures.clear();
    loggers.servers.info(
      `Server view became responsive again: ${redactServerUrl(serverUrl)}`
    );
    if (!isServerStillAdded()) {
      return;
    }
    dispatch({ type: WEBVIEW_BECAME_RESPONSIVE, payload: { url: serverUrl } });
  };

  const heartbeat = startHeartbeat(guestWebContents, {
    onStall: handleUnresponsive,
    onRecover: handleResponsive,
  });

  watchStuckNavigation(guestWebContents, serverUrl, {
    onStuck: (reason, isUnreachable) => {
      loggers.servers.warn(
        `Server view is stuck loading (${reason}): ${redactServerUrl(serverUrl)}`
      );
      if (!isServerStillAdded()) {
        return;
      }
      dispatch({
        type: WEBVIEW_DID_FAIL_LOAD,
        payload: {
          url: serverUrl,
          isMainFrame: true,
          failure: failures.create({ kind: 'stuck', reason }),
        },
      });
      if (isUnreachable) {
        reloadWhenReachable();
      }
    },
    onHeld: () => {
      loggers.servers.warn(
        `Server view is held loading although the server answers, loading it again: ${redactServerUrl(
          serverUrl
        )}`
      );
      reloadServerView();
    },
    onRecovered: () => {
      loggers.servers.info(
        `Server view loaded after all: ${redactServerUrl(serverUrl)}`
      );
      stopReconnecting();
      failures.clear();
      if (!isServerStillAdded()) {
        return;
      }
      // Clears the failure view, as for a renderer that recovers.
      dispatch({
        type: WEBVIEW_BECAME_RESPONSIVE,
        payload: { url: serverUrl },
      });
    },
  });

  const handleRenderProcessGone = (
    _event: Event,
    details: RenderProcessGoneDetails
  ): void => {
    heartbeat.reset();
    markResponsive(guestWebContents);
    if (consumeRecoveryKill(guestWebContents)) {
      return;
    }
    if (details.reason === 'clean-exit') {
      return;
    }
    loggers.servers.error(
      `Server view renderer is gone (${details.reason}, exit code ${details.exitCode}): ${redactServerUrl(serverUrl)}`
    );
    if (guestWebContents.isDestroyed() || !isServerStillAdded()) {
      return;
    }
    dispatch({
      type: WEBVIEW_DID_FAIL_LOAD,
      payload: {
        url: serverUrl,
        isMainFrame: true,
        failure: failures.create({
          kind: 'renderer-gone',
          reason: details.reason,
          exitCode: details.exitCode,
        }),
      },
    });
  };

  // Whatever brings the server view onto a conference call page (a link to it
  // posted in a room, the web client's router, a redirect), the call moves to
  // the video call window and the server view returns to where it was.
  const moveConferenceCallPageOut = (pageUrl: string): boolean => {
    if (!isConferenceCallPageUrl(pageUrl, serverUrl)) {
      return false;
    }

    requestConferenceWindow(serverUrl, guestWebContents, pageUrl);

    setImmediate(() => {
      if (guestWebContents.isDestroyed()) {
        return;
      }
      const { navigationHistory } = guestWebContents;
      if (navigationHistory.canGoBack()) {
        navigationHistory.goBack();
        return;
      }
      guestWebContents.loadURL(getServerLoadUrl(serverUrl));
    });

    return true;
  };

  const handleDidNavigate = (_event: Event, pageUrl: string): void => {
    moveConferenceCallPageOut(pageUrl);
  };

  const handleDidNavigateInPage = (
    _event: Event,
    pageUrl: string,
    isMainFrame: boolean,
    _frameProcessId: number,
    _frameRoutingId: number
  ): void => {
    if (isMainFrame && moveConferenceCallPageOut(pageUrl)) {
      return;
    }

    dispatch({
      type: WEBVIEW_DID_NAVIGATE,
      payload: {
        url: serverUrl,
        pageUrl,
      },
    });
  };

  let isGuestInHtmlFullscreen = false;

  guestWebContents.addListener('enter-html-full-screen', () => {
    isGuestInHtmlFullscreen = true;
  });

  guestWebContents.addListener('leave-html-full-screen', () => {
    isGuestInHtmlFullscreen = false;
  });

  const handleBeforeInputEvent = (
    _event: Event,
    { type, key }: Input
  ): void => {
    if (type !== 'keyUp' && type !== 'keyDown') {
      return;
    }

    const shortcutKey = process.platform === 'darwin' ? 'Meta' : 'Control';

    if (key !== shortcutKey && key !== 'Escape') {
      return;
    }

    // On macOS, forwarding ESC to the root window while the guest is in
    // HTML5 fullscreen (e.g. a video player) causes the native window to
    // also exit fullscreen. This does not occur on Windows/Linux.
    if (key === 'Escape' && isGuestInHtmlFullscreen) {
      return;
    }

    rootWindow.webContents.sendInputEvent({
      type,
      keyCode: key,
      modifiers: [],
    });
  };

  const handleAudioStateChanged = (
    event: Event<WebContentsAudioStateChangedEventParams>
  ): void => {
    if (event.audible) {
      if (audibleHoldTimer) {
        clearTimeout(audibleHoldTimer);
        audibleHoldTimer = undefined;
      }
      dispatch({
        type: WEBVIEW_AUDIO_STATE_CHANGED,
        payload: { url: serverUrl, isAudible: true },
      });
      return;
    }

    if (audibleHoldTimer) {
      return;
    }

    audibleHoldTimer = setTimeout(() => {
      audibleHoldTimer = undefined;
      if (guestWebContents.isDestroyed()) {
        return;
      }
      dispatch({
        type: WEBVIEW_AUDIO_STATE_CHANGED,
        payload: { url: serverUrl, isAudible: false },
      });
    }, AUDIBLE_HOLD_MS);
  };

  guestWebContents.addListener('did-start-loading', handleDidStartLoading);
  guestWebContents.addListener('did-fail-load', handleDidFailLoad);
  guestWebContents.addListener('unresponsive', handleUnresponsive);
  guestWebContents.addListener('responsive', handleResponsive);
  guestWebContents.addListener('render-process-gone', handleRenderProcessGone);
  guestWebContents.addListener('did-navigate', handleDidNavigate);
  guestWebContents.addListener('did-navigate-in-page', handleDidNavigateInPage);
  guestWebContents.addListener('before-input-event', handleBeforeInputEvent);
  guestWebContents.addListener('audio-state-changed', handleAudioStateChanged);
};

export const attachGuestWebContentsEvents = async (): Promise<void> => {
  const rootWindow = await getRootWindow();
  const handleWillAttachWebview = (
    _event: Event,
    webPreferences: WebPreferences,
    _params: Record<string, string>
  ): void => {
    delete webPreferences.enableBlinkFeatures;
    const isVideoCall = isVideoCallWebview(
      _params.partition,
      _params.frameName
    );
    const preloadPath = resolvePreloadPath(isVideoCall);
    if (preloadPath) {
      webPreferences.preload = preloadPath;
    } else {
      delete webPreferences.preload;
    }
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInWorker = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.webSecurity = true;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = false;
  };

  const handleDidAttachWebview = (
    _event: Event,
    webContents: WebContents
  ): void => {
    // Each main-process module adds one 'destroyed' cleanup for the webview,
    // and more than 10 of them is expected, not a leak.
    webContents.setMaxListeners(20);

    // webContents.send('console-warn', '%c%s', 'color: red; font-size: 32px;', t('selfxss.title'));
    // webContents.send('console-warn', '%c%s', 'font-size: 20px;', t('selfxss.description'));
    // webContents.send('console-warn', '%c%s', 'font-size: 20px;', t('selfxss.moreInfo'));

    webContents.setWindowOpenHandler(({ url, frameName, disposition }) => {
      // Keep same-origin navigations/downloads inside the app to preserve auth/session
      const currentServerUrl = getServerUrlByWebContentsId(webContents.id);
      const currentHost = currentServerUrl ? new URL(currentServerUrl).host : '';
      const targetHost = (() => {
        try {
          return new URL(url).host;
        } catch {
          return '';
        }
      })();

      const sameOrigin = currentHost !== '' && currentHost === targetHost;

      // For tab dispositions, open externally only if not same-origin
      if (
        disposition === 'foreground-tab' ||
        disposition === 'background-tab'
      ) {
        if (sameOrigin) {
          const isVideoCall = isVideoCallWebview(undefined, frameName);
          const preloadPath = resolvePreloadPath(isVideoCall);
          return {
            action: 'allow',
            overrideBrowserWindowOptions: {
              ...(isVideoCall
                ? {
                    webPreferences: {
                      ...(preloadPath ? { preload: preloadPath } : {}),
                      sandbox: false,
                    },
                  }
                : {}),
              // Crucial: keep the same session to retain authentication
              webPreferences: {
                ...(isVideoCall && preloadPath ? { preload: preloadPath } : {}),
                session: webContents.session,
                sandbox: false,
              },
              show: false,
            },
          };
        }

        isProtocolAllowed(url).then((allowed) => {
          if (!allowed) {
            return { action: 'deny' };
          }
          openExternal(url);
          return { action: 'deny' };
        });
        return { action: 'deny' };
      }

      // Let Electron handle explicit save-to-disk with our download hooks
      if (disposition === 'save-to-disk') {
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            webPreferences: {
              session: webContents.session,
              sandbox: false,
            },
            show: false,
          },
        };
      }

      const isVideoCall = isVideoCallWebview(undefined, frameName);
      const preloadPath = resolvePreloadPath(isVideoCall);

      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          ...(isVideoCall
            ? {
                webPreferences: {
                  ...(preloadPath ? { preload: preloadPath } : {}),
                  sandbox: false,
                },
              }
            : {}),
          show: false,
        },
      };
    });

    webContents.addListener(
      'did-create-window',
      (window, { url, frameName, disposition, referrer, postBody }) => {
        window.once('ready-to-show', () => {
          window.show();
        });

        isProtocolAllowed(url).then((allowed) => {
          if (!allowed) {
            window.destroy();
            return;
          }

          const isGoogleSignIn =
            frameName === 'Login' &&
            disposition === 'new-window' &&
            new URL(url).hostname.match(/(\.)?google\.com$/);

          window.loadURL(url, {
            userAgent: isGoogleSignIn
              ? app.userAgentFallback
                  .replace(`Electron/${process.versions.electron} `, '')
                  .replace(`${app.name}/${app.getVersion()} `, '')
              : app.userAgentFallback,
            httpReferrer: referrer,
            ...(postBody && {
              extraHeaders: `Content-Type: ${postBody.contentType}; boundary=${postBody.boundary}`,
              postData: postBody.data as unknown as
                | UploadRawData[]
                | UploadFile[],
            }),
          });
        });
      }
    );
  };

  listen(WEBVIEW_READY, (action) => {
    const guestWebContents = webContents.fromId(
      action.payload.webContentsId
    ) as WebContents;
    initializeServerWebContentsAfterReady(
      action.payload.url,
      guestWebContents,
      rootWindow
    );

    setupServerViewPermissionHandler(guestWebContents, rootWindow);

    setupServerViewDisplayMedia(guestWebContents);

    const isAudioMuted = select(
      ({ servers }) =>
        servers.find((server) => server.url === action.payload.url)
          ?.isAudioMuted
    );
    if (isAudioMuted) {
      guestWebContents.setAudioMuted(true);
    }

    // Download handling is now managed by electron-dl in main.ts
    // and integrated with our downloads system via setupDownloads()

    // prevents the webview from navigating because of twitter preview links
    guestWebContents.on('will-navigate', (e, redirectUrl) => {
      const { protocol, hostname } = new URL(redirectUrl);

      if (protocol !== 'http:' && protocol !== 'https:') {
        e.preventDefault();
        return;
      }

      const preventNavigateHosts = ['t.co', 'twitter.com'];

      if (preventNavigateHosts.includes(hostname)) {
        e.preventDefault();
        isProtocolAllowed(redirectUrl).then((allowed) => {
          if (!allowed) {
            return;
          }

          openExternal(redirectUrl);
        });
      }
    });
  });

  listen(WEBVIEW_ATTACHED, (action) => {
    const guestWebContents = webContents.fromId(
      action.payload.webContentsId
    ) as WebContents;
    initializeServerWebContentsAfterAttach(
      action.payload.url,
      guestWebContents,
      rootWindow
    );
  });

  listen(LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED, async (action) => {
    const guestWebContents = getWebContentsByServerUrl(action.payload.url);
    if (!guestWebContents) {
      return;
    }
    await terminateIfUnresponsive(guestWebContents);
    guestWebContents
      .loadURL(getServerLoadUrl(action.payload.url))
      .catch((error) => {
        console.error(
          'Failed to load URL for guestWebContents:',
          withoutUrlSecretsInText(String(error))
        );
      });
  });

  listen(SIDE_BAR_SERVER_RELOAD, (action) => {
    serverReloadView(action.payload);
  });

  listen(SIDE_BAR_SERVER_COPY_URL, async (action) => {
    const guestWebContents = getWebContentsByServerUrl(action.payload);
    const currentUrl = guestWebContents?.getURL();
    clipboard.writeText(currentUrl || '');
  });

  listen(SIDE_BAR_SERVER_OPEN_DEV_TOOLS, (action) => {
    const guestWebContents = getWebContentsByServerUrl(action.payload);
    guestWebContents?.openDevTools();
  });

  listen(SIDE_BAR_SERVER_FORCE_RELOAD, (action) => {
    const guestWebContents = getWebContentsByServerUrl(action.payload);
    if (!guestWebContents) {
      return;
    }
    dispatch({
      type: CLEAR_CACHE_TRIGGERED,
      payload: guestWebContents.id,
    });
  });

  listen(SIDE_BAR_SERVER_REMOVE, (action) => {
    dispatch({
      type: SIDE_BAR_REMOVE_SERVER_CLICKED,
      payload: action.payload,
    });
  });

  listen(SIDE_BAR_SERVER_TOGGLE_MUTE, (action) => {
    const guestWebContents = getWebContentsByServerUrl(action.payload);
    if (!guestWebContents || guestWebContents.isDestroyed()) {
      return;
    }
    const next = !guestWebContents.isAudioMuted();
    guestWebContents.setAudioMuted(next);
    dispatch({
      type: WEBVIEW_AUDIO_MUTED_CHANGED,
      payload: { url: action.payload, isAudioMuted: next },
    });
  });

  listen(CERTIFICATES_CLEARED, () => {
    for (const serverViewWebContents of webContentsByServerUrl.values()) {
      serverViewWebContents.reloadIgnoringCache();
    }
  });

  setTrustedSenderCheck((event) => {
    const serverUrl = getServerUrlByWebContentsId(event.sender.id);
    if (
      !serverUrl ||
      isRequestFromKnownServer(event.senderFrame?.url, [{ url: serverUrl }])
    ) {
      return true;
    }
    loggers.servers.warn(
      `Ignored a desktop API call from ${event.senderFrame?.origin} in ${serverUrl}`
    );
    return false;
  });

  rootWindow.webContents.addListener(
    'will-attach-webview',
    handleWillAttachWebview
  );
  rootWindow.webContents.addListener(
    'did-attach-webview',
    handleDidAttachWebview
  );

  handle(
    'server-view/get-url',
    async (webContents) =>
      Array.from(webContentsByServerUrl.entries()).find(
        ([, v]) => v === webContents
      )?.[0]
  );

  handle('server-view/take-pending-conference', async (webContents) =>
    takePendingConferenceUrl(
      Array.from(webContentsByServerUrl.entries()).find(
        ([, v]) => v === webContents
      )?.[0]
    )
  );

  let injectableCode: string | undefined;
  handle('server-view/ready', async (webContents) => {
    if (!injectableCode) {
      injectableCode = await fs.promises.readFile(
        path.join(app.getAppPath(), 'app/injected.js'),
        'utf8'
      );
    }

    webContents.executeJavaScript(injectableCode, true);

    if (process.env.NODE_ENV === 'development') {
      injectableCode = undefined;
    }
  });

  handle('server-view/open-url-on-browser', async (_webContents, url) => {
    const allowed = await isProtocolAllowed(url);
    if (!allowed) {
      return;
    }

    openExternal(url);
  });

  listen(WEBVIEW_FORCE_RELOAD_WITH_CACHE_CLEAR, async (action) => {
    const serverUrl = action.payload;
    const guestWebContents = getWebContentsByServerUrl(serverUrl);
    if (!guestWebContents) {
      return;
    }

    // Clear cache keeping login data using the same method as Force Reload
    await guestWebContents.session.clearCache();
    await guestWebContents.session.clearStorageData({
      storages: [
        'cookies',
        'indexdb',
        'filesystem',
        'shadercache',
        'serviceworkers',
        'cachestorage',
      ],
    });

    reloadAfterStorageWipe(guestWebContents);

    dispatch({
      type: WEBVIEW_SERVER_RELOADED,
      payload: { url: serverUrl },
    });
  });
};
