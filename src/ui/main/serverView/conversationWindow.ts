import path from 'path';

import type {
  Event,
  WebContents,
  WebContentsAudioStateChangedEventParams,
} from 'electron';
import { app, BrowserWindow } from 'electron';

import { loggers } from '../../../logging/scopes';
import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';
import {
  isConferenceCallPageUrl,
  requestRoomConference,
} from './conferenceWindow';

const windowsBySource = new WeakMap<WebContents, Map<BrowserWindow, string>>();
const conversationContents = new WeakSet<WebContents>();

const workspaceAudio = new WeakMap<
  WebContents,
  (contents: WebContents) => () => void
>();

// Keep short gaps in playback from blinking the workspace speaker indicator.
const AUDIBLE_HOLD_MS = 2000;

export const trackWorkspaceAudio = (
  source: WebContents,
  publish: (audible: boolean) => void
): (() => void) => {
  const audible = new Set<WebContents>();
  let timer: NodeJS.Timeout | undefined;
  const track = (contents: WebContents) => {
    const stop = () => {
      if (
        audible.delete(contents) &&
        audible.size === 0 &&
        workspaceAudio.has(source)
      ) {
        publish(false);
      }
    };
    contents.addListener(
      'audio-state-changed',
      (event: Event<WebContentsAudioStateChangedEventParams>) => {
        if (event.audible) {
          clearTimeout(timer);
          timer = undefined;
          audible.add(contents);
          publish(true);
        } else if (audible.delete(contents) && audible.size === 0) {
          timer = setTimeout(() => {
            timer = undefined;
            publish(false);
          }, AUDIBLE_HOLD_MS);
        }
      }
    );
    contents.addListener('render-process-gone', stop);
    return stop;
  };

  workspaceAudio.set(source, track);
  track(source);
  return () => {
    clearTimeout(timer);
    workspaceAudio.delete(source);
  };
};

const workspacePage = (workspace: URL, candidate: string): URL | undefined => {
  const page = URL.parse(candidate);
  const basePath = workspace.pathname.replace(/\/?$/, '/');
  if (
    (workspace.protocol !== 'http:' && workspace.protocol !== 'https:') ||
    !page ||
    page.origin !== workspace.origin ||
    page.username ||
    page.password ||
    !page.pathname.startsWith(basePath)
  ) {
    return undefined;
  }
  return page;
};

export const getConversationUrl = (
  serverUrl: string,
  candidate: string
): URL | undefined => {
  const workspace = URL.parse(serverUrl);
  const page = workspace && workspacePage(workspace, candidate);
  if (!page) {
    return undefined;
  }

  const roomPath = page.pathname.slice(
    workspace.pathname.replace(/\/?$/, '/').length
  );
  if (!/^(channel|group|direct)\/[^/]+\/?$/.test(roomPath)) {
    return undefined;
  }

  // Keep the room header and its actions available in every workspace.
  page.searchParams.delete('layout');
  return page;
};

const roomPath = (url: URL): string => url.pathname.replace(/\/$/, '');

export const isConversationWindow = (contents: WebContents): boolean =>
  conversationContents.has(contents);

export const setWorkspaceAudioMuted = (
  source: WebContents,
  muted: boolean
): void => {
  source.setAudioMuted(muted);
  for (const window of windowsBySource.get(source)?.keys() ?? []) {
    window.webContents.setAudioMuted(muted);
  }
};

export const closeConversationWindows = (source: WebContents): void => {
  for (const window of windowsBySource.get(source)?.keys() ?? []) {
    window.destroy();
  }
};

export const openConversationWindow = (
  serverUrl: string,
  source: WebContents,
  targetUrl: string
): void => {
  const target = getConversationUrl(serverUrl, targetUrl);
  if (
    !target ||
    source.isDestroyed() ||
    !workspacePage(new URL(serverUrl), source.getURL())
  ) {
    return;
  }

  let windows = windowsBySource.get(source);
  if (!windows) {
    windows = new Map();
    windowsBySource.set(source, windows);
    source.once('destroyed', () => closeConversationWindows(source));
  }

  for (const [window, initialPath] of windows) {
    const currentUrl = window.webContents.getURL();
    const currentRoom = currentUrl && getConversationUrl(serverUrl, currentUrl);
    const currentPath = currentUrl
      ? currentRoom && roomPath(currentRoom)
      : initialPath;
    if (currentPath === roomPath(target)) {
      if (window.isMinimized()) {
        window.restore();
      }
      if (currentUrl) {
        window.show();
        window.focus();
      }
      return;
    }
  }

  const window = new BrowserWindow({
    width: 700,
    height: 720,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      session: source.session,
      preload: path.join(app.getAppPath(), 'app/conversationPreload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  const { webContents } = window;
  webContents.setAudioMuted(source.isAudioMuted());
  windows.set(window, roomPath(target));
  conversationContents.add(webContents);
  const stopTrackingAudio = workspaceAudio.get(source)?.(webContents);
  window.once('closed', () => {
    windows.delete(window);
    stopTrackingAudio?.();
  });
  window.once('ready-to-show', () => window.show());

  const workspace = new URL(serverUrl);
  const openLink = (url: string): void => {
    void isProtocolAllowed(url)
      .then(async (allowed) => {
        if (allowed) {
          await openExternal(url);
        }
      })
      .catch(() => loggers.servers.warn('Unable to open conversation link'));
  };

  const openConference = (url: string): boolean => {
    if (
      !workspacePage(workspace, url) ||
      !isConferenceCallPageUrl(url, serverUrl)
    ) {
      return false;
    }
    requestRoomConference(serverUrl, source, url);
    return true;
  };

  webContents.ipc.on('conversation/open-call', (event, url: unknown) => {
    if (
      event.senderFrame !== webContents.mainFrame ||
      typeof url !== 'string' ||
      source.isDestroyed() ||
      !workspacePage(workspace, source.getURL())
    ) {
      return;
    }
    if (!openConference(url)) {
      openLink(url);
    }
  });

  webContents.on('will-navigate', (event) => {
    if (openConference(event.url)) {
      event.preventDefault();
    } else if (!workspacePage(workspace, event.url)) {
      event.preventDefault();
      openLink(event.url);
    }
  });
  webContents.on('will-redirect', (event) => {
    if (event.isMainFrame && !workspacePage(workspace, event.url)) {
      event.preventDefault();
    }
  });
  webContents.setWindowOpenHandler(({ url }) => {
    if (!openConference(url)) {
      openLink(url);
    }
    return { action: 'deny' };
  });

  void window.loadURL(target.href).catch(() => {
    if (!window.isDestroyed()) {
      loggers.servers.warn('Unable to load conversation window');
      window.destroy();
    }
  });
};
