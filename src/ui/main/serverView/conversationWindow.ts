import type { WebContents } from 'electron';
import { BrowserWindow } from 'electron';

import { loggers } from '../../../logging/scopes';
import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';
import { isConferenceCallPageUrl } from './conferenceWindow';

const windowsBySource = new WeakMap<WebContents, Map<BrowserWindow, string>>();
const conversationContents = new WeakSet<WebContents>();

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
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  const { webContents } = window;
  webContents.setAudioMuted(source.isAudioMuted());
  windows.set(window, roomPath(target));
  conversationContents.add(webContents);
  window.once('closed', () => windows.delete(window));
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

  const restrictNavigation = (contents: WebContents): void => {
    contents.on('will-navigate', (event) => {
      if (!workspacePage(workspace, event.url)) {
        event.preventDefault();
        openLink(event.url);
      }
    });
    contents.on('will-redirect', (event) => {
      if (event.isMainFrame && !workspacePage(workspace, event.url)) {
        event.preventDefault();
      }
    });
  };

  restrictNavigation(webContents);
  webContents.setWindowOpenHandler(({ url }) => {
    // The web client keeps a reference to its conference window until the call ends.
    if (
      workspacePage(workspace, url) &&
      isConferenceCallPageUrl(url, serverUrl)
    ) {
      return { action: 'allow' };
    }
    openLink(url);
    return { action: 'deny' };
  });
  webContents.on('did-create-window', (child) => {
    restrictNavigation(child.webContents);
    child.webContents.setWindowOpenHandler(({ url }) => {
      openLink(url);
      return { action: 'deny' };
    });
  });

  void window.loadURL(target.href).catch(() => {
    if (!window.isDestroyed()) {
      loggers.servers.warn('Unable to load conversation window');
      window.destroy();
    }
  });
};
