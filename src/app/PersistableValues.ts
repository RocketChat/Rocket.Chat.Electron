import type { Certificate } from 'electron';

import type { AgentSettings } from '../agent/common';
import { DEFAULT_E2E_PDF_PREVIEW_SIZE_LIMIT_MB } from '../constants';
import type { DictationModelKey } from '../dictation/models';
import type { Download } from '../downloads/common';
import type { Server } from '../servers/common';
import type { TelephonyGlobalShortcutConfig } from '../telephony/actions';
import type { UiPreviewHistoryEntry, WindowState } from '../ui/common';
import type { TrackedPullRequest } from '../updates/common';

type PersistableValues_0_0_0 = {
  currentServerUrl: string;
  currentView: 'add-new-server' | null;
  doCheckForUpdatesOnStartup: boolean;
  allowedJitsiServers: Record<string, boolean>;
  externalProtocols: Record<string, boolean>;
  isEachUpdatesSettingConfigurable: boolean;
  isMenuBarEnabled: boolean;
  isShowWindowOnUnreadChangedEnabled: boolean;
  isSideBarEnabled: boolean;
  isTrayIconEnabled: boolean;
  isUpdatingEnabled: boolean;
  rootWindowState: WindowState;
  servers: Server[];
  skippedUpdateVersion: string | null;
  trustedCertificates: Record<Server['url'], Certificate['fingerprint']>;
  notTrustedCertificates: Record<Server['url'], Certificate['fingerprint']>;
};

type PersistableValues_3_1_0 = Omit<
  PersistableValues_0_0_0,
  'currentServerUrl' | 'currentView'
> & {
  currentView?:
    | Exclude<PersistableValues_0_0_0['currentView'], null>
    | { url: string }
    | 'downloads'
    | 'settings';
  downloads?: Record<Download['itemId'], Download>;
};
type PersistableValues_3_5_0 = PersistableValues_3_1_0 & {
  isReportEnabled: boolean;
  isFlashFrameEnabled: boolean;
  isInternalVideoChatWindowEnabled: boolean;
};

type PersistableValues_3_7_9 = PersistableValues_3_5_0 & {
  isMinimizeOnCloseEnabled: boolean;
};

type PersistableValues_3_8_1 = PersistableValues_3_7_9;

type PersistableValues_3_8_4 = PersistableValues_3_8_1 & {
  isAddNewServersEnabled: boolean;
};

type PersistableValues_3_8_7 = PersistableValues_3_8_4 & {
  isHardwareAccelerationEnabled: boolean;
};

type PersistableValues_3_8_9 = PersistableValues_3_8_7;

type PersistableValues_3_8_12 = PersistableValues_3_8_9 & {
  hasHideOnTrayNotificationShown: boolean;
};

type PersistableValues_3_9_6 = PersistableValues_3_8_12 & {
  lastSelectedServerUrl: string;
  allowedNTLMCredentialsDomains: string | null;
  isNTLMCredentialsEnabled: boolean;
};

type PersistableValues_4_1_0 = PersistableValues_3_9_6 & {
  mainWindowTitle: string | null;
  machineTheme: string | null;
};

type PersistableValues_4_2_0 = PersistableValues_4_1_0 & {
  selectedBrowser: string | null;
};

type PersistableValues_4_4_0 = PersistableValues_4_2_0 & {
  isDeveloperModeEnabled: boolean;
};

type PersistableValues_4_5_0 = PersistableValues_4_4_0 & {
  updateChannel: string;
};

type PersistableValues_4_7_2 = PersistableValues_4_5_0 & {
  isVideoCallDevtoolsAutoOpenEnabled: boolean;
};

type PersistableValues_4_9_0 = PersistableValues_4_7_2 & {
  isTransparentWindowEnabled: boolean;
  isVideoCallScreenCaptureFallbackEnabled: boolean;
};

type PersistableValues_4_10_0 = PersistableValues_4_9_0 & {
  userThemePreference: 'auto' | 'light' | 'dark';
};

type PersistableValues_4_11_0 = PersistableValues_4_10_0 & {
  outlookCalendarSyncInterval: number;
  isVerboseOutlookLoggingEnabled: boolean;
  isDetailedEventsLoggingEnabled: boolean;
};

type PersistableValues_4_13_0 = PersistableValues_4_11_0 & {
  isDebugLoggingEnabled: boolean;
};

type PersistableValues_4_14_0 = PersistableValues_4_13_0 & {
  isTelephonyEnabled: boolean;
  telephonyPreferredServer: string | null;
  telephonyGlobalShortcutConfig: TelephonyGlobalShortcutConfig;
};

