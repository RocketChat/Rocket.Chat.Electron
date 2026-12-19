import path from 'path';

import type { MenuItemConstructorOptions } from 'electron';
import { Menu, app, shell, BrowserWindow } from 'electron';
import i18next from 'i18next';
import { createSelector, createStructuredSelector } from 'reselect';

import { relaunchApp } from '../../app/main/app';
import { DOWNLOADS_SIMULATION_REQUESTED } from '../../downloads/actions';
import { loggers } from '../../logging/scopes';
import { CERTIFICATES_CLEARED } from '../../navigation/actions';
import { withoutUrlSecretsInText } from '../../servers/withoutUrlSecrets';
import { dispatch, select, Service } from '../../store';
import type { RootState } from '../../store/rootReducer';
import {
  UPDATES_CHECK_FOR_UPDATES_REQUESTED,
  UPDATES_SIMULATION_REQUESTED,
} from '../../updates/actions';
import * as urls from '../../urls';
import { openExternal } from '../../utils/browserLauncher';
import { openVideoCallWebviewDevTools } from '../../videoCallWindow/ipc';
import {
  APP_MENU_TRIGGERED,
  CLEAR_CACHE_TRIGGERED,
  MENU_BAR_ADD_NEW_SERVER_CLICKED,
  MENU_BAR_FIND_IN_PAGE_CLICKED,
  MENU_BAR_SELECT_SERVER_CLICKED,
  MENU_BAR_SET_NAVIGATION_LAYOUT_CLICKED,
  MENU_BAR_TOGGLE_IS_MENU_BAR_ENABLED_CLICKED,
  MENU_BAR_TOGGLE_IS_SHOW_WINDOW_ON_UNREAD_CHANGED_ENABLED_CLICKED,
  MENU_BAR_TOGGLE_IS_TRAY_ICON_ENABLED_CLICKED,
  MENU_BAR_TOGGLE_IS_CONTEXT_MENU_ENABLED_CLICKED,
  MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
  MENU_BAR_TOGGLE_IS_VIDEO_CALL_DEVTOOLS_AUTO_OPEN_ENABLED_CLICKED,
  OPEN_SERVER_INFO_MODAL,
  SERVER_CONTEXT_MENU_TRIGGERED,
  SERVER_SWITCHER_MENU_TRIGGERED,
  SET_PRESENCE_DISCONNECTION_SIMULATED,
  SIDE_BAR_ADD_NEW_SERVER_CLICKED,
  SIDE_BAR_DOWNLOADS_BUTTON_CLICKED,
  SIDE_BAR_SERVER_COPY_URL,
  SIDE_BAR_SERVER_FORCE_RELOAD,
  SIDE_BAR_SERVER_OPEN_DEV_TOOLS,
  SIDE_BAR_SERVER_RELOAD,
  SIDE_BAR_SERVER_REMOVE,
  SIDE_BAR_SERVER_TOGGLE_MUTE,
  SIDE_BAR_SETTINGS_BUTTON_CLICKED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
  WEBVIEW_SERVER_RELOADED,
  WEBVIEW_ZOOM_LEVEL_CHANGED,
  WINDOW_BOUNDS_RESET,
  ZOOM_POPOVER_BUTTON_CLICKED,
} from '../actions';
import type { ZoomChange } from '../common';
import { formatServerTitle } from '../components/utils/formatServerTitle';
import {
  selectIsAddNewServersEnabled,
  selectIsContextMenuEnabled,
  selectIsDeveloperModeEnabled,
} from '../selectors';
import { askForAppDataReset } from './dialogs';
import { getRootWindow } from './rootWindow';
import { getWebContentsByServerUrl } from './serverView';
import { terminateIfUnresponsive } from './serverView/hangRecovery';
import { clearUiOverride } from './serverView/uiOverride';
import { updateUiPreviewWithDialog } from './serverView/uiPreview';

const t = i18next.t.bind(i18next);

const on = (
  condition: boolean,
  getMenuItems: () => MenuItemConstructorOptions[]
): MenuItemConstructorOptions[] => (condition ? getMenuItems() : []);

const createSimulationMenuItems = (
  isPresenceDisconnectionSimulated: boolean
): MenuItemConstructorOptions[] => [
  {
    id: 'simulateUpdate',
    label: t('menus.simulateUpdate'),
    click: async () => {
      const browserWindow = await getRootWindow();

      if (!browserWindow.isVisible()) {
        browserWindow.showInactive();
      }
      browserWindow.focus();
      dispatch({ type: UPDATES_SIMULATION_REQUESTED });
    },
  },
  {
    id: 'simulateDownload',
    label: t('menus.simulateDownload'),
    click: async () => {
      const browserWindow = await getRootWindow();

      if (!browserWindow.isVisible()) {
        browserWindow.showInactive();
      }
      browserWindow.focus();
      dispatch({ type: DOWNLOADS_SIMULATION_REQUESTED });
    },
  },
  {
    id: 'simulateDisconnected',
    label: t('menus.simulateDisconnected'),
    type: 'checkbox',
    checked: isPresenceDisconnectionSimulated,
    click: async () => {
      const browserWindow = await getRootWindow();

      if (!browserWindow.isVisible()) {
        browserWindow.showInactive();
      }
      browserWindow.focus();
      dispatch({
        type: SET_PRESENCE_DISCONNECTION_SIMULATED,
        payload: !isPresenceDisconnectionSimulated,
      });
    },
  },
];

// The layout shortcut advances through tabs → sidebar → hidden → tabs. It is
// shown on whichever radio is the *next* step, so pressing it (or clicking that
// item) moves the cycle forward one place.
const NAVIGATION_LAYOUT_CYCLE = ['tabs', 'sidebar', 'hidden'] as const;

