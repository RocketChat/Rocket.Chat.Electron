import path from 'path';

import type { WebContents } from 'electron';
import { app, BrowserWindow, screen, nativeTheme, shell } from 'electron';
import i18next from 'i18next';

import { packageJsonInformation } from '../app/main/app';
import { handle } from '../ipc/main';
import { SERVER_DOCUMENT_VIEWER_OPEN_URL } from '../servers/actions';
import { listen, select } from '../store';
import type { RootState } from '../store/rootReducer';
import { getRootWindow } from '../ui/main/rootWindow';
import { watchWindowControls } from '../ui/main/secondaryWindowControls';
import { focusSecondaryWindow } from '../ui/main/secondaryWindowFocus';
import {
  getSavedWindowBounds,
  onWindowBoundsReset,
  watchWindowBounds,
} from '../ui/main/secondaryWindowState';
import { watchSecondaryWindowTransparency } from '../ui/main/secondaryWindowTransparency';
import { getRootWindowAppearanceOptions } from '../ui/main/windowAppearance';
import {
  NOT_FULL_SCREENABLE,
  getTitleBarOptions,
} from '../ui/windowChrome/appearance';
import {
  WINDOW_MIN_HEIGHT,
  WINDOW_MIN_WIDTH,
  WINDOW_SIZE_MULTIPLIER,
} from './constants';
import { saveDocument } from './saveDocument';

const isMac = process.platform === 'darwin';

const LINK_PROTOCOLS = ['http:', 'https:', 'mailto:'];

let documentViewerWindow: BrowserWindow | null = null;
/** The document that the window's page was loaded with. */
let loadedRequest: DocumentRequest | null = null;
let isAppQuitting = false;
let currentDocumentRequest: DocumentRequest | null = null;

export type DocumentRequest = {
  server: string;
  documentUrl: string;
  documentFormat: string;
};

const selectIsTransparencyEnabled = ({
  isTransparentWindowEnabled,
}: RootState): boolean => isTransparentWindowEnabled;

/**
 * The document loads in a webview on the originating server's session, which is
 * what lets an authenticated URL — or a blob the server page created — resolve
 * at all.
 */
const toQuery = ({ server, documentUrl, documentFormat }: DocumentRequest) => ({
  url: documentUrl,
  format: documentFormat,
  partition: `persist:${server}`,
  server,
});

/**
 * Whether the page may read this document. The page renders content from other
 * users, so it does not get to choose what the main process fetches for it.
 */
export const isOpenDocument = (url: string, server: string): boolean =>
  loadedRequest?.documentUrl === url && loadedRequest.server === server;

export const isDocumentViewerGuest = (webContents: WebContents): boolean =>
  !!documentViewerWindow &&
  !documentViewerWindow.isDestroyed() &&
  webContents.hostWebContents?.id === documentViewerWindow.webContents.id;

/**
 * Only PDFs need an embedded view. A markdown page gets none, because a script
 * in it could use one to read local files or the workspace's session.
 */
const needsEmbeddedView = ({ documentFormat }: DocumentRequest): boolean =>
  documentFormat !== 'markdown';

/** Set while a page is loading; see `openDocumentViewerWindow`. */
let pendingCreation: Promise<void> | null = null;

/** Centred on the display nearest the main window. */
const getDefaultBounds = async (): Promise<{
  width: number;
  height: number;
  x: number;
  y: number;
}> => {
  const mainWindow = await getRootWindow();
  const winBounds = mainWindow.getNormalBounds();

  const actualScreen = screen.getDisplayNearestPoint({
    x: winBounds.x + winBounds.width / 2,
    y: winBounds.y + winBounds.height / 2,
  });

  const width = Math.round(
    actualScreen.workAreaSize.width * WINDOW_SIZE_MULTIPLIER
  );
  const height = Math.round(
    actualScreen.workAreaSize.height * WINDOW_SIZE_MULTIPLIER
  );
  const x = Math.round(
    (actualScreen.workArea.width - width) / 2 + actualScreen.workArea.x
  );
  const y = Math.round(
    (actualScreen.workArea.height - height) / 2 + actualScreen.workArea.y
  );

  return { width, height, x, y };
};