type PersistableValues_4_15_0 = PersistableValues_4_14_0 & {
  e2ePdfPreviewSizeLimit: number;
};

type PersistableValues_4_16_0 = PersistableValues_4_15_0 & {
  navigationLayout: 'tabs' | 'sidebar' | 'hidden';
  isLogViewerWindowOpen: boolean;
  isDownloadsWindowOpen: boolean;
  isSettingsWindowOpen: boolean;
  secondaryWindowStates: Record<
    string,
    { x: number; y: number; width: number; height: number }
  >;
};

type PersistableValues_4_16_1 = PersistableValues_4_16_0 & {
  isDownloadsPercentageEnabled: boolean;
};

type PersistableValues_4_16_2 = PersistableValues_4_16_1 & {
  /**
   * Bumped when the Windows/Linux menu-bar default changes so existing
   * installs pick up the new auto-hide default once without clobbering a
   * later user choice. macOS ignores this field.
   */
  menuBarDefaultRevision?: number;
};

type PersistableValues_4_17_0 = PersistableValues_4_16_2 & {
  isNotificationQuickReplyEnabled: boolean;
};

type PersistableValues_4_18_0 = PersistableValues_4_17_0 & {
  isTrayIconUnreadCounterEnabled: boolean;
  isMenuBarUnreadCountEnabled: boolean;
  uiPreviewHistory: UiPreviewHistoryEntry[];
};

type PersistableValues_4_19_0 = PersistableValues_4_18_0 & {
  isContextMenuEnabled: boolean;
  /** The width of the agent side panel, in pixels; absent until the user drags its edge. */
  agentPanelWidth?: number;
  /** The width of the agent's conversation list, in pixels; absent until the user drags its edge. */
  agentListWidth?: number;
  /** The agent's Developer Mode switches; absent until the user changes one. */
  agentSettings?: AgentSettings;
};

type PersistableValues_4_20_0 = PersistableValues_4_19_0 & {
  isDictationEnabled: boolean;
  dictationModel: DictationModelKey;
  dictationShortcut: string;
  isPullRequestUpdatesEnabled: boolean;
  trackedPullRequests: TrackedPullRequest[];
  pullRequestBuildLeft: string | null;
};

export type PersistableValues = Omit<
  PersistableValues_4_20_0,
  'isSideBarEnabled' | 'lastSelectedServerUrl' | 'isAddNewServersEnabled'
>;

/** Current menu-bar default policy for Windows/Linux (auto-hide, Alt reveals). */
export const MENU_BAR_DEFAULT_REVISION = 1;

/** Mac App Store builds stored the internal video call window as off; turn it on once. */
export const MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION = 1;