const nextNavigationLayoutAccelerator = (
  current: RootState['navigationLayout'],
  layout: (typeof NAVIGATION_LAYOUT_CYCLE)[number]
): string | undefined => {
  const nextLayout =
    NAVIGATION_LAYOUT_CYCLE[
      (NAVIGATION_LAYOUT_CYCLE.indexOf(current) + 1) %
        NAVIGATION_LAYOUT_CYCLE.length
    ];
  if (layout !== nextLayout) {
    return undefined;
  }
  return process.platform === 'darwin' ? 'Shift+Command+S' : 'Ctrl+Shift+S';
};

const selectAddServersDeps = createStructuredSelector({
  isAddNewServersEnabled: selectIsAddNewServersEnabled,
});

/**
 * macOS only, and deliberately the system panel rather than anything of ours:
 * every Mac app has this item in the same place, and the version and copyright
 * it shows come from the bundle. Windows and Linux have no such convention, so
 * they get no About item at all — the version lives in the settings window's
 * Advanced section instead.
 */
const createAboutMenuItem = (): MenuItemConstructorOptions => ({
  id: 'about',
  label: t('menus.about', { appName: app.name }),
  click: () => {
    app.showAboutPanel();
  },
});

const createAddNewServerMenuItem = (): MenuItemConstructorOptions => ({
  id: 'addNewServer',
  label: t('menus.addNewServer'),
  accelerator: 'CommandOrControl+N',
  click: async () => {
    const browserWindow = await getRootWindow();

    if (!browserWindow.isVisible()) {
      browserWindow.showInactive();
    }
    browserWindow.focus();
    dispatch({ type: MENU_BAR_ADD_NEW_SERVER_CLICKED });
  },
});

const createDisableGpuMenuItem = (): MenuItemConstructorOptions => ({
  id: 'disableGpu',
  label: t('menus.disableGpu'),
  enabled: !app.commandLine.hasSwitch('disable-gpu'),
  click: () => {
    relaunchApp('--disable-gpu');
  },
});

const createQuitMenuItem = (): MenuItemConstructorOptions => ({
  id: 'quit',
  label: t('menus.quit', { appName: app.name }),
  accelerator: 'CommandOrControl+Q',
  click: () => {
    app.quit();
  },
});

const selectAdjacentServer = async (
  servers: RootState['servers'],
  currentView: RootState['currentView'],
  direction: 1 | -1
): Promise<void> => {
  if (servers.length === 0) {
    return;
  }

  const currentIndex =
    typeof currentView === 'object'
      ? servers.findIndex((server) => server.url === currentView.url)
      : -1;
  const nextIndex =
    currentIndex === -1
      ? 0
      : (currentIndex + direction + servers.length) % servers.length;

  const browserWindow = await getRootWindow();

  if (!browserWindow.isVisible()) {
    browserWindow.showInactive();
  }
  browserWindow.focus();
  dispatch({
    type: MENU_BAR_SELECT_SERVER_CLICKED,
    payload: servers[nextIndex].url,
  });
};

export const createAppMenu = createSelector(
  selectAddServersDeps,
  ({ isAddNewServersEnabled }): MenuItemConstructorOptions => ({
    id: 'appMenu',
    label: process.platform === 'darwin' ? app.name : t('menus.fileMenu'),
    submenu: [
      ...on(process.platform === 'darwin', () => [
        createAboutMenuItem(),
        { type: 'separator' },
        {
          id: 'preferences',
          label: t('menus.preferences'),
          accelerator: 'Command+,',
          click: async () => {
            const browserWindow = await getRootWindow();

            if (!browserWindow.isVisible()) {
              browserWindow.showInactive();
            }
            browserWindow.focus();
            dispatch({ type: SIDE_BAR_SETTINGS_BUTTON_CLICKED });
          },
        },
        { type: 'separator' },
        {
          id: 'services',
          label: t('menus.services'),
          role: 'services',
        },
        { type: 'separator' },
        {
          id: 'hide',
          label: t('menus.hide', { appName: app.name }),
          role: 'hide',
        },
        {
          id: 'hideOthers',
          label: t('menus.hideOthers'),
          role: 'hideOthers',
        },
        {
          id: 'unhide',
          label: t('menus.unhide'),
          role: 'unhide',
        },
        { type: 'separator' },
      ]),
      ...on(process.platform !== 'darwin' && isAddNewServersEnabled, () => [
        createAddNewServerMenuItem(),
        { type: 'separator' },
      ]),
      createDisableGpuMenuItem(),
      { type: 'separator' },
      createQuitMenuItem(),
    ],
  })
);

export const createEditMenu = createSelector(
  (_: RootState) => undefined,
  (): MenuItemConstructorOptions => ({
    id: 'editMenu',
    label: t('menus.editMenu'),
    submenu: [
      {
        id: 'undo',
        label: t('menus.undo'),
        role: 'undo',
      },
      {
        id: 'redo',
        label: t('menus.redo'),
        role: 'redo',
      },
      { type: 'separator' },
      {
        id: 'cut',
        label: t('menus.cut'),
        role: 'cut',
      },
      {
        id: 'copy',
        label: t('menus.copy'),
        role: 'copy',
      },
      {
        id: 'paste',
        label: t('menus.paste'),
        role: 'paste',
      },
      {
        id: 'selectAll',
        label: t('menus.selectAll'),
        role: 'selectAll',
      },
      { type: 'separator' },
      {
        id: 'findInPage',
        label: t('menus.findInPage'),
        accelerator: 'CommandOrControl+F',
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({ type: MENU_BAR_FIND_IN_PAGE_CLICKED });
        },
      },
    ],
  })
);

const selectViewDeps = createStructuredSelector({
  currentView: ({ currentView }: RootState) => currentView,
  isTrayIconEnabled: ({ isTrayIconEnabled }: RootState) => isTrayIconEnabled,
  isMenuBarEnabled: ({ isMenuBarEnabled }: RootState) => isMenuBarEnabled,
  isContextMenuEnabled: selectIsContextMenuEnabled,
  isContextMenuLocked: ({ isContextMenuEnabledOverride }: RootState) =>
    isContextMenuEnabledOverride !== null,
  rootWindowState: ({ rootWindowState }: RootState) => rootWindowState,
  navigationLayout: ({ navigationLayout }: RootState) => navigationLayout,
});

