import { createSelector, createStructuredSelector } from 'reselect';

import type { RootState } from '../store/rootReducer';

// Split into two structured selectors: a single one with 46+ keys exceeds
// TypeScript's type-instantiation depth limit under ts-jest (TS2589).
const selectPersistableValuesA = createStructuredSelector({
  currentView: ({ currentView }: RootState) => currentView,
  doCheckForUpdatesOnStartup: ({ doCheckForUpdatesOnStartup }: RootState) =>
    doCheckForUpdatesOnStartup,
  downloads: ({ downloads }: RootState) => downloads,
  machineTheme: ({ machineTheme }: RootState) => machineTheme,
  isMenuBarEnabled: ({ isMenuBarEnabled }: RootState) => isMenuBarEnabled,
  isShowWindowOnUnreadChangedEnabled: ({
    isShowWindowOnUnreadChangedEnabled,
  }: RootState) => isShowWindowOnUnreadChangedEnabled,
  navigationLayout: ({ navigationLayout }: RootState) => navigationLayout,
  isTrayIconEnabled: ({ isTrayIconEnabled }: RootState) => isTrayIconEnabled,
  rootWindowState: ({ rootWindowState }: RootState) => rootWindowState,
  servers: ({ servers }: RootState) => servers,
  skippedUpdateVersion: ({ skippedUpdateVersion }: RootState) =>
    skippedUpdateVersion,
  trustedCertificates: ({ trustedCertificates }: RootState) =>
    trustedCertificates,
  notTrustedCertificates: ({ notTrustedCertificates }: RootState) =>
    notTrustedCertificates,
  isEachUpdatesSettingConfigurable: ({
    isEachUpdatesSettingConfigurable,
  }: RootState) => isEachUpdatesSettingConfigurable,
  isUpdatingEnabled: ({ isUpdatingEnabled }: RootState) => isUpdatingEnabled,
  isHardwareAccelerationEnabled: ({
    isHardwareAccelerationEnabled,
  }: RootState) => isHardwareAccelerationEnabled,
  externalProtocols: ({ externalProtocols }: RootState) => externalProtocols,
  allowedJitsiServers: ({ allowedJitsiServers }: RootState) =>
    allowedJitsiServers,
  isReportEnabled: ({ isReportEnabled }: RootState) => isReportEnabled,
  isFlashFrameEnabled: ({ isFlashFrameEnabled }: RootState) =>
    isFlashFrameEnabled,
  isDownloadsPercentageEnabled: ({ isDownloadsPercentageEnabled }: RootState) =>
    isDownloadsPercentageEnabled,
  isInternalVideoChatWindowEnabled: ({
    isInternalVideoChatWindowEnabled,
  }: RootState) => isInternalVideoChatWindowEnabled,
  isMinimizeOnCloseEnabled: ({ isMinimizeOnCloseEnabled }: RootState) =>
    isMinimizeOnCloseEnabled,
});

