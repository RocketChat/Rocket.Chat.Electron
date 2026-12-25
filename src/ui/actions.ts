import type { WebContents } from 'electron';

import type { E2EESearchServerIndexStats } from '../e2eeSearch/types';
import type {
  MediaCaptureSource,
  MediaCaptureState,
  Server,
  ServerFailure,
} from '../servers/common';
import type {
  NavigationLayout,
  RootWindowIcon,
  ZoomChange,
  UiPreviewHistoryEntry,
  WindowState,
} from './common';

export const ABOUT_DIALOG_DISMISSED = 'about-dialog/dismissed';
export const ABOUT_DIALOG_TOGGLE_UPDATE_ON_START =
  'about-dialog/toggle-update-on-start';
export const ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED =
  'about-dialog/update-channel-changed';
export const ADD_SERVER_VIEW_SERVER_ADDED = 'add-server/view-server-added';
export const CLEAR_CACHE_TRIGGERED = 'clear-cache/triggered';
export const CLEAR_CACHE_DIALOG_DISMISSED = 'clear-cache-dialog/dismissed';
export const CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED =
  'clear-cache-dialog/delete-login-data-clicked';
export const CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED =
  'clear-cache-dialog/delete-login-and-search-data-clicked';
export const CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED =
  'clear-cache-dialog/keep-login-data-clicked';
export const LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED =
  'loading-error-view/reload-server-clicked';
export const MENU_BAR_ADD_NEW_SERVER_CLICKED =
  'menu-bar/add-new-server-clicked';
export const MENU_BAR_FIND_IN_PAGE_CLICKED = 'menu-bar/find-in-page-clicked';
export const MENU_BAR_SELECT_SERVER_CLICKED = 'menu-bar/select-server-clicked';
export const MENU_BAR_TOGGLE_IS_MENU_BAR_ENABLED_CLICKED =
  'menu-bar/toggle-is-menu-bar-enabled-clicked';
export const MENU_BAR_TOGGLE_IS_SHOW_WINDOW_ON_UNREAD_CHANGED_ENABLED_CLICKED =
  'menu-bar/toggle-is-show-window-on-unread-changed-enabled-clicked';
export const MENU_BAR_TOGGLE_IS_TRAY_ICON_ENABLED_CLICKED =
  'menu-bar/toggle-is-tray-icon-enabled-clicked';
export const MENU_BAR_TOGGLE_IS_CONTEXT_MENU_ENABLED_CLICKED =
  'menu-bar/toggle-is-context-menu-enabled-clicked';
export const MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED =
  'menu-bar/toggle-is-developer-mode-enabled-clicked';
export const MENU_BAR_TOGGLE_IS_VIDEO_CALL_DEVTOOLS_AUTO_OPEN_ENABLED_CLICKED =
  'menu-bar/toggle-is-video-call-devtools-auto-open-enabled-clicked';
export const SET_PRESENCE_DISCONNECTION_SIMULATED =
  'menu-bar/set-presence-disconnection-simulated';
export const MENU_BAR_SET_NAVIGATION_LAYOUT_CLICKED =
  'menu-bar/set-navigation-layout-clicked';
export const ROOT_WINDOW_ICON_CHANGED = 'root-window/icon-changed';
export const ROOT_WINDOW_STATE_CHANGED = 'root-window/state-changed';
export const VIDEO_CALL_WINDOW_STATE_CHANGED =
  'video-call-window/state-changed';
export const SIDE_BAR_ADD_NEW_SERVER_CLICKED =
  'side-bar/add-new-server-clicked';
export const SIDE_BAR_DOWNLOADS_BUTTON_CLICKED =
  'side-bar/downloads-button-clicked';
export const SIDE_BAR_SETTINGS_BUTTON_CLICKED =
  'side-bar/settings-button-clicked';
export const SIDE_BAR_AGENT_BUTTON_CLICKED = 'side-bar/agent-button-clicked';
export const AGENT_VIEW_OPEN_IN_WINDOW_CLICKED =
  'agent-view/open-in-window-clicked';