const getCurrentView = async () => {
  const browserWindow = await getRootWindow();

  if (!browserWindow.isVisible()) {
    browserWindow.showInactive();
  }
  browserWindow.focus();
  return select(({ currentView }) => currentView);
};

const getCurrentViewWebcontents = async () => {
  const currentView = await getCurrentView();
  const url = typeof currentView === 'object' ? currentView.url : null;
  if (!url) {
    return null;
  }
  return getWebContentsByServerUrl(url);
};

const MIN_ZOOM_LEVEL = -9;
const MAX_ZOOM_LEVEL = 9;

// The View menu, its shortcuts and the titlebar zoom popover all change the
// zoom of the active workspace here, one level per step.
export const changeZoomLevel = async (change: ZoomChange): Promise<void> => {
  const currentView = await getCurrentView();
  if (typeof currentView !== 'object') {
    return;
  }
  const guestWebContents = getWebContentsByServerUrl(currentView.url);
  if (!guestWebContents) {
    return;
  }

  const zoomLevel =
    change === 'reset'
      ? 0
      : Math.min(
          MAX_ZOOM_LEVEL,
          Math.max(
            MIN_ZOOM_LEVEL,
            guestWebContents.getZoomLevel() + (change === 'in' ? 1 : -1)
          )
        );
  guestWebContents.setZoomLevel(zoomLevel);
  dispatch({
    type: WEBVIEW_ZOOM_LEVEL_CHANGED,
    payload: { url: currentView.url, zoomLevel },
  });
};

export const createViewMenu = createSelector(
  selectViewDeps,
  ({
    currentView,
    isTrayIconEnabled,
    isMenuBarEnabled,
    isContextMenuEnabled,
    isContextMenuLocked,
    rootWindowState,
    navigationLayout,
  }): MenuItemConstructorOptions => ({
    id: 'viewMenu',
    label: t('menus.viewMenu'),
    submenu: [
      {
        id: 'reload',
        label: t('menus.reload'),
        accelerator: 'CommandOrControl+R',
        enabled: typeof currentView === 'object' && !!currentView.url,
        click: async () => {
          const currentView = await getCurrentView();
          const guestWebContents =
            typeof currentView === 'object' && currentView.url
              ? getWebContentsByServerUrl(currentView.url)
              : null;
          if (
            guestWebContents &&
            typeof currentView === 'object' &&
            (await terminateIfUnresponsive(guestWebContents))
          ) {
            guestWebContents.loadURL(currentView.url).catch((error) => {
              console.error(
                'Failed to reload unresponsive server view:',
                withoutUrlSecretsInText(String(error))
              );
            });
          } else {
            guestWebContents?.reload();
          }
          if (typeof currentView === 'object' && !!currentView.url) {
            dispatch({
              type: WEBVIEW_SERVER_RELOADED,
              payload: { url: currentView.url },
            });
          }
        },
      },
      {
        id: 'reloadClearingCache',
        label: t('menus.reloadClearingCache'),
        enabled: typeof currentView === 'object' && !!currentView.url,
        click: async () => {
          const guestWebContents = await getCurrentViewWebcontents();
          if (guestWebContents)
            dispatch({
              type: CLEAR_CACHE_TRIGGERED,
              payload: guestWebContents.id,
            });
          const currentView = await getCurrentView();
          if (typeof currentView === 'object' && !!currentView.url) {
            dispatch({
              type: WEBVIEW_SERVER_RELOADED,
              payload: { url: currentView.url },
            });
          }
        },
      },
      {
        id: 'openDevTools',
        label: t('menus.openDevTools'),
        enabled: typeof currentView === 'object' && !!currentView.url,
        accelerator:
          process.platform === 'darwin' ? 'Command+Alt+I' : 'Ctrl+Shift+I',
        click: async () => {
          const guestWebContents = await getCurrentViewWebcontents();
          guestWebContents?.toggleDevTools();
        },
      },
      {
        id: 'openDevToolsOnAllWindows',
        label: t('menus.openDevToolsOnAllWindows'),
        enabled: typeof currentView === 'object' && !!currentView.url,
        accelerator:
          process.platform === 'darwin' ? 'Command+Alt+G' : 'Ctrl+Shift+G',
        click: async () => {
          const windows = BrowserWindow.getAllWindows();
          windows.forEach((window) => {
            window.webContents.toggleDevTools();
          });
        },
      },
      {
        id: 'restoreServerUi',
        label: t('menus.restoreServerUi'),
        enabled: typeof currentView === 'object' && !!currentView.url,
        click: async () => {
          const currentView = await getCurrentView();
          if (typeof currentView === 'object' && !!currentView.url) {
            await clearUiOverride(currentView.url);
          }
        },
      },
      { type: 'separator' },
      {
        id: 'back',
        label: t('menus.back'),
        enabled: typeof currentView === 'object' && !!currentView.url,
        accelerator: process.platform === 'darwin' ? 'Command+[' : 'Alt+Left',
        click: async () => {
          const guestWebContents = await getCurrentViewWebcontents();
          guestWebContents?.goBack();
        },
      },
      {
        id: 'forward',
        label: t('menus.forward'),
        enabled: typeof currentView === 'object' && !!currentView.url,
        accelerator: process.platform === 'darwin' ? 'Command+]' : 'Alt+Right',
        click: async () => {
          const guestWebContents = await getCurrentViewWebcontents();
          guestWebContents?.goForward();
        },
      },
      { type: 'separator' },
      {
        id: 'showTrayIcon',
        label: t('menus.showTrayIcon'),
        type: 'checkbox',
        checked: isTrayIconEnabled,
        accelerator:
          process.platform === 'darwin' ? 'Shift+Command+T' : 'Ctrl+Shift+T',
        click: ({ checked }) => {
          setTimeout(() => {
            dispatch({
              type: MENU_BAR_TOGGLE_IS_TRAY_ICON_ENABLED_CLICKED,
              payload: checked,
            });
          }, 10);
        },
      },
      {
        id: 'enableContextMenu',
        label: t('menus.enableContextMenu'),
        type: 'checkbox',
        checked: isContextMenuEnabled,
        enabled: !isContextMenuLocked,
        click: ({ checked }) => {
          dispatch({
            type: MENU_BAR_TOGGLE_IS_CONTEXT_MENU_ENABLED_CLICKED,
            payload: checked,
          });
        },
      },
      ...on(process.platform === 'darwin', () => [
        {
          id: 'showFullScreen',
          label: t('menus.showFullScreen'),
          type: 'checkbox',
          checked: rootWindowState.fullscreen,
          accelerator: 'Control+Command+F',
          click: async ({ checked: enabled }) => {
            const browserWindow = await getRootWindow();

            if (!browserWindow.isVisible()) {
              browserWindow.showInactive();
            }
            browserWindow.focus();
            browserWindow.setFullScreen(enabled);
          },
        },
      ]),
      ...on(process.platform !== 'darwin', () => [
        {
          id: 'showMenuBar',
          label: t('menus.showMenuBar'),
          type: 'checkbox',
          checked: isMenuBarEnabled,
          accelerator: 'Ctrl+Shift+M',
          click: async ({ checked }) => {
            const browserWindow = await getRootWindow();

            if (!browserWindow.isVisible()) {
              browserWindow.showInactive();
            }
            browserWindow.focus();
            dispatch({
              type: MENU_BAR_TOGGLE_IS_MENU_BAR_ENABLED_CLICKED,
              payload: checked,
            });
          },
        },
      ]),
      { type: 'separator' },
      {
        id: 'workspaceSwitcherHeader',
        label: t('menus.workspaceSwitcher'),
        enabled: false,
      },
      {
        id: 'workspaceTabs',
        label: t('menus.workspaceTabs'),
        type: 'radio',
        checked: navigationLayout === 'tabs',
        accelerator: nextNavigationLayoutAccelerator(navigationLayout, 'tabs'),
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({
            type: MENU_BAR_SET_NAVIGATION_LAYOUT_CLICKED,
            payload: 'tabs',
          });
        },
      },
      {
        id: 'workspaceBar',
        label: t('menus.workspaceBar'),
        type: 'radio',
        checked: navigationLayout === 'sidebar',
        accelerator: nextNavigationLayoutAccelerator(
          navigationLayout,
          'sidebar'
        ),
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({
            type: MENU_BAR_SET_NAVIGATION_LAYOUT_CLICKED,
            payload: 'sidebar',
          });
        },
      },
      {
        id: 'workspaceHidden',
        label: t('menus.workspaceHidden'),
        type: 'radio',
        checked: navigationLayout === 'hidden',
        accelerator: nextNavigationLayoutAccelerator(
          navigationLayout,
          'hidden'
        ),
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({
            type: MENU_BAR_SET_NAVIGATION_LAYOUT_CLICKED,
            payload: 'hidden',
          });
        },
      },
      { type: 'separator' },
      {
        id: 'resetZoom',
        label: t('menus.resetZoom'),
        accelerator: 'CommandOrControl+0',
        click: () => changeZoomLevel('reset'),
      },
      {
        id: 'resetWindowBounds',
        label: t('menus.resetWindowBounds'),
        click: () => {
          dispatch({ type: WINDOW_BOUNDS_RESET });
        },
      },
      {
        id: 'zoomIn',
        label: t('menus.zoomIn'),
        accelerator: 'CommandOrControl+=',
        click: () => changeZoomLevel('in'),
      },
      {
        id: 'zoomOut',
        label: t('menus.zoomOut'),
        accelerator: 'CommandOrControl+-',
        click: () => changeZoomLevel('out'),
      },
    ],
  })
);