/** Linux can report a forced crash to the user, but not a kill. */
const endRenderer = (webContents: WebContents): void => {
  const pid = webContents.getOSProcessId();
  if (process.platform === 'linux' && pid > 0) {
    try {
      process.kill(pid, 'SIGKILL');
      return;
    } catch {
      // The process is on its way out, or not ours to kill.
    }
  }
  webContents.forcefullyCrashRenderer();
};

/**
 * Loads a new page, in a new process, for each document. A page renders content
 * from other users, so nothing that runs in it may see the next document.
 */
const loadPage = async (
  window: BrowserWindow,
  request: DocumentRequest
): Promise<void> => {
  const { webContents } = window;
  const hasPage = !!loadedRequest && !webContents.isCrashed();
  loadedRequest = null;
  if (hasPage) {
    await new Promise<void>((resolve) => {
      const done = (): void => {
        webContents.removeListener('render-process-gone', done);
        webContents.removeListener('destroyed', done);
        resolve();
      };
      webContents.on('render-process-gone', done);
      webContents.on('destroyed', done);
      endRenderer(webContents);
    });
  }
  if (window.isDestroyed()) return;

  loadedRequest = request;
  await window.loadFile(
    path.join(app.getAppPath(), 'app/document-viewer-window.html'),
    {
      query: {
        transparent: String(isMac && select(selectIsTransparencyEnabled)),
        ...toQuery(request),
      },
    }
  );
};

/** Only the page of a PDF gets a view, on the session of its workspace. */
const canEmbed = (partition: string): boolean =>
  !!loadedRequest &&
  needsEmbeddedView(loadedRequest) &&
  partition === toQuery(loadedRequest).partition;

const buildDocumentViewerWindow = async (
  request: DocumentRequest,
  focusOnShow: boolean
): Promise<void> => {
  const { width, height, x, y } = await getDefaultBounds();

  // Where the reader last left this window, falling back to centred on the
  // display nearest the main window.
  const savedBounds = getSavedWindowBounds('documentViewer');

  // Native appearance and the renderer must agree on the first paint.
  const isTransparencyEnabled = isMac && select(selectIsTransparencyEnabled);

  const openedWindow = new BrowserWindow({
    ...(savedBounds ?? { width, height, x, y }),
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    title: 'Document - Rocket.Chat',
    // The toolbar doubles as the title bar wherever the platform allows it, so
    // the window shows one header instead of a native title bar stacked on an
    // in-app one.
    ...getTitleBarOptions(),
    ...NOT_FULL_SCREENABLE,
    ...(isMac
      ? getRootWindowAppearanceOptions({
          platform: process.platform,
          isTransparentWindowEnabled: isTransparencyEnabled,
          shouldUseDarkColors: nativeTheme.shouldUseDarkColors,
        })
      : {}),
    webPreferences: {
      // The page renders content from other users, so it gets only what its
      // preload exposes.
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: path.join(app.getAppPath(), 'app/preload/document-viewer.js'),
      // A PDF renders in a <webview> on the server's session. Which page gets
      // one is decided in `will-attach-webview`.
      webviewTag: true,
    },
    show: false,
  });
  documentViewerWindow = openedWindow;

  // Listeners come before the load: ready-to-show can fire while loadFile is
  // still pending, and a listener attached after the await would miss it.
  documentViewerWindow.once('ready-to-show', () => {
    documentViewerWindow?.setTitle(
      `${i18next.t('documentViewer.windowTitle')} - ${packageJsonInformation.productName}`
    );
    if (focusOnShow) {
      documentViewerWindow?.show();
    } else {
      documentViewerWindow?.showInactive();
    }
  });

  documentViewerWindow.on('closed', () => {
    if (documentViewerWindow === openedWindow) documentViewerWindow = null;
  });

  // The page must not be able to keep its window open.
  documentViewerWindow.webContents.on('will-prevent-unload', (event) => {
    event.preventDefault();
  });
  // Not even a reload: the page can change its own address to another file.
  documentViewerWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  documentViewerWindow.webContents.on(
    'will-attach-webview',
    (event, webPreferences, params) => {
      if (!canEmbed(params.partition)) {
        event.preventDefault();
        return;
      }
      delete webPreferences.preload;
      webPreferences.nodeIntegration = false;
      webPreferences.nodeIntegrationInSubFrames = false;
      webPreferences.contextIsolation = true;
      webPreferences.sandbox = true;
      webPreferences.webSecurity = true;
    }
  );

  watchWindowBounds('documentViewer', documentViewerWindow);
  watchWindowControls(documentViewerWindow);

  documentViewerWindow.webContents.setWindowOpenHandler(() => ({
    action: 'deny',
  }));

  await loadPage(documentViewerWindow, request);
};