export const AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED =
  'agent-view/show-in-main-window-requested';
export const AGENT_PANEL_EXPANDED_SET = 'agent-panel/expanded-set';
export const AGENT_PANEL_RESIZED = 'agent-panel/resized';
export const AGENT_LIST_RESIZED = 'agent-panel/list-resized';
export const SIDE_BAR_REMOVE_SERVER_CLICKED = 'side-bar/remove-server-clicked';
export const SIDE_BAR_SERVER_SELECTED = 'side-bar/server-selected';
export const SIDE_BAR_SERVERS_SORTED = 'side-bar/servers-sorted';
export const TOUCH_BAR_FORMAT_BUTTON_TOUCHED =
  'touch-bar/format-button-touched';
export const TOUCH_BAR_SELECT_SERVER_TOUCHED =
  'touch-bar/select-server-touched';
export const WEBVIEW_READY = 'webview/ready';
export const WEBVIEW_ATTACHED = 'webview/attached';
export const WEBVIEW_DID_FAIL_LOAD = 'webview/did-fail-load';
export const WEBVIEW_DID_NAVIGATE = 'webview/did-navigate';
export const WEBVIEW_DID_START_LOADING = 'webview/did-start-loading';
export const WEBVIEW_BECAME_RESPONSIVE = 'webview/became-responsive';
export const WEBVIEW_FAVICON_CHANGED = 'webview/favicon-changed';
export const WEBVIEW_AUDIO_STATE_CHANGED = 'webview/audio-state-changed';
export const WEBVIEW_AUDIO_MUTED_CHANGED = 'webview/audio-muted-changed';
export const WEBVIEW_MEDIA_CAPTURE_CHANGED = 'webview/media-capture-changed';
export const WEBVIEW_FOCUS_REQUESTED = 'webview/focus-requested';
export const WEBVIEW_MESSAGE_BOX_BLURRED = 'webview/message-box-blurred';
export const WEBVIEW_MESSAGE_BOX_FOCUSED = 'webview/message-box-focused';
export const WEBVIEW_SCREEN_SHARING_SOURCE_REQUESTED =
  'webview/screen-sharing-source-requested';
export const WEBVIEW_SCREEN_SHARING_SOURCE_RESPONDED =
  'webview/screen-sharing-source-responded';
export const WEBVIEW_SIDEBAR_STYLE_CHANGED = 'webview/sidebar-style-changed';
export const WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED =
  'webview/sidebar-custom-theme-changed';
export const WEBVIEW_GIT_COMMIT_HASH_CHANGED =
  'webview/git-commit-hash-changed';
export const WEBVIEW_GIT_COMMIT_HASH_CHECK = 'webview/git-commit-hash-check';
export const WEBVIEW_TITLE_CHANGED = 'webview/title-changed';
export const WEBVIEW_PAGE_TITLE_CHANGED = 'webview/page-title-changed';
export const WEBVIEW_ZOOM_LEVEL_CHANGED = 'webview/zoom-level-changed';
export const ZOOM_POPOVER_BUTTON_CLICKED = 'zoom-popover/button-clicked';
export const WEBVIEW_UNREAD_CHANGED = 'webview/unread-changed';
export const WEBVIEW_USER_LOGGED_IN = 'webview/user-loggedin';
export const WEBVIEW_USER_ROLES_CHANGED = 'webview/user-roles-changed';
export const WEBVIEW_USER_PRESENCE_CHANGED = 'webview/user-presence-changed';
export const WEBVIEW_ALLOWED_REDIRECTS_CHANGED =
  'webview/allowed-redirects-changed';
export const SETTINGS_SET_REPORT_OPT_IN_CHANGED =
  'settings/set-bugsnag-opt-in-changed';
export const SETTINGS_SET_FLASHFRAME_OPT_IN_CHANGED =
  'settings/set-flashframe-opt-in-changed';