const selectWindowDeps = createStructuredSelector({
  servers: ({ servers }: RootState) => servers,
  currentView: ({ currentView }: RootState) => currentView,
  isDownloadsWindowOpen: ({ isDownloadsWindowOpen }: RootState) =>
    isDownloadsWindowOpen,
  isSettingsWindowOpen: ({ isSettingsWindowOpen }: RootState) =>
    isSettingsWindowOpen,
  isShowWindowOnUnreadChangedEnabled: ({
    isShowWindowOnUnreadChangedEnabled,
  }: RootState) => isShowWindowOnUnreadChangedEnabled,
  isAddNewServersEnabled: selectIsAddNewServersEnabled,
  isDeveloperModeEnabled: selectIsDeveloperModeEnabled,
  isAgentPanelOpen: ({ isAgentPanelOpen }: RootState) => isAgentPanelOpen,
  isUpdatingAllowed: ({ isUpdatingAllowed }: RootState) => isUpdatingAllowed,
  isUpdatingEnabled: ({ isUpdatingEnabled }: RootState) => isUpdatingEnabled,
  updateStore: ({ updateStore }: RootState) => updateStore,
  isPresenceDisconnectionSimulated: ({
    isPresenceDisconnectionSimulated,
  }: RootState) => isPresenceDisconnectionSimulated,
});

