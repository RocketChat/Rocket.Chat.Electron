import type { IRocketChatDesktop } from '@rocket.chat/desktop-api';

import { e2eeSearch } from '../../e2eeSearch/preload';
import { isE2EESearchSupported } from '../../e2eeSearch/support';
import type { SearchIndexBackend } from '../../e2eeSearch/types';
import type { CustomNotificationOptions } from '../../notifications/common';
import {
  createNotification,
  destroyNotification,
  dispatchCustomNotification,
  closeCustomNotification,
} from '../../notifications/preload';
import {
  getOutlookEvents,
  setOutlookExchangeUrl,
  hasOutlookCredentials,
  clearOutlookCredentials,
  setUserToken,
} from '../../outlookCalendar/preload';
import { dispatch } from '../../store';
import { onTelephonyCallRequested } from '../../telephony/preload';
import { WEBVIEW_MEDIA_CAPTURE_CHANGED } from '../../ui/actions';
import {
  reassertUserPresenceDetection,
  setUserPresenceDetection,
} from '../../userPresence/preload';
import type { MediaCaptureState, Server } from '../common';
import { writeTextToClipboard } from './clipboard';
import {
  openDocumentViewer,
  supportedDocumentViewerFormats,
} from './documentViewer';
import { getE2ePdfPreviewSizeLimit } from './e2ePdfPreviewSizeLimit';
import { setFavicon } from './favicon';
import { setGitCommitHash } from './gitCommitHash';
import {
  getInternalVideoChatWindowEnabled,
  openInternalVideoChatWindow,
} from './internalVideoChatWindow';
import { onNavigateToRoute } from './navigateToRoute';
import { openInBrowser } from './openInBrowser';
import type {
  DesktopUserPresence,
  DesktopUserStatusChangeRequest,
} from './presence';
import {
  onPresenceChangeRequested,
  onUserPresenceStateReported,
  setUserPresence,
  setUserPresenceState,
  setUserStatusChangeHandler,
} from './presence';
import { reloadServer } from './reloadServer';
import {
  setBackground,
  setServerVersionToSidebar,
  setSidebarCustomTheme,
} from './sidebar';
import { setUserThemeAppearance } from './themeAppearance';
import { setTitle } from './title';
import { isUiPreviewActive } from './uiPreview';
import { getServerUrl, setUrlResolver } from './urls';
import { setUserLoggedIn } from './userLoggedIn';
import { setUserRoles } from './userRoles';
import { setVersion } from './version';
import {
  getWebClientBridgeVersion,
  setWebClientBridgeVersion,
} from './webClientBridge';
import {
  extendBootTimer,
  setBadgeFromWebClient,
  setUnreadAlertEnabled,
} from './webClientEvents';

type ServerInfo = {
  version: string;
};

const isMediaCaptureState = (value: unknown): value is MediaCaptureState =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as MediaCaptureState).camera === 'boolean' &&
  typeof (value as MediaCaptureState).microphone === 'boolean' &&
  typeof (value as MediaCaptureState).screen === 'boolean';

const reportMediaCapture = (state: MediaCaptureState): void => {
  if (!isMediaCaptureState(state)) {
    return;
  }

  dispatch({
    type: WEBVIEW_MEDIA_CAPTURE_CHANGED,
    payload: { url: getServerUrl(), source: 'workspace', state },
  });
};

export let serverInfo: ServerInfo;
let cb = (_serverInfo: ServerInfo): void => undefined;

type ExtendedIRocketChatDesktop = IRocketChatDesktop & {
  dispatchCustomNotification: (
    options: CustomNotificationOptions
  ) => Promise<unknown>;
  closeCustomNotification: (id: unknown) => void;
  openInBrowser: (url: string) => void;
  getE2ePdfPreviewSizeLimit: () => number;
  isUiPreviewActive: () => boolean;
  onTelephonyCallRequested: (
    callback: (payload: { phoneNumber: string; rawUri: string }) => void
  ) => void;
  supportedDocumentViewerFormats: () => string[];
  onNavigateToRoute: (callback: (path: string) => void) => void;
  setUserRoles: (roles: string[]) => void;
  reassertUserPresenceDetection: () => void;
  setUserPresence: (payload: {
    presence: Server['presence'];
    presenceStatusText: Server['presenceStatusText'];
    presenceConnection: Server['presenceConnection'];
    presenceSupported: Server['presenceSupported'];
  }) => void;
  onPresenceChangeRequested: (
    callback: (
      status: NonNullable<Server['presence']>,
      statusText?: string
    ) => void
  ) => void;
  setUserPresenceState: (presence: DesktopUserPresence) => void;
  onUserPresenceStateReported: (callback: () => void) => void;
  setUserStatusChangeHandler: (
    handler: (request: DesktopUserStatusChangeRequest) => Promise<void>
  ) => void;
  reportMediaCapture: (state: MediaCaptureState) => void;
  setUnreadAlertEnabled: (enabled: boolean) => void;
  setWebClientBridgeVersion: (version: number) => void;
  getWebClientBridgeVersion: () => number;
  e2eeSearch?: SearchIndexBackend;
};

declare global {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  interface Window {
    RocketChatDesktop: ExtendedIRocketChatDesktop;
  }
}

export const RocketChatDesktop: Window['RocketChatDesktop'] = {
  onReady: (c) => {
    if (serverInfo) {
      c(serverInfo);
    }
    cb = c;
  },
  setServerInfo: (_serverInfo) => {
    serverInfo = _serverInfo;
    cb(_serverInfo);
    extendBootTimer();
    setServerVersionToSidebar(_serverInfo.version);
    setVersion(_serverInfo.version);
  },
  setWebClientBridgeVersion,
  getWebClientBridgeVersion,
  setUrlResolver,
  setBadge: setBadgeFromWebClient,
  setUnreadAlertEnabled,
  setFavicon,
  setBackground,
  setTitle,
  setUserPresenceDetection,
  reassertUserPresenceDetection,
  setUserLoggedIn,
  setUserRoles,
  setUserPresence,
  onPresenceChangeRequested,
  setUserPresenceState,
  onUserPresenceStateReported,
  setUserStatusChangeHandler,
  reportMediaCapture,
  setUserThemeAppearance,
  createNotification,
  destroyNotification,
  dispatchCustomNotification,
  closeCustomNotification,
  getInternalVideoChatWindowEnabled,
  openInternalVideoChatWindow,
  setGitCommitHash,
  writeTextToClipboard,
  getOutlookEvents,
  setOutlookExchangeUrl,
  hasOutlookCredentials,
  clearOutlookCredentials,
  setUserToken,
  setSidebarCustomTheme,
  openDocumentViewer,
  supportedDocumentViewerFormats,
  openInBrowser,
  reloadServer,
  isUiPreviewActive,
  getE2ePdfPreviewSizeLimit,
  onTelephonyCallRequested,
  onNavigateToRoute,
  e2eeSearch: isE2EESearchSupported() ? e2eeSearch : undefined,
};