export const SETTINGS_SET_HARDWARE_ACCELERATION_OPT_IN_CHANGED =
  'settings/set-hardware-acceleration-opt-in-changed';
export const SETTINGS_SET_INTERNALVIDEOCHATWINDOW_OPT_IN_CHANGED =
  'settings/set-internalvideochatwindow-opt-in-changed';
export const SETTINGS_SET_MINIMIZE_ON_CLOSE_OPT_IN_CHANGED =
  'settings/set-minimize-on-close-opt-in-changed';
export const SETTINGS_SET_IS_TRAY_ICON_ENABLED_CHANGED =
  'settings/set-is-tray-icon-enabled-changed';
export const SETTINGS_SET_IS_TRAY_ICON_UNREAD_COUNTER_ENABLED_CHANGED =
  'settings/set-is-tray-icon-unread-counter-enabled-changed';
export const SETTINGS_SET_IS_MENU_BAR_UNREAD_COUNT_ENABLED_CHANGED =
  'settings/set-is-menu-bar-unread-count-enabled-changed';
export const SETTINGS_SET_IS_TELEPHONY_ENABLED_CHANGED =
  'settings/set-is-telephony-enabled-changed';
export const SETTINGS_SET_IS_MENU_BAR_ENABLED_CHANGED =
  'settings/set-is-menu-bar-enabled-changed';
export const SETTINGS_SET_IS_VIDEO_CALL_WINDOW_PERSISTENCE_ENABLED_CHANGED =
  'settings/set-is-video-call-window-persistence-enabled-changed';
export const SETTINGS_SET_IS_TRANSPARENT_WINDOW_ENABLED_CHANGED =
  'settings/set-is-transparent-window-enabled-changed';
export const SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED =
  'settings/set-is-developer-mode-enabled-changed';
export const LOG_VIEWER_WINDOW_OPEN_STATE_CHANGED =
  'log-viewer-window/open-state-changed';
export const DOWNLOADS_WINDOW_OPEN_STATE_CHANGED =
  'downloads-window/open-state-changed';
export const SETTINGS_WINDOW_OPEN_STATE_CHANGED =
  'settings-window/open-state-changed';
export const SECONDARY_WINDOW_STATE_CHANGED = 'secondary-window/state-changed';
export const UI_PREVIEW_HISTORY_ENTRY_ADDED = 'ui-preview-history/entry-added';
export const UI_PREVIEW_HISTORY_ENTRY_UPDATED =
  'ui-preview-history/entry-updated';
export const UI_PREVIEW_HISTORY_ENTRY_REMOVED =
  'ui-preview-history/entry-removed';
export const SETTINGS_SET_IS_VIDEO_CALL_DEVTOOLS_AUTO_OPEN_ENABLED_CHANGED =
  'settings/set-is-video-call-devtools-auto-open-enabled-changed';
export const SETTINGS_SET_IS_VIDEO_CALL_SCREEN_CAPTURE_FALLBACK_ENABLED_CHANGED =
  'settings/set-is-video-call-screen-capture-fallback-enabled-changed';
export const SETTINGS_CLEAR_PERMITTED_SCREEN_CAPTURE_PERMISSIONS =
  'settings/clear-permitted-screen-capture-permissions';
export const SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED =
  'settings/clear-e2ee-search-index-clicked';
export const SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED =
  'settings/e2ee-search-index-stats-requested';
export const E2EE_SEARCH_INDEX_STATS_UPDATED =
  'e2ee-search/index-stats-updated';
export const E2EE_SEARCH_SETTINGS_VIEW_CHANGED =
  'e2ee-search/settings-view-changed';
export const SETTINGS_WINDOW_SECTION_REQUESTED =
  'settings-window/section-requested';
export const SETTINGS_WINDOW_SECTION_SELECTED =
  'settings-window/section-selected';