export const createWindowMenu = createSelector(
  selectWindowDeps,
  ({
    servers,
    currentView,
    isDownloadsWindowOpen,
    isSettingsWindowOpen,
    isShowWindowOnUnreadChangedEnabled,
    isAddNewServersEnabled,
  }): MenuItemConstructorOptions => ({
    id: 'windowMenu',
    label: t('menus.windowMenu'),
    role: 'windowMenu',
    submenu: [
      ...on(process.platform === 'darwin' && isAddNewServersEnabled, () => [
        {
          id: 'addNewServer',
          label: t('menus.addNewServer'),
          accelerator: 'CommandOrControl+N',
          click: async () => {
            const browserWindow = await getRootWindow();

            if (!browserWindow.isVisible()) {
              browserWindow.showInactive();
            }
            browserWindow.focus();
            dispatch({ type: MENU_BAR_ADD_NEW_SERVER_CLICKED });
          },
        },
        { type: 'separator' },
      ]),
      ...on(servers.length > 0, () => [
        ...servers.map(
          (server, i): MenuItemConstructorOptions => ({
            id: server.url,
            type:
              typeof currentView === 'object' && currentView.url === server.url
                ? 'checkbox'
                : 'normal',
            label: server.title?.replace(/&/g, '&&'),
            checked:
              typeof currentView === 'object' && currentView.url === server.url,
            accelerator: `CommandOrControl+${i + 1}`,
            click: async () => {
              const browserWindow = await getRootWindow();

              if (!browserWindow.isVisible()) {
                browserWindow.showInactive();
              }
              browserWindow.focus();
              setTimeout(() => {
                dispatch({
                  type: MENU_BAR_SELECT_SERVER_CLICKED,
                  payload: server.url,
                });
              }, 100);
            },
          })
        ),
        {
          id: 'nextWorkspace',
          label: t('menus.nextWorkspace'),
          visible: false,
          accelerator: 'CommandOrControl+Tab',
          click: async () => {
            await selectAdjacentServer(servers, currentView, 1);
          },
        },
        {
          id: 'previousWorkspace',
          label: t('menus.previousWorkspace'),
          visible: false,
          accelerator: 'CommandOrControl+Shift+Tab',
          click: async () => {
            await selectAdjacentServer(servers, currentView, -1);
          },
        },
        { type: 'separator' },
      ]),
      {
        id: 'downloads',
        label: t('menus.downloads'),
        type: 'checkbox',
        checked: isDownloadsWindowOpen,
        accelerator: 'CommandOrControl+D',
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({ type: SIDE_BAR_DOWNLOADS_BUTTON_CLICKED });
        },
      },
      {
        id: 'settings',
        label: t('menus.settings'),
        type: 'checkbox',
        checked: isSettingsWindowOpen,
        accelerator: 'CommandOrControl+,',
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({ type: SIDE_BAR_SETTINGS_BUTTON_CLICKED });
        },
      },
      {
        id: 'showOnUnreadMessage',
        type: 'checkbox',
        label: t('menus.showOnUnreadMessage'),
        checked: isShowWindowOnUnreadChangedEnabled,
        click: async ({ checked }) => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({
            type: MENU_BAR_TOGGLE_IS_SHOW_WINDOW_ON_UNREAD_CHANGED_ENABLED_CLICKED,
            payload: checked,
          });
        },
      },
      { type: 'separator' },
      {
        id: 'minimize',
        role: 'minimize',
        label: t('menus.minimize'),
        accelerator: 'CommandOrControl+M',
      },
      {
        id: 'close',
        role: 'close',
        label: t('menus.close'),
        accelerator: 'CommandOrControl+W',
      },
    ],
  })
);

const selectHelpDeps = createStructuredSelector({
  isDeveloperModeEnabled: selectIsDeveloperModeEnabled,
  isDeveloperModeLocked: ({ isDeveloperModeEnabledOverride }: RootState) =>
    isDeveloperModeEnabledOverride !== null,
  isVideoCallDevtoolsAutoOpenEnabled: ({
    isVideoCallDevtoolsAutoOpenEnabled,
  }: RootState) => isVideoCallDevtoolsAutoOpenEnabled,
  isPresenceDisconnectionSimulated: ({
    isPresenceDisconnectionSimulated,
  }: RootState) => isPresenceDisconnectionSimulated,
});

