import { combineReducers } from 'redux';

import { allowedNTLMCredentialsDomains } from '../app/reducers/allowedNTLMCredentialsDomains';
import { appPath } from '../app/reducers/appPath';
import { appVersion } from '../app/reducers/appVersion';
import { isPerformanceSettingsSectionEnabled } from '../app/reducers/isPerformanceSettingsSectionEnabled';
import { machineTheme } from '../app/reducers/machineTheme';
import { mainWindowTitle } from '../app/reducers/mainWindowTitle';
import { overriddenSettingKeys } from '../app/reducers/overriddenSettingKeys';
import { screenCaptureFallbackForced } from '../app/reducers/screenCaptureFallbackForced';
import { DEEP_LINKS_SERVER_ADDED } from '../deepLinks/actions';
import {
  dictationModel,
  dictationModels,
  dictationShortcut,
  isDictationEnabled,
  isDictationSupported,
} from '../dictation/reducers';
import { downloads } from '../downloads/reducers/downloads';
import { allowedJitsiServers } from '../jitsi/reducers';
import {
  clientCertificates,
  externalProtocols,
  trustedCertificates,
  notTrustedCertificates,
} from '../navigation/reducers';
import { isNotificationQuickReplyEnabled } from '../notifications/reducers/isNotificationQuickReplyEnabled';
import { allowInsecureOutlookConnections } from '../outlookCalendar/reducers/allowInsecureOutlookConnections';
import { outlookCalendarSyncInterval } from '../outlookCalendar/reducers/outlookCalendarSyncInterval';
import { outlookCalendarSyncIntervalOverride } from '../outlookCalendar/reducers/outlookCalendarSyncIntervalOverride';
import { servers } from '../servers/reducers';
import {
  telephonyGlobalShortcutConfig,
  telephonyGlobalShortcutRegistrationStatus,
  telephonyPreferredServer,
} from '../telephony/reducers';
import {
  ADD_SERVER_VIEW_SERVER_ADDED,
  MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
  SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED,
} from '../ui/actions';
import { agentActivity } from '../ui/reducers/agentActivity';
import { agentListWidth } from '../ui/reducers/agentListWidth';
import { agentPanelWidth } from '../ui/reducers/agentPanelWidth';
import { agentSettings } from '../ui/reducers/agentSettings';
import { agentWatchesUnreadable } from '../ui/reducers/agentWatchesUnreadable';
import { availableBrowsers } from '../ui/reducers/availableBrowsers';
import { currentView } from '../ui/reducers/currentView';
import { dialogs } from '../ui/reducers/dialogs';
import { e2ePdfPreviewSizeLimit } from '../ui/reducers/e2ePdfPreviewSizeLimit';
import { e2eeSearchIndexStats } from '../ui/reducers/e2eeSearchIndexStats';
import { e2eeSearchSettingsRevision } from '../ui/reducers/e2eeSearchSettingsRevision';
import { hasHideOnTrayNotificationShown } from '../ui/reducers/hasHideOnTrayNotificationShown';
import { isAddNewServersEnabledOverride } from '../ui/reducers/isAddNewServersEnabledOverride';
import { isAgentPanelExpanded } from '../ui/reducers/isAgentPanelExpanded';
import { isAgentPanelOpen } from '../ui/reducers/isAgentPanelOpen';
import { isContextMenuEnabled } from '../ui/reducers/isContextMenuEnabled';
import { isContextMenuEnabledOverride } from '../ui/reducers/isContextMenuEnabledOverride';
import { isDebugLoggingEnabled } from '../ui/reducers/isDebugLoggingEnabled';
import { isDetailedEventsLoggingEnabled } from '../ui/reducers/isDetailedEventsLoggingEnabled';
import { isDeveloperModeEnabled } from '../ui/reducers/isDeveloperModeEnabled';
import { isDeveloperModeEnabledOverride } from '../ui/reducers/isDeveloperModeEnabledOverride';
import { isDownloadsPercentageEnabled } from '../ui/reducers/isDownloadsPercentageEnabled';
import { isDownloadsWindowOpen } from '../ui/reducers/isDownloadsWindowOpen';
import { isFlashFrameEnabled } from '../ui/reducers/isFlashFrameEnabled';
import { isHardwareAccelerationEnabled } from '../ui/reducers/isHardwareAccelerationEnabled';
import { isInternalVideoChatWindowEnabled } from '../ui/reducers/isInternalVideoChatWindowEnabled';
import { isLogViewerWindowOpen } from '../ui/reducers/isLogViewerWindowOpen';
import { isMenuBarEnabled } from '../ui/reducers/isMenuBarEnabled';
import { isMenuBarUnreadCountEnabled } from '../ui/reducers/isMenuBarUnreadCountEnabled';
import { isMessageBoxFocused } from '../ui/reducers/isMessageBoxFocused';
import { isMinimizeOnCloseEnabled } from '../ui/reducers/isMinimizeOnCloseEnabled';
import { isNTLMCredentialsEnabled } from '../ui/reducers/isNTLMCredentialsEnabled';
import { isPresenceDisconnectionSimulated } from '../ui/reducers/isPresenceDisconnectionSimulated';
import { isReportEnabled } from '../ui/reducers/isReportEnabled';
import { isSettingsWindowOpen } from '../ui/reducers/isSettingsWindowOpen';
import { isShowWindowOnUnreadChangedEnabled } from '../ui/reducers/isShowWindowOnUnreadChangedEnabled';
import { isTelephonyEnabled } from '../ui/reducers/isTelephonyEnabled';
import { isTransparentWindowEnabled } from '../ui/reducers/isTransparentWindowEnabled';
import { isTrayIconEnabled } from '../ui/reducers/isTrayIconEnabled';
import { isTrayIconUnreadCounterEnabled } from '../ui/reducers/isTrayIconUnreadCounterEnabled';
import { isVerboseOutlookLoggingEnabled } from '../ui/reducers/isVerboseOutlookLoggingEnabled';
import { isVideoCallDevtoolsAutoOpenEnabled } from '../ui/reducers/isVideoCallDevtoolsAutoOpenEnabled';
import { isVideoCallScreenCaptureFallbackEnabled } from '../ui/reducers/isVideoCallScreenCaptureFallbackEnabled';
import { isVideoCallWindowPersistenceEnabled } from '../ui/reducers/isVideoCallWindowPersistenceEnabled';
import { navigationLayout } from '../ui/reducers/navigationLayout';
import { openDialog } from '../ui/reducers/openDialog';
import { rootWindowIcon } from '../ui/reducers/rootWindowIcon';
import { rootWindowState } from '../ui/reducers/rootWindowState';
import { secondaryWindowStates } from '../ui/reducers/secondaryWindowStates';
import { selectedBrowser } from '../ui/reducers/selectedBrowser';
import { settingsWindowRequestedSection } from '../ui/reducers/settingsWindowRequestedSection';
import { uiPreviewHistory } from '../ui/reducers/uiPreviewHistory';
import { userThemePreference } from '../ui/reducers/userThemePreference';
import { videoCallWindowState } from '../ui/reducers/videoCallWindowState';
import { zoomLevels } from '../ui/reducers/zoomLevels';
import {
  doCheckForUpdatesOnStartup,
  isCheckingForUpdates,
  isEachUpdatesSettingConfigurable,
  isPullRequestUpdatesEnabled,
  isUpdatePanelOpen,
  isUpdatingAllowed,
  isUpdatingEnabled,
  newUpdateVersion,
  skippedUpdateVersion,
  trackedPullRequests,
  pullRequestBuildLeft,
  updateCheckStatus,
  updateDownloadProgress,
  updateDownloadStatus,
  updateError,
  updateChannel,
  updateStore,
} from '../updates/reducers';