export const SETTINGS_SET_OUTLOOK_CALENDAR_SYNC_INTERVAL_CHANGED =
  'settings/set-outlook-calendar-sync-interval-changed';
export const SETTINGS_NTLM_CREDENTIALS_CHANGED =
  'settings/ntlm-credentials-changed';
export const SETTINGS_AVAILABLE_BROWSERS_UPDATED =
  'settings/available-browsers-updated';
export const SETTINGS_SELECTED_BROWSER_CHANGED =
  'settings/selected-browser-changed';
export const SETTINGS_USER_THEME_PREFERENCE_CHANGED =
  'settings/user-theme-preference-changed';
export const SETTINGS_SET_VERBOSE_OUTLOOK_LOGGING_CHANGED =
  'settings/set-verbose-outlook-logging-changed';
export const SETTINGS_SET_DETAILED_EVENTS_LOGGING_CHANGED =
  'settings/set-detailed-events-logging-changed';
export const SETTINGS_SET_DEBUG_LOGGING_CHANGED =
  'settings/set-debug-logging-changed';
export const SETTINGS_SET_E2E_PDF_PREVIEW_SIZE_LIMIT_CHANGED =
  'settings/set-e2e-pdf-preview-size-limit-changed';
export const SETTINGS_SET_NAVIGATION_LAYOUT_CHANGED =
  'settings/set-navigation-layout-changed';
export const SETTINGS_SET_DOWNLOADS_PERCENTAGE_ENABLED_CHANGED =
  'settings/set-downloads-percentage-enabled-changed';
export const SET_HAS_TRAY_MINIMIZE_NOTIFICATION_SHOWN =
  'notifications/set-has-tray-minimize-notification-shown';
export const VIDEO_CALL_WINDOW_OPEN_URL = 'video-call-window/open-url';
export const WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED =
  'webview/server-supported-versions-updated';
export const WEBVIEW_SERVER_UNIQUE_ID_UPDATED =
  'webview/server-workspace-uid-updated';
export const WEBVIEW_SERVER_IS_SUPPORTED_VERSION =
  'webview/server-is-supported-version';
export const WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING =
  'webview/server-supported-versions-loading';
export const WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR =
  'webview/server-supported-versions-error';
export const WEBVIEW_SERVER_VERSION_UPDATED = 'webview/version-updated';
export const SUPPORTED_VERSION_DIALOG_DISMISS =
  'supported-versions-dialog/dismiss';
export const WEBVIEW_SERVER_RELOADED = 'webview/server-reloaded';
export const WEBVIEW_PDF_VIEWER_ATTACHED = 'webview/pdf-viewer/attached';
export const SIDE_BAR_SERVER_RELOAD = 'side-bar/server-reload';
export const SIDE_BAR_SERVER_COPY_URL = 'side-bar/server-copy-url';
export const SIDE_BAR_SERVER_OPEN_DEV_TOOLS = 'side-bar/server-open-dev-tools';
export const SIDE_BAR_SERVER_FORCE_RELOAD = 'side-bar/server-force-reload';
export const SIDE_BAR_SERVER_REMOVE = 'side-bar/server-remove';
export const SIDE_BAR_SERVER_TOGGLE_MUTE = 'side-bar/server-toggle-mute';
export const WEBVIEW_FORCE_RELOAD_WITH_CACHE_CLEAR =
  'webview/force-reload-with-cache-clear';
export const OPEN_SERVER_INFO_MODAL = 'server-info-modal/open';
export const CLOSE_SERVER_INFO_MODAL = 'server-info-modal/close';
export const TELEPHONY_SERVER_SELECT_OPEN = 'telephony-server-select/open';
export const TELEPHONY_SERVER_SELECT_CLOSE = 'telephony-server-select/close';
export const TELEPHONY_DEFAULT_HANDLER_PROMPT_OPEN =
  'telephony-default-handler-prompt/open';
export const TELEPHONY_DEFAULT_HANDLER_PROMPT_CLOSE =
  'telephony-default-handler-prompt/close';