export const createHelpMenu = createSelector(
  selectHelpDeps,
  ({
    isDeveloperModeEnabled,
    isDeveloperModeLocked,
    isVideoCallDevtoolsAutoOpenEnabled,
    isPresenceDisconnectionSimulated,
  }): MenuItemConstructorOptions => ({
    id: 'helpMenu',
    label: t('menus.helpMenu'),
    role: 'help',
    submenu: [
      {
        id: 'documentation',
        label: t('menus.documentation'),
        click: () => {
          openExternal(urls.docs.index);
        },
      },
      {
        id: 'reportIssue',
        label: t('menus.reportIssue'),
        click: () => {
          openExternal(urls.docs.newIssue);
        },
      },
      { type: 'separator' },
      {
        id: 'reload-window',
        label: t('menus.reload'),
        accelerator: 'CommandOrControl+Shift+R',
        click: async () => {
          const guestWebContents = await getCurrentViewWebcontents();
          if (guestWebContents)
            dispatch({
              type: CLEAR_CACHE_TRIGGERED,
              payload: guestWebContents.id,
            });
          const currentView = await getCurrentView();
          if (typeof currentView === 'object' && !!currentView.url) {
            dispatch({
              type: WEBVIEW_SERVER_RELOADED,
              payload: { url: currentView.url },
            });
          }
        },
      },
      {
        id: 'toggleDevTools',
        label: t('menus.toggleDevTools'),
        accelerator: 'CommandOrControl+Shift+D',
        click: async () => {
          // Target the focused window (e.g. the video call window) so DevTools
          // open where the user is looking; fall back to the main window when
          // nothing is focused.
          const browserWindow =
            BrowserWindow.getFocusedWindow() ?? (await getRootWindow());

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          browserWindow.webContents.toggleDevTools();
        },
      },
      {
        id: 'openLogViewer',
        label: t('menus.openLogViewer'),
        accelerator: 'CommandOrControl+Shift+L',
        click: async () => {
          try {
            const browserWindow = await getRootWindow();

            if (!browserWindow.isVisible()) {
              browserWindow.showInactive();
            }
            browserWindow.focus();

            const { openLogViewerWindow } = await import(
              '../../logViewerWindow/ipc'
            );
            await openLogViewerWindow();
          } catch (error) {
            console.error('Error opening log viewer:', error);
          }
        },
      },
      {
        id: 'developerMode',
        type: 'checkbox',
        label: t('menus.developerMode'),
        checked: isDeveloperModeEnabled,
        enabled: !isDeveloperModeLocked,
        click: async ({ checked }) => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({
            type: MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
            payload: checked,
          });
        },
      },
      ...on(isDeveloperModeEnabled, () =>
        createSimulationMenuItems(isPresenceDisconnectionSimulated)
      ),
      {
        id: 'videoCallToolsSubmenu',
        label: t('menus.videoCallTools'),
        submenu: [
          {
            id: 'videoCallDevTools',
            label: t('menus.videoCallDevTools'),
            click: async () => {
              const browserWindow = await getRootWindow();

              if (!browserWindow.isVisible()) {
                browserWindow.showInactive();
              }
              browserWindow.focus();

              try {
                const success = await openVideoCallWebviewDevTools();
                if (!success) {
                  console.log(
                    'No video call window available for developer tools'
                  );
                }
              } catch (error) {
                console.error(
                  'Error opening video call developer tools:',
                  error
                );
              }
            },
          },
          {
            id: 'videoCallDevToolsAutoOpen',
            type: 'checkbox',
            label: t('menus.videoCallDevToolsAutoOpen'),
            checked: isVideoCallDevtoolsAutoOpenEnabled,
            click: async ({ checked }) => {
              const browserWindow = await getRootWindow();

              if (!browserWindow.isVisible()) {
                browserWindow.showInactive();
              }
              browserWindow.focus();
              dispatch({
                type: MENU_BAR_TOGGLE_IS_VIDEO_CALL_DEVTOOLS_AUTO_OPEN_ENABLED_CLICKED,
                payload: checked,
              });
            },
          },
        ],
      },
      {
        id: 'openConfigFolder',
        label: t('menus.openConfigFolder'),
        click: async () => {
          shell.showItemInFolder(
            path.join(app.getPath('userData'), 'config.json')
          );
        },
      },
      { type: 'separator' },
      {
        id: 'clearTrustedCertificates',
        label: t('menus.clearTrustedCertificates'),
        click: async () => {
          const browserWindow = await getRootWindow();

          if (!browserWindow.isVisible()) {
            browserWindow.showInactive();
          }
          browserWindow.focus();
          dispatch({ type: CERTIFICATES_CLEARED });
        },
      },
      ...on(!process.mas, () => [
        {
          id: 'resetAppData',
          label: t('menus.resetAppData'),
          click: async () => {
            const permitted = await askForAppDataReset();

            if (permitted) {
              relaunchApp('--reset-app-data');
            }
          },
        },
      ]),
      { type: 'separator' },
      {
        id: 'learnMore',
        label: t('menus.learnMore'),
        click: () => {
          openExternal(urls.rocketchat.site);
        },
      },
    ],
  })
);

export const selectMenuBarTemplate = createSelector(
  [
    createAppMenu,
    createEditMenu,
    createViewMenu,
    createWindowMenu,
    createHelpMenu,
  ],
  (...menus) => menus
);

export const selectMenuBarTemplateAsJson = createSelector(
  selectMenuBarTemplate,
  (template) => JSON.stringify(template)
);

const createRocketChatMenu = createSelector(
  (_: RootState) => undefined,
  (): MenuItemConstructorOptions => ({
    id: 'rocketChatMenu',
    label: app.name,
    submenu: [createDisableGpuMenuItem()],
  })
);

const createFileMenu = createSelector(
  selectAddServersDeps,
  ({ isAddNewServersEnabled }): MenuItemConstructorOptions => ({
    id: 'fileMenu',
    label: t('menus.fileMenu'),
    submenu: [
      ...on(isAddNewServersEnabled, () => [createAddNewServerMenuItem()]),
    ],
  })
);

export const selectAppMenuPopupTemplate = createSelector(
  [
    createRocketChatMenu,
    createFileMenu,
    createEditMenu,
    createViewMenu,
    createWindowMenu,
    createHelpMenu,
    selectIsDeveloperModeEnabled,
    ({ isUpdatingAllowed }: RootState) => isUpdatingAllowed,
    ({ isUpdatingEnabled }: RootState) => isUpdatingEnabled,
    ({ updateStore }: RootState) => updateStore,
    ({ isPresenceDisconnectionSimulated }: RootState) =>
      isPresenceDisconnectionSimulated,
  ],
  (
    rocketChatMenu,
    fileMenu,
    editMenu,
    viewMenu,
    windowMenu,
    helpMenu,
    isDeveloperModeEnabled,
    isUpdatingAllowed,
    isUpdatingEnabled,
    updateStore,
    isPresenceDisconnectionSimulated
  ): MenuItemConstructorOptions[] => {
    // Store builds stay unconditional on isUpdatingEnabled (an admin can
    // disable electron-updater, but that setting has no bearing on a store's
    // own update mechanism); non-store builds need BOTH allowed and enabled,
    // otherwise clicking the item flips updateCheckStatus to 'checking'
    // (reducers.ts) with no listener ever registered to settle it back.
    const canCheckForUpdates =
      (isUpdatingAllowed && isUpdatingEnabled) || updateStore !== null;

    const settingsItem: MenuItemConstructorOptions = {
      id: 'settings',
      label: t('menus.settings'),
      accelerator: 'CommandOrControl+,',
      click: () => {
        dispatch({ type: SIDE_BAR_SETTINGS_BUTTON_CLICKED });
      },
    };
    const downloadsItem: MenuItemConstructorOptions = {
      id: 'downloads',
      label: t('menus.downloads'),
      accelerator: 'CommandOrControl+D',
      click: () => {
        dispatch({ type: SIDE_BAR_DOWNLOADS_BUTTON_CLICKED });
      },
    };
    const checkForUpdatesItem: MenuItemConstructorOptions = {
      id: 'checkForUpdates',
      label: t('menus.checkForUpdates'),
      click: () => {
        dispatch({ type: UPDATES_CHECK_FOR_UPDATES_REQUESTED });
      },
    };

    // On macOS the full menu bar (Rocket.Chat, File, Edit, View, Window, Help)
    // already lives in the system menu bar and quitting is available there, so
    // the meatball popup only needs the desktop-app extras.
    if (process.platform === 'darwin') {
      return [
        settingsItem,
        downloadsItem,
        ...on(canCheckForUpdates, () => [checkForUpdatesItem]),
        ...on(isDeveloperModeEnabled, () => [
          { type: 'separator' },
          ...createSimulationMenuItems(isPresenceDisconnectionSimulated),
        ]),
      ];
    }

    return [
      rocketChatMenu,
      fileMenu,
      editMenu,
      viewMenu,
      {
        ...windowMenu,
        submenu: (windowMenu.submenu as MenuItemConstructorOptions[]).filter(
          (item) => item.id !== 'settings' && item.id !== 'downloads'
        ),
      },
      helpMenu,
      { type: 'separator' },
      settingsItem,
      downloadsItem,
      ...on(canCheckForUpdates, () => [checkForUpdatesItem]),
      ...on(isDeveloperModeEnabled, () => [
        { type: 'separator' },
        ...createSimulationMenuItems(isPresenceDisconnectionSimulated),
      ]),
      { type: 'separator' },
      createQuitMenuItem(),
    ];
  }
);