const selectPersistableValuesB = createStructuredSelector({
  isDeveloperModeEnabled: ({ isDeveloperModeEnabled }: RootState) =>
    isDeveloperModeEnabled,
  hasHideOnTrayNotificationShown: ({
    hasHideOnTrayNotificationShown,
  }: RootState) => hasHideOnTrayNotificationShown,
  allowedNTLMCredentialsDomains: ({
    allowedNTLMCredentialsDomains,
  }: RootState) => allowedNTLMCredentialsDomains,
  isNTLMCredentialsEnabled: ({ isNTLMCredentialsEnabled }: RootState) =>
    isNTLMCredentialsEnabled,
  mainWindowTitle: ({ mainWindowTitle }: RootState) =>
    mainWindowTitle || 'Rocket.Chat',
  selectedBrowser: ({ selectedBrowser }: RootState) => selectedBrowser,
  videoCallWindowState: ({ videoCallWindowState }: RootState) =>
    videoCallWindowState,
  isVideoCallWindowPersistenceEnabled: ({
    isVideoCallWindowPersistenceEnabled,
  }: RootState) => isVideoCallWindowPersistenceEnabled,
  isVideoCallDevtoolsAutoOpenEnabled: ({
    isVideoCallDevtoolsAutoOpenEnabled,
  }: RootState) => isVideoCallDevtoolsAutoOpenEnabled,
  isTransparentWindowEnabled: ({ isTransparentWindowEnabled }: RootState) =>
    isTransparentWindowEnabled,
  isVideoCallScreenCaptureFallbackEnabled: ({
    isVideoCallScreenCaptureFallbackEnabled,
  }: RootState) => isVideoCallScreenCaptureFallbackEnabled,
  updateChannel: ({ updateChannel }: RootState) => updateChannel,
  isPullRequestUpdatesEnabled: ({ isPullRequestUpdatesEnabled }: RootState) =>
    isPullRequestUpdatesEnabled,
  trackedPullRequests: ({ trackedPullRequests }: RootState) =>
    trackedPullRequests,
  pullRequestBuildLeft: ({ pullRequestBuildLeft }: RootState) =>
    pullRequestBuildLeft,
  userThemePreference: ({ userThemePreference }: RootState) =>
    userThemePreference,
  outlookCalendarSyncInterval: ({ outlookCalendarSyncInterval }: RootState) =>
    outlookCalendarSyncInterval,
  isVerboseOutlookLoggingEnabled: ({
    isVerboseOutlookLoggingEnabled,
  }: RootState) => isVerboseOutlookLoggingEnabled,
  isDetailedEventsLoggingEnabled: ({
    isDetailedEventsLoggingEnabled,
  }: RootState) => isDetailedEventsLoggingEnabled,
  isDebugLoggingEnabled: ({ isDebugLoggingEnabled }: RootState) =>
    isDebugLoggingEnabled,
  e2ePdfPreviewSizeLimit: ({ e2ePdfPreviewSizeLimit }: RootState) =>
    e2ePdfPreviewSizeLimit,
  telephonyPreferredServer: ({ telephonyPreferredServer }: RootState) =>
    telephonyPreferredServer,
  telephonyGlobalShortcutConfig: ({
    telephonyGlobalShortcutConfig,
  }: RootState) => telephonyGlobalShortcutConfig,
  isTelephonyEnabled: ({ isTelephonyEnabled }: RootState) => isTelephonyEnabled,
  isLogViewerWindowOpen: ({ isLogViewerWindowOpen }: RootState) =>
    isLogViewerWindowOpen,
  isDownloadsWindowOpen: ({ isDownloadsWindowOpen }: RootState) =>
    isDownloadsWindowOpen,
  isSettingsWindowOpen: ({ isSettingsWindowOpen }: RootState) =>
    isSettingsWindowOpen,
  secondaryWindowStates: ({ secondaryWindowStates }: RootState) =>
    secondaryWindowStates,
  isNotificationQuickReplyEnabled: ({
    isNotificationQuickReplyEnabled,
  }: RootState) => isNotificationQuickReplyEnabled,
  isTrayIconUnreadCounterEnabled: ({
    isTrayIconUnreadCounterEnabled,
  }: RootState) => isTrayIconUnreadCounterEnabled,
  isMenuBarUnreadCountEnabled: ({ isMenuBarUnreadCountEnabled }: RootState) =>
    isMenuBarUnreadCountEnabled,
  uiPreviewHistory: ({ uiPreviewHistory }: RootState) => uiPreviewHistory,
  isContextMenuEnabled: ({ isContextMenuEnabled }: RootState) =>
    isContextMenuEnabled,
  agentPanelWidth: ({ agentPanelWidth }: RootState) => agentPanelWidth,
  agentListWidth: ({ agentListWidth }: RootState) => agentListWidth,
  agentSettings: ({ agentSettings }: RootState) => agentSettings,
  isDictationEnabled: ({ isDictationEnabled }: RootState) => isDictationEnabled,
  dictationModel: ({ dictationModel }: RootState) => dictationModel,
  dictationShortcut: ({ dictationShortcut }: RootState) => dictationShortcut,
});

export const selectPersistableValues = createSelector(
  [selectPersistableValuesA, selectPersistableValuesB],
  (a, b) => ({ ...a, ...b })
);