export const migrations = {
  '>=3.1.0': (before: PersistableValues_0_0_0): PersistableValues_3_1_0 => {
    const { currentServerUrl, ...rest } = before;

    return {
      ...rest,
      currentView: currentServerUrl
        ? { url: currentServerUrl }
        : rest.currentView ?? 'add-new-server',
      downloads: {},
    };
  },
  '>=3.5.0': (before: PersistableValues_3_1_0): PersistableValues_3_5_0 => ({
    ...before,
    isReportEnabled: true,
    isInternalVideoChatWindowEnabled: true,
    isFlashFrameEnabled:
      process.platform === 'win32' || process.platform === 'darwin',
  }),
  '>=3.7.9': (before: PersistableValues_3_5_0): PersistableValues_3_7_9 => ({
    ...before,
    isMinimizeOnCloseEnabled: process.platform === 'win32',
  }),
  '>=3.8.0': (before: PersistableValues_3_7_9): PersistableValues_3_8_1 => ({
    ...before,
    isReportEnabled: !process.mas,
  }),
  '>=3.8.4': (before: PersistableValues_3_8_1): PersistableValues_3_8_4 => ({
    ...before,
    isInternalVideoChatWindowEnabled: true,
    isAddNewServersEnabled: true,
  }),
  '>=3.8.7': (before: PersistableValues_3_8_4): PersistableValues_3_8_7 => ({
    ...before,
    isHardwareAccelerationEnabled: true,
  }),
  '>=3.8.9': (before: PersistableValues_3_8_7): PersistableValues_3_8_9 => ({
    ...before,
    isAddNewServersEnabled: true,
  }),
  '>=3.8.12': (before: PersistableValues_3_8_9): PersistableValues_3_8_12 => ({
    ...before,
    hasHideOnTrayNotificationShown: false,
  }),
  '>=3.9.6': (before: PersistableValues_3_8_12): PersistableValues_3_9_6 => ({
    ...before,
    isNTLMCredentialsEnabled: false,
    allowedNTLMCredentialsDomains: null,
    lastSelectedServerUrl: '',
  }),
  '>=4.1.0': (before: PersistableValues_3_9_6): PersistableValues_4_1_0 => ({
    ...before,
    mainWindowTitle: 'Rocket.Chat',
    machineTheme: 'light',
  }),
  '>=4.2.0': (before: PersistableValues_4_1_0): PersistableValues_4_2_0 => ({
    ...before,
    selectedBrowser: null,
  }),
  '>=4.4.0': (before: PersistableValues_4_2_0): PersistableValues_4_4_0 => ({
    ...before,
    isDeveloperModeEnabled: false,
  }),
  '>=4.5.0': (before: PersistableValues_4_4_0): PersistableValues_4_5_0 => ({
    ...before,
    updateChannel: 'latest',
  }),
  '>=4.7.2': (before: PersistableValues_4_5_0): PersistableValues_4_7_2 => ({
    ...before,
    isVideoCallDevtoolsAutoOpenEnabled: false,
  }),
  '>=4.9.0': (before: PersistableValues_4_7_2): PersistableValues_4_9_0 => ({
    ...before,
    isTransparentWindowEnabled: false,
    isVideoCallScreenCaptureFallbackEnabled: false,
  }),
  '>=4.10.0': (before: PersistableValues_4_9_0): PersistableValues_4_10_0 => ({
    ...before,
    userThemePreference: 'auto',
  }),
  '>=4.11.0': (before: PersistableValues_4_10_0): PersistableValues_4_11_0 => ({
    ...before,
    outlookCalendarSyncInterval: 60,
    isVerboseOutlookLoggingEnabled: false,
    isDetailedEventsLoggingEnabled: false,
  }),
  '>=4.13.0': (before: PersistableValues_4_11_0): PersistableValues_4_13_0 => ({
    ...before,
    isDebugLoggingEnabled: false,
  }),
  '>=4.14.0': (before: PersistableValues_4_13_0): PersistableValues_4_14_0 => ({
    ...before,
    isTelephonyEnabled:
      (before as Partial<PersistableValues_4_14_0>).isTelephonyEnabled ?? false,
    telephonyPreferredServer:
      (before as Partial<PersistableValues_4_14_0>).telephonyPreferredServer ??
      null,
    telephonyGlobalShortcutConfig: {
      enabled:
        (before as Partial<PersistableValues_4_14_0>)
          .telephonyGlobalShortcutConfig?.enabled ?? false,
      accelerator:
        (before as Partial<PersistableValues_4_14_0>)
          .telephonyGlobalShortcutConfig?.accelerator ?? null,
    },
  }),
  '>=4.15.0': (before: PersistableValues_4_14_0): PersistableValues_4_15_0 => ({
    ...before,
    e2ePdfPreviewSizeLimit: DEFAULT_E2E_PDF_PREVIEW_SIZE_LIMIT_MB,
  }),
  '>=4.16.0': (before: PersistableValues_4_15_0): PersistableValues_4_16_0 => ({
    ...before,
    navigationLayout:
      (before as Partial<PersistableValues_4_16_0>).navigationLayout ?? 'tabs',
    isLogViewerWindowOpen:
      (before as Partial<PersistableValues_4_16_0>).isLogViewerWindowOpen ??
      false,
    isDownloadsWindowOpen:
      (before as Partial<PersistableValues_4_16_0>).isDownloadsWindowOpen ??
      false,
    isSettingsWindowOpen:
      (before as Partial<PersistableValues_4_16_0>).isSettingsWindowOpen ??
      false,
    secondaryWindowStates:
      (before as Partial<PersistableValues_4_16_0>).secondaryWindowStates ?? {},
  }),
  '>=4.16.1': (before: PersistableValues_4_16_0): PersistableValues_4_16_1 => ({
    ...before,
    isDownloadsPercentageEnabled: false,
  }),
  '>=4.16.2': (before: PersistableValues_4_16_1): PersistableValues_4_16_2 => {
    // electron-store only runs this when projectVersion satisfies >=4.16.2.
    // mergePersistableValues also applies the same revision for builds that
    // ship the policy before that version bump (see MENU_BAR_DEFAULT_REVISION).
    if (process.platform === 'darwin') {
      return {
        ...before,
        menuBarDefaultRevision: MENU_BAR_DEFAULT_REVISION,
      };
    }
    return {
      ...before,
      isMenuBarEnabled: false,
      menuBarDefaultRevision: MENU_BAR_DEFAULT_REVISION,
    };
  },
  '>=4.17.0': (before: PersistableValues_4_16_2): PersistableValues_4_17_0 => ({
    ...before,
    isNotificationQuickReplyEnabled: true,
  }),
};