// Native popup used by the server switcher (hidden layout). Lists servers with
// their ⌘/Ctrl+N shortcuts, then the desktop-app extras — no icons, matching
// the platform's native menus.
export const selectServerSwitcherMenuTemplate = createSelector(
  selectWindowDeps,
  ({
    servers,
    currentView,
    isAddNewServersEnabled,
    isDeveloperModeEnabled,
    isAgentPanelOpen,
    isUpdatingAllowed,
    isUpdatingEnabled,
    updateStore,
    isPresenceDisconnectionSimulated,
  }): MenuItemConstructorOptions[] => {
    // Store builds stay unconditional on isUpdatingEnabled (an admin can
    // disable electron-updater, but that setting has no bearing on a store's
    // own update mechanism); non-store builds need BOTH allowed and enabled,
    // otherwise clicking the item flips updateCheckStatus to 'checking'
    // (reducers.ts) with no listener ever registered to settle it back.
    const canCheckForUpdates =
      (isUpdatingAllowed && isUpdatingEnabled) || updateStore !== null;

    const serverItems = servers.map((server, i): MenuItemConstructorOptions => {
      const isActive =
        typeof currentView === 'object' && currentView.url === server.url;
      const mentionCount =
        typeof server.badge === 'number' && server.badge > 0
          ? server.badge
          : undefined;

      let label = formatServerTitle(server.title ?? server.url).replace(
        /&/g,
        '&&'
      );
      if (mentionCount !== undefined) {
        label += ` (${mentionCount})`;
      } else if (server.badge === '•') {
        label += ' •';
      }

      return {
        id: server.url,
        type: isActive ? 'checkbox' : 'normal',
        checked: isActive,
        label,
        accelerator: i < 9 ? `CommandOrControl+${i + 1}` : undefined,
        click: () => {
          dispatch({
            type: MENU_BAR_SELECT_SERVER_CLICKED,
            payload: server.url,
          });
        },
      };
    });

    return [
      ...serverItems,
      ...on(serverItems.length > 0, () => [
        { type: 'separator' } as MenuItemConstructorOptions,
      ]),
      {
        id: 'settings',
        label: t('menus.settings'),
        accelerator: 'CommandOrControl+,',
        click: () => {
          dispatch({ type: SIDE_BAR_SETTINGS_BUTTON_CLICKED });
        },
      },
      {
        id: 'downloads',
        label: t('menus.downloads'),
        accelerator: 'CommandOrControl+D',
        click: () => {
          dispatch({ type: SIDE_BAR_DOWNLOADS_BUTTON_CLICKED });
        },
      },
      ...on(isDeveloperModeEnabled, () => [
        {
          id: 'agent',
          label: t('agent.title'),
          type: 'checkbox',
          checked: isAgentPanelOpen,
          click: () => {
            dispatch({ type: SIDE_BAR_AGENT_BUTTON_CLICKED });
          },
        } as MenuItemConstructorOptions,
      ]),
      ...on(isAddNewServersEnabled, () => [
        {
          id: 'addNewServer',
          label: t('menus.addNewServer'),
          accelerator: 'CommandOrControl+N',
          click: () => {
            dispatch({ type: MENU_BAR_ADD_NEW_SERVER_CLICKED });
          },
        } as MenuItemConstructorOptions,
      ]),
      ...on(canCheckForUpdates, () => [
        {
          id: 'checkForUpdates',
          label: t('menus.checkForUpdates'),
          click: () => {
            dispatch({ type: UPDATES_CHECK_FOR_UPDATES_REQUESTED });
          },
        } as MenuItemConstructorOptions,
      ]),
      ...on(isDeveloperModeEnabled, () => [
        { type: 'separator' } as MenuItemConstructorOptions,
        ...createSimulationMenuItems(isPresenceDisconnectionSimulated),
      ]),
    ];
  }
);