/**
 * Shows a document, reusing the open window when there is one.
 *
 * One window rather than one per document: a reader opening a second file
 * almost always means "instead of", and a pile of identical windows is worse
 * than a single one that follows them.
 */
export const openDocumentViewerWindow = async (
  request: DocumentRequest,
  focusOnShow = true
): Promise<void> => {
  currentDocumentRequest = request;
  // Building one awaits the main window before the module variable is
  // assigned, so two documents opened in quick succession would each build a
  // window and the second would orphan the first — visible, untracked, and
  // impossible to close from its own channel.
  // A loop, because another waiting request can start a load of its own.
  // eslint-disable-next-line no-await-in-loop
  while (pendingCreation) await pendingCreation.catch(() => undefined);
  // A later request took over while this one waited.
  if (currentDocumentRequest !== request) return;

  if (documentViewerWindow && !documentViewerWindow.isDestroyed()) {
    if (focusOnShow) focusSecondaryWindow(documentViewerWindow);
    pendingCreation = loadPage(documentViewerWindow, request);
  } else {
    loadedRequest = null;
    pendingCreation = buildDocumentViewerWindow(request, focusOnShow);
  }

  try {
    await pendingCreation;
  } finally {
    pendingCreation = null;
  }
};

export const startDocumentViewerWindowHandler = (): void => {
  app.on('before-quit', () => {
    isAppQuitting = true;
  });

  // Every entry point already dispatches this — the page asking to open a PDF,
  // and the main process intercepting a markdown download — so hooking it here
  // redirects all of them at once. An empty url is the old in-pane viewer's way
  // of saying "closed", and has nothing to open.
  listen(SERVER_DOCUMENT_VIEWER_OPEN_URL, ({ payload }) => {
    if (!payload.documentUrl) return;
    openDocumentViewerWindow(payload as DocumentRequest).catch((error) => {
      console.error('Could not open the document viewer:', error);
    });
  });

  handle('document-viewer-window/close-requested', async () => {
    documentViewerWindow?.close();
  });

  handle('document-viewer-window/open-link', async (_webContents, url) => {
    if (!LINK_PROTOCOLS.includes(new URL(url).protocol)) {
      throw new Error('Link protocol not allowed');
    }

    await shell.openExternal(url);
  });

  handle(
    'document-viewer-window/save-document',
    async (_webContents, url, server) => {
      if (
        !documentViewerWindow ||
        documentViewerWindow.isDestroyed() ||
        !loadedRequest
      ) {
        return { success: false, error: 'The document viewer is not open' };
      }

      if (!isOpenDocument(url, server)) return { success: false };

      return saveDocument(documentViewerWindow, toQuery(loadedRequest));
    }
  );

  watchSecondaryWindowTransparency({
    getWindow: () => documentViewerWindow,
    reopen: async () => {
      if (currentDocumentRequest) {
        await openDocumentViewerWindow(currentDocumentRequest, false);
      }
    },
    isQuitting: () => isAppQuitting,
    waitForCreation: () => pendingCreation,
  });

  onWindowBoundsReset('documentViewer', async () => {
    if (!documentViewerWindow || documentViewerWindow.isDestroyed()) return;
    documentViewerWindow.setBounds(await getDefaultBounds());
  });
};