const combinedReducer = combineReducers({
  agentActivity,
  allowedJitsiServers,
  allowInsecureOutlookConnections,
  outlookCalendarSyncInterval,
  outlookCalendarSyncIntervalOverride,
  appPath,
  appVersion,
  availableBrowsers,
  clientCertificates,
  currentView,
  dialogs,
  dictationModel,
  dictationModels,
  dictationShortcut,
  e2eeSearchIndexStats,
  e2eeSearchSettingsRevision,
  settingsWindowRequestedSection,
  doCheckForUpdatesOnStartup,
  downloads,
  externalProtocols,
  isCheckingForUpdates,
  isEachUpdatesSettingConfigurable,
  isMenuBarEnabled,
  isMessageBoxFocused,
  isShowWindowOnUnreadChangedEnabled,
  isSettingsWindowOpen,
  navigationLayout,
  isTrayIconEnabled,
  isTrayIconUnreadCounterEnabled,
  isMenuBarUnreadCountEnabled,
  isContextMenuEnabled,
  isContextMenuEnabledOverride,
  isMinimizeOnCloseEnabled,
  isUpdatePanelOpen,
  isUpdatingAllowed,
  isUpdatingEnabled,
  mainWindowTitle,
  machineTheme,
  newUpdateVersion,
  overriddenSettingKeys,
  isPerformanceSettingsSectionEnabled,
  openDialog,
  rootWindowIcon,
  rootWindowState,
  secondaryWindowStates,
  selectedBrowser,
  servers,
  uiPreviewHistory,
  userThemePreference,
  skippedUpdateVersion,
  trustedCertificates,
  notTrustedCertificates,
  updateCheckStatus,
  updateDownloadProgress,
  updateDownloadStatus,
  updateError,
  isReportEnabled,
  isFlashFrameEnabled,
  isDownloadsPercentageEnabled,
  isHardwareAccelerationEnabled,
  isInternalVideoChatWindowEnabled,
  isAddNewServersEnabledOverride,
  hasHideOnTrayNotificationShown,
  allowedNTLMCredentialsDomains,
  isNTLMCredentialsEnabled,
  videoCallWindowState,
  isVideoCallWindowPersistenceEnabled,
  agentPanelWidth,
  agentListWidth,
  agentSettings,
  agentWatchesUnreadable,
  isAgentPanelExpanded,
  isAgentPanelOpen,
  isDeveloperModeEnabled,
  isDeveloperModeEnabledOverride,
  isDebugLoggingEnabled,
  e2ePdfPreviewSizeLimit,
  isDetailedEventsLoggingEnabled,
  isVerboseOutlookLoggingEnabled,
  updateChannel,
  isPullRequestUpdatesEnabled,
  trackedPullRequests,
  pullRequestBuildLeft,
  updateStore,
  screenCaptureFallbackForced,
  isVideoCallDevtoolsAutoOpenEnabled,
  isPresenceDisconnectionSimulated,
  isDownloadsWindowOpen,
  isLogViewerWindowOpen,
  isTransparentWindowEnabled,
  isVideoCallScreenCaptureFallbackEnabled,
  telephonyPreferredServer,
  telephonyGlobalShortcutConfig,
  telephonyGlobalShortcutRegistrationStatus,
  isTelephonyEnabled,
  isNotificationQuickReplyEnabled,
  isDictationEnabled,
  isDictationSupported,
  zoomLevels,
});

export type RootState = ReturnType<typeof combinedReducer>;

// While an admin locks Developer Mode, no user toggle changes the saved choice.
// While an admin turns off adding workspaces, no action adds one. The gate is
// here, before every slice, so no UI path or deep link can add a server.
export const rootReducer: typeof combinedReducer = (state, action) =>
  (typeof state?.isDeveloperModeEnabledOverride === 'boolean' &&
    (action.type === MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED ||
      action.type === SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED)) ||
  (state?.isAddNewServersEnabledOverride === false &&
    (action.type === ADD_SERVER_VIEW_SERVER_ADDED ||
      action.type === DEEP_LINKS_SERVER_ADDED))
    ? (state as RootState)
    : combinedReducer(state, action);