// Native per-server actions (reload, remove, …) shown when a server tab or the
// titlebar switcher is right-clicked. Reads the server from state by url so the
// caller only needs to pass the url + coordinates.
export const getServerContextMenuTemplate = (
  url: string,
  servers: RootState['servers'],
  isAddNewServersEnabled: boolean
): MenuItemConstructorOptions[] => {
  const server = servers.find((candidate) => candidate.url === url);

  return [
    {
      id: 'reload',
      label: t('sidebar.item.reload'),
      accelerator: 'CommandOrControl+R',
      click: () => {
        dispatch({ type: SIDE_BAR_SERVER_RELOAD, payload: url });
      },
    },
    {
      id: 'reloadClearingCache',
      label: t('sidebar.item.reloadClearingCache'),
      click: () => {
        dispatch({ type: SIDE_BAR_SERVER_FORCE_RELOAD, payload: url });
      },
    },
    {
      id: 'copyCurrentUrl',
      label: t('sidebar.item.copyCurrentUrl'),
      click: () => {
        dispatch({ type: SIDE_BAR_SERVER_COPY_URL, payload: url });
      },
    },
    {
      id: 'muteWorkspace',
      type: 'checkbox',
      label: t('sidebar.item.muteWorkspace'),
      checked: !!server?.isAudioMuted,
      click: () => {
        dispatch({ type: SIDE_BAR_SERVER_TOGGLE_MUTE, payload: url });
      },
    },
    {
      id: 'openDevTools',
      label: t('sidebar.item.openDevTools'),
      accelerator:
        process.platform === 'darwin' ? 'Command+Alt+I' : 'Ctrl+Shift+I',
      click: () => {
        dispatch({ type: SIDE_BAR_SERVER_OPEN_DEV_TOOLS, payload: url });
      },
    },
    {
      id: 'serverInfo',
      label: t('sidebar.item.serverInfo'),
      click: () => {
        dispatch({
          type: OPEN_SERVER_INFO_MODAL,
          payload: {
            url,
            version: server?.version,
            exchangeUrl: server?.outlookCredentials?.serverUrl,
            isSupportedVersion: server?.isSupportedVersion,
            supportedVersionsSource: server?.supportedVersionsSource,
            supportedVersionsFetchState: server?.supportedVersionsFetchState,
            supportedVersions: server?.supportedVersions,
          },
        });
      },
    },
    ...on(!!server?.uiPreview, () => [
      { type: 'separator' } as MenuItemConstructorOptions,
      {
        id: 'updateUiPreview',
        label: t('sidebar.item.updateUiPreview'),
        click: () => {
          updateUiPreviewWithDialog(url).catch((error) =>
            loggers.ui.error('Failed to update the UI preview', error)
          );
        },
      } as MenuItemConstructorOptions,
      {
        id: 'restoreServerUi',
        label: t('menus.restoreServerUi'),
        click: () => {
          clearUiOverride(url).catch((error) =>
            loggers.ui.error('Failed to restore the server UI', error)
          );
        },
      } as MenuItemConstructorOptions,
    ]),
    // Isolate the destructive action in its own section. Native menus can't
    // color an item, so a separator is the only available emphasis.
    { type: 'separator' },
    {
      id: 'remove',
      label: t('sidebar.item.remove'),
      click: () => {
        dispatch({ type: SIDE_BAR_SERVER_REMOVE, payload: url });
      },
    },
    ...on(isAddNewServersEnabled, () => [
      { type: 'separator' } as MenuItemConstructorOptions,
      {
        id: 'addWorkspace',
        label: t('sidebar.item.addWorkspace'),
        accelerator: 'CommandOrControl+N',
        click: () => {
          dispatch({ type: SIDE_BAR_ADD_NEW_SERVER_CLICKED });
        },
      } as MenuItemConstructorOptions,
    ]),
  ];
};

class MenuBarService extends Service {
  protected initialize(): void {
    this.watch(selectMenuBarTemplateAsJson, async () => {
      const menuBarTemplate = select(selectMenuBarTemplate);
      const menu = Menu.buildFromTemplate(menuBarTemplate);

      if (process.platform === 'darwin') {
        Menu.setApplicationMenu(menu);
        return;
      }

      // Windows and Linux share the same model: keep the menu attached for
      // accelerators, show it permanently when isMenuBarEnabled, otherwise
      // auto-hide so a solo Alt press reveals it (classic desktop chrome).
      // isMenuBarEnabled is already a view-menu dependency, so this watcher
      // re-runs when the toggle flips and re-applies visibility here.
      const browserWindow = await getRootWindow();
      const isMenuBarEnabled = select(
        ({ isMenuBarEnabled }) => isMenuBarEnabled
      );

      Menu.setApplicationMenu(null);
      browserWindow.setMenu(menu);
      browserWindow.autoHideMenuBar = !isMenuBarEnabled;
      browserWindow.setMenuBarVisibility(isMenuBarEnabled);
    });

    this.listen(APP_MENU_TRIGGERED, async (action) => {
      const menu = Menu.buildFromTemplate(select(selectAppMenuPopupTemplate));
      menu.popup({
        window: await getRootWindow(),
        x: Math.round(action.payload.x),
        y: Math.round(action.payload.y),
      });
    });

    this.listen(ZOOM_POPOVER_BUTTON_CLICKED, (action) =>
      changeZoomLevel(action.payload)
    );

    this.listen(SERVER_SWITCHER_MENU_TRIGGERED, async (action) => {
      const menu = Menu.buildFromTemplate(
        select(selectServerSwitcherMenuTemplate)
      );
      menu.popup({
        window: await getRootWindow(),
        x: Math.round(action.payload.x),
        y: Math.round(action.payload.y),
      });
    });

    this.listen(SERVER_CONTEXT_MENU_TRIGGERED, async (action) => {
      const servers = select(({ servers }) => servers);
      const isAddNewServersEnabled = select(selectIsAddNewServersEnabled);
      const menu = Menu.buildFromTemplate(
        getServerContextMenuTemplate(
          action.payload.url,
          servers,
          isAddNewServersEnabled
        )
      );
      menu.popup({
        window: await getRootWindow(),
        x: Math.round(action.payload.x),
        y: Math.round(action.payload.y),
      });
    });
  }
}

export default new MenuBarService();
