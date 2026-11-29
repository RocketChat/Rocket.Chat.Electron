import path from 'path';

import type { Event } from 'electron';
import { app, BrowserWindow, screen, nativeTheme } from 'electron';
import i18next from 'i18next';

import { setAgentViewOpener } from '../agent/main/views';
import { packageJsonInformation } from '../app/main/app';
import { dispatch, listen, select, watch } from '../store';
import type { RootState } from '../store/rootReducer';
import {
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
  SIDE_BAR_ADD_NEW_SERVER_CLICKED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
  SIDE_BAR_SERVER_SELECTED,
} from '../ui/actions';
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
  WINDOW_DEFAULT_HEIGHT,
  WINDOW_DEFAULT_WIDTH,
  WINDOW_MIN_HEIGHT,
  WINDOW_MIN_WIDTH,
} from './constants';

const t = i18next.t.bind(i18next);

const isMac = process.platform === 'darwin';

let agentWindow: BrowserWindow | null = null;

let isAppQuitting = false;

/** Set while a window is being built; see `createAgentWindow`. */
let pendingCreation: Promise<void> | null = null;

const isAgentWindowOpen = (): boolean =>
  !!agentWindow && !agentWindow.isDestroyed();

/**
 * Centred on the display nearest the main window, sized to the default but never
 * larger than the work area of the display it opens on.
 */
const getDefaultBounds = async () => {
  const mainWindow = await getRootWindow();
  const winBounds = mainWindow.getNormalBounds();

  const actualScreen = screen.getDisplayNearestPoint({
    x: winBounds.x + winBounds.width / 2,
    y: winBounds.y + winBounds.height / 2,
  });

  const width = Math.min(actualScreen.workAreaSize.width, WINDOW_DEFAULT_WIDTH);
  const height = Math.min(
    actualScreen.workAreaSize.height,
    WINDOW_DEFAULT_HEIGHT
  );
  const x = Math.round(
    (actualScreen.workArea.width - width) / 2 + actualScreen.workArea.x
  );
  const y = Math.round(
    (actualScreen.workArea.height - height) / 2 + actualScreen.workArea.y
  );

  return { width, height, x, y };
};

const buildAgentWindow = async (): Promise<void> => {
  const defaultBounds = await getDefaultBounds();
  const savedBounds = getSavedWindowBounds('agent');

  // Native appearance and the renderer must agree on the first paint.
  const isTransparencyEnabled =
    isMac &&
    select(
      ({ isTransparentWindowEnabled }: RootState) => isTransparentWindowEnabled
    );

  agentWindow = new BrowserWindow({
    ...(savedBounds ?? defaultBounds),
    minWidth: WINDOW_MIN_WIDTH,
    minHeight: WINDOW_MIN_HEIGHT,
    title: 'Agent - Rocket.Chat',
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
      nodeIntegration: true,
      contextIsolation: false,
    },
    show: false,
  });

  agentWindow.loadFile(path.join(app.getAppPath(), 'app/agent-window.html'), {
    query: { transparent: String(isTransparencyEnabled) },
  });

  agentWindow.once('ready-to-show', () => {
    agentWindow?.setTitle(
      `${t('agent.title')} - ${packageJsonInformation.productName}`
    );
    agentWindow?.show();
  });

  const openedWindow = agentWindow;
  agentWindow.on('closed', () => {
    if (agentWindow === openedWindow) agentWindow = null;
  });

  agentWindow.webContents.on('will-navigate', (event: Event, url: string) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
    }
  });

  watchWindowBounds('agent', agentWindow);
  watchWindowControls(agentWindow);

  agentWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
};

/**
 * Opens the window, or focuses the one already open. Every caller comes through
 * here, so two opens in quick succession never build two windows.
 */
const createAgentWindow = async (): Promise<void> => {
  if (pendingCreation) await pendingCreation;

  if (agentWindow && !agentWindow.isDestroyed()) {
    focusSecondaryWindow(agentWindow);
    return;
  }

  pendingCreation = buildAgentWindow().finally(() => {
    pendingCreation = null;
  });
  await pendingCreation;
};

const closeAgentWindow = () => {
  if (isAgentWindowOpen()) agentWindow?.close();
};

const showRootWindow = async () => {
  const rootWindow = await getRootWindow();
  rootWindow.show();
  rootWindow.focus();
};

/** Takes the main window off the agent view, back to a server or the add-server page. */
const leaveAgentViewInMainWindow = () => {
  if (select(({ currentView }: RootState) => currentView) !== 'agent') return;
  const firstServerUrl = select(({ servers }: RootState) => servers[0]?.url);
  if (firstServerUrl) {
    dispatch({ type: SIDE_BAR_SERVER_SELECTED, payload: firstServerUrl });
    return;
  }
  dispatch({ type: SIDE_BAR_ADD_NEW_SERVER_CLICKED });
};

export const startAgentWindowHandler = (): void => {
  app.on('before-quit', () => {
    isAppQuitting = true;
  });

  // A hand-off with no view attached opens the agent where the reader last had it.
  setAgentViewOpener(() => {
    if (isAgentWindowOpen() || pendingCreation) {
      void createAgentWindow();
      return;
    }
    dispatch({ type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED });
  });

  listen(AGENT_VIEW_OPEN_IN_WINDOW_CLICKED, () => {
    void createAgentWindow();
  });

  // The view lives in one place at a time: showing it in the main window closes its window.
  listen(AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED, () => {
    closeAgentWindow();
    void showRootWindow();
  });

  listen(SIDE_BAR_AGENT_BUTTON_CLICKED, closeAgentWindow);

  // The agent is a Developer Mode feature, so turning that off puts it away everywhere.
  watch(
    ({ isDeveloperModeEnabled }: RootState) => isDeveloperModeEnabled,
    (isEnabled) => {
      if (isEnabled) return;
      closeAgentWindow();
      leaveAgentViewInMainWindow();
    }
  );

  watchSecondaryWindowTransparency({
    getWindow: () => agentWindow,
    reopen: createAgentWindow,
    isQuitting: () => isAppQuitting,
    waitForCreation: () => pendingCreation,
  });

  onWindowBoundsReset('agent', async () => {
    if (!agentWindow || agentWindow.isDestroyed()) return;
    agentWindow.setBounds(await getDefaultBounds());
  });
};