export const TELEPHONY_DEFAULT_HANDLER_PROMPT_OPEN_SETTINGS_CLICKED =
  'telephony-default-handler-prompt/open-settings-clicked';
export const APP_MENU_TRIGGERED = 'app-menu/triggered';
export const SERVER_SWITCHER_MENU_TRIGGERED = 'server-switcher/menu-triggered';
export const SERVER_CONTEXT_MENU_TRIGGERED = 'server-context-menu/triggered';
export const WINDOW_CONTROLS_MINIMIZE_CLICKED =
  'window-controls/minimize-clicked';
export const WINDOW_CONTROLS_MAXIMIZE_CLICKED =
  'window-controls/maximize-clicked';
export const WINDOW_CONTROLS_CLOSE_CLICKED = 'window-controls/close-clicked';
export const WINDOW_BOUNDS_RESET = 'window-bounds/reset';

export type UiActionTypeToPayloadMap = {
  [ABOUT_DIALOG_DISMISSED]: void;
  [ABOUT_DIALOG_TOGGLE_UPDATE_ON_START]: boolean;
  [ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED]: string;
  [ADD_SERVER_VIEW_SERVER_ADDED]: Server['url'];
  [CLEAR_CACHE_TRIGGERED]: WebContents['id'];
  [CLEAR_CACHE_DIALOG_DISMISSED]: void;
  [CLEAR_CACHE_DIALOG_DELETE_LOGIN_DATA_CLICKED]: WebContents['id'];
  [CLEAR_CACHE_DIALOG_DELETE_LOGIN_AND_SEARCH_DATA_CLICKED]: WebContents['id'];
  [CLEAR_CACHE_DIALOG_KEEP_LOGIN_DATA_CLICKED]: WebContents['id'];
  [LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED]: { url: Server['url'] };
  [MENU_BAR_ADD_NEW_SERVER_CLICKED]: void;
  [MENU_BAR_FIND_IN_PAGE_CLICKED]: void;
  [MENU_BAR_SELECT_SERVER_CLICKED]: Server['url'];
  [MENU_BAR_TOGGLE_IS_MENU_BAR_ENABLED_CLICKED]: boolean;
  [MENU_BAR_TOGGLE_IS_SHOW_WINDOW_ON_UNREAD_CHANGED_ENABLED_CLICKED]: boolean;
  [MENU_BAR_TOGGLE_IS_TRAY_ICON_ENABLED_CLICKED]: boolean;
  [MENU_BAR_TOGGLE_IS_CONTEXT_MENU_ENABLED_CLICKED]: boolean;
  [MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED]: boolean;
  [MENU_BAR_TOGGLE_IS_VIDEO_CALL_DEVTOOLS_AUTO_OPEN_ENABLED_CLICKED]: boolean;
  [SET_PRESENCE_DISCONNECTION_SIMULATED]: boolean;
  [MENU_BAR_SET_NAVIGATION_LAYOUT_CLICKED]: NavigationLayout;
  [ROOT_WINDOW_ICON_CHANGED]: RootWindowIcon | null;
  [ROOT_WINDOW_STATE_CHANGED]: WindowState;
  [VIDEO_CALL_WINDOW_STATE_CHANGED]: WindowState;
  [SIDE_BAR_ADD_NEW_SERVER_CLICKED]: void;
  [SIDE_BAR_DOWNLOADS_BUTTON_CLICKED]: void;
  [SIDE_BAR_SETTINGS_BUTTON_CLICKED]: void;
  [SIDE_BAR_AGENT_BUTTON_CLICKED]: void;
  /** The server the main window shows once the agent view leaves it. */
  [AGENT_VIEW_OPEN_IN_WINDOW_CLICKED]: Server['url'] | null;
  [AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED]: void;
  /** True fills the workspace area; false shows the agent as a side panel. */
  [AGENT_PANEL_EXPANDED_SET]: boolean;
  /** The new width of the agent side panel, in pixels. */
  [AGENT_PANEL_RESIZED]: number;
  /** The new width of the agent's conversation list, in pixels. */
  [AGENT_LIST_RESIZED]: number;
  [SIDE_BAR_REMOVE_SERVER_CLICKED]: Server['url'];
  [SIDE_BAR_SERVER_SELECTED]: Server['url'];
  [SIDE_BAR_SERVERS_SORTED]: Server['url'][];
  [SIDE_BAR_SERVER_RELOAD]: Server['url'];
  [SIDE_BAR_SERVER_COPY_URL]: Server['url'];
  [SIDE_BAR_SERVER_OPEN_DEV_TOOLS]: Server['url'];
  [SIDE_BAR_SERVER_FORCE_RELOAD]: Server['url'];
  [SIDE_BAR_SERVER_REMOVE]: Server['url'];
  [SIDE_BAR_SERVER_TOGGLE_MUTE]: Server['url'];
  [WEBVIEW_FORCE_RELOAD_WITH_CACHE_CLEAR]: Server['url'];
  [TOUCH_BAR_FORMAT_BUTTON_TOUCHED]:
    | 'bold'
    | 'italic'
    | 'strike'
    | 'inline_code'
    | 'multi_line';
  [TOUCH_BAR_SELECT_SERVER_TOUCHED]: string;
  [WEBVIEW_READY]: { url: Server['url']; webContentsId: number };
  [WEBVIEW_ATTACHED]: { url: Server['url']; webContentsId: number };
  [WEBVIEW_DID_FAIL_LOAD]: {
    url: Server['url'];
    isMainFrame: boolean;
    failure?: ServerFailure;
  };
  [WEBVIEW_DID_NAVIGATE]: { url: Server['url']; pageUrl: Server['lastPath'] };
  [WEBVIEW_DID_START_LOADING]: { url: Server['url'] };
  [WEBVIEW_BECAME_RESPONSIVE]: { url: Server['url'] };
  [WEBVIEW_FAVICON_CHANGED]: { url: Server['url']; favicon: Server['favicon'] };
  [WEBVIEW_AUDIO_STATE_CHANGED]: { url: Server['url']; isAudible: boolean };
  [WEBVIEW_AUDIO_MUTED_CHANGED]: {
    url: Server['url'];
    isAudioMuted: boolean;
  };
  [WEBVIEW_MEDIA_CAPTURE_CHANGED]: {
    url: Server['url'];
    source: MediaCaptureSource;
    state: MediaCaptureState | null;
  };
  [WEBVIEW_FOCUS_REQUESTED]: { url: string; view: 'server' };
  [WEBVIEW_MESSAGE_BOX_BLURRED]: void;
  [WEBVIEW_MESSAGE_BOX_FOCUSED]: void;
  [WEBVIEW_SCREEN_SHARING_SOURCE_REQUESTED]: void;
  [WEBVIEW_SCREEN_SHARING_SOURCE_RESPONDED]: string | null;
  [WEBVIEW_SIDEBAR_STYLE_CHANGED]: {
    url: Server['url'];
    style: Server['style'];
  };
  [WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED]: {
    url: Server['url'];
    customTheme: Server['customTheme'];
  };
  [WEBVIEW_TITLE_CHANGED]: { url: Server['url']; title: Server['title'] };
  [WEBVIEW_PAGE_TITLE_CHANGED]: {
    url: Server['url'];
    pageTitle: Server['pageTitle'];
  };
  [WEBVIEW_ZOOM_LEVEL_CHANGED]: { url: Server['url']; zoomLevel: number };
  [ZOOM_POPOVER_BUTTON_CLICKED]: ZoomChange;
  [WEBVIEW_UNREAD_CHANGED]: { url: Server['url']; badge: Server['badge'] };
  [WEBVIEW_USER_LOGGED_IN]: {
    url: Server['url'];
    userLoggedIn: Server['userLoggedIn'];
  };
  [WEBVIEW_USER_ROLES_CHANGED]: {
    url: Server['url'];
    userRoles: Server['userRoles'];
  };
  [WEBVIEW_USER_PRESENCE_CHANGED]: {
    url: Server['url'];
    presence: Server['presence'];
    presenceStatusText: Server['presenceStatusText'];
    presenceConnection: Server['presenceConnection'];
    presenceSupported: Server['presenceSupported'];
    presenceStatusExpiresAt?: Server['presenceStatusExpiresAt'];
    presenceAvailableStatuses?: Server['presenceAvailableStatuses'];
    presenceCustomStatuses?: Server['presenceCustomStatuses'];
  };
  [WEBVIEW_GIT_COMMIT_HASH_CHECK]: {
    url: Server['url'];
    gitCommitHash: Server['gitCommitHash'];
  };
  [WEBVIEW_GIT_COMMIT_HASH_CHANGED]: {
    url: Server['url'];
    gitCommitHash: Server['gitCommitHash'];
  };
  [WEBVIEW_ALLOWED_REDIRECTS_CHANGED]: {
    url: Server['url'];
    allowedRedirects: Server['allowedRedirects'];
  };
  [SETTINGS_SET_REPORT_OPT_IN_CHANGED]: boolean;
  [SETTINGS_SET_FLASHFRAME_OPT_IN_CHANGED]: boolean;
  [SETTINGS_SET_HARDWARE_ACCELERATION_OPT_IN_CHANGED]: boolean;
  [SETTINGS_SET_INTERNALVIDEOCHATWINDOW_OPT_IN_CHANGED]: boolean;
  [SETTINGS_SET_MINIMIZE_ON_CLOSE_OPT_IN_CHANGED]: boolean;
  [SETTINGS_SET_IS_TRAY_ICON_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_TRAY_ICON_UNREAD_COUNTER_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_MENU_BAR_UNREAD_COUNT_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_TELEPHONY_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_MENU_BAR_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_VIDEO_CALL_WINDOW_PERSISTENCE_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_TRANSPARENT_WINDOW_ENABLED_CHANGED]: boolean;
  [LOG_VIEWER_WINDOW_OPEN_STATE_CHANGED]: boolean;
  [DOWNLOADS_WINDOW_OPEN_STATE_CHANGED]: boolean;
  [SETTINGS_WINDOW_OPEN_STATE_CHANGED]: boolean;
  [UI_PREVIEW_HISTORY_ENTRY_ADDED]: UiPreviewHistoryEntry;
  [UI_PREVIEW_HISTORY_ENTRY_UPDATED]: UiPreviewHistoryEntry;
  [UI_PREVIEW_HISTORY_ENTRY_REMOVED]: UiPreviewHistoryEntry['input'];
  [SECONDARY_WINDOW_STATE_CHANGED]: {
    id: string;
    bounds: { x: number; y: number; width: number; height: number };
  };
  [SETTINGS_SET_DOWNLOADS_PERCENTAGE_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_VIDEO_CALL_DEVTOOLS_AUTO_OPEN_ENABLED_CHANGED]: boolean;
  [SETTINGS_SET_IS_VIDEO_CALL_SCREEN_CAPTURE_FALLBACK_ENABLED_CHANGED]: boolean;
  [SETTINGS_CLEAR_PERMITTED_SCREEN_CAPTURE_PERMISSIONS]: void;
  [SETTINGS_CLEAR_E2EE_SEARCH_INDEX_CLICKED]: void;
  [SETTINGS_E2EE_SEARCH_INDEX_STATS_REQUESTED]: void;
  [E2EE_SEARCH_INDEX_STATS_UPDATED]: E2EESearchServerIndexStats[];
  [E2EE_SEARCH_SETTINGS_VIEW_CHANGED]: void;
  [SETTINGS_WINDOW_SECTION_REQUESTED]: string;
  [SETTINGS_WINDOW_SECTION_SELECTED]: void;
  [SETTINGS_SET_OUTLOOK_CALENDAR_SYNC_INTERVAL_CHANGED]: number;
  [SETTINGS_NTLM_CREDENTIALS_CHANGED]: boolean;
  [SETTINGS_AVAILABLE_BROWSERS_UPDATED]: string[];
  [SETTINGS_SELECTED_BROWSER_CHANGED]: string | null;
  [SETTINGS_USER_THEME_PREFERENCE_CHANGED]: 'auto' | 'light' | 'dark';
  [SETTINGS_SET_VERBOSE_OUTLOOK_LOGGING_CHANGED]: boolean;
  [SETTINGS_SET_DETAILED_EVENTS_LOGGING_CHANGED]: boolean;
  [SETTINGS_SET_DEBUG_LOGGING_CHANGED]: boolean;
  [SETTINGS_SET_E2E_PDF_PREVIEW_SIZE_LIMIT_CHANGED]: number;
  [SETTINGS_SET_NAVIGATION_LAYOUT_CHANGED]: NavigationLayout;
  [SET_HAS_TRAY_MINIMIZE_NOTIFICATION_SHOWN]: boolean;
  [VIDEO_CALL_WINDOW_OPEN_URL]: { url: string };
  [WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED]: {
    url: Server['url'];
    supportedVersions: Server['supportedVersions'];
    source: Server['supportedVersionsSource'];
  };
  [WEBVIEW_SERVER_UNIQUE_ID_UPDATED]: {
    url: Server['url'];
    uniqueID: Server['uniqueID'];
  };
  [WEBVIEW_SERVER_IS_SUPPORTED_VERSION]: {
    url: Server['url'];
    isSupportedVersion: Server['isSupportedVersion'];
  };
  [WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING]: {
    url: Server['url'];
  };
  [WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR]: {
    url: Server['url'];
  };
  [WEBVIEW_SERVER_VERSION_UPDATED]: {
    url: Server['url'];
    version: Server['version'];
    gitCommitHash?: Server['gitCommitHash'];
  };
  [SUPPORTED_VERSION_DIALOG_DISMISS]: { url: Server['url'] };
  [WEBVIEW_SERVER_RELOADED]: {
    url: Server['url'];
  };
  [WEBVIEW_PDF_VIEWER_ATTACHED]: { WebContentsId: number };
  [OPEN_SERVER_INFO_MODAL]: {
    url: string;
    version?: string;
    exchangeUrl?: string;
    isSupportedVersion?: boolean;
    supportedVersionsSource?: 'server' | 'cloud' | 'builtin';
    supportedVersionsFetchState?: 'idle' | 'loading' | 'success' | 'error';
    supportedVersions?: Server['supportedVersions'];
  };
  [CLOSE_SERVER_INFO_MODAL]: void;
  [TELEPHONY_SERVER_SELECT_OPEN]: {
    phoneNumber: string;
    rawUri: string;
  };
  [TELEPHONY_SERVER_SELECT_CLOSE]: {
    serverUrl: string;
    rememberChoice: boolean;
  } | null;
  [TELEPHONY_DEFAULT_HANDLER_PROMPT_OPEN]: void;
  [TELEPHONY_DEFAULT_HANDLER_PROMPT_CLOSE]: void;
  [TELEPHONY_DEFAULT_HANDLER_PROMPT_OPEN_SETTINGS_CLICKED]: void;
  [APP_MENU_TRIGGERED]: { x: number; y: number };
  [SERVER_SWITCHER_MENU_TRIGGERED]: { x: number; y: number };
  [SERVER_CONTEXT_MENU_TRIGGERED]: { x: number; y: number; url: string };
  [WINDOW_CONTROLS_MINIMIZE_CLICKED]: void;
  [WINDOW_CONTROLS_MAXIMIZE_CLICKED]: void;
  [WINDOW_CONTROLS_CLOSE_CLICKED]: void;
  [WINDOW_BOUNDS_RESET]: void;
};
