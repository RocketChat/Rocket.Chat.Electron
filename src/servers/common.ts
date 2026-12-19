import type { AgentCredentials } from '../agent/common';
import type { OutlookCredentials } from '../outlookCalendar/type';
import type { SupportedVersions } from './supportedVersions/types';

export type UserPresence = 'online' | 'away' | 'busy' | 'offline';

export type MediaCaptureState = {
  camera: boolean;
  microphone: boolean;
  screen: boolean;
};

export type MediaCaptureSource = 'workspace' | 'videoCall';

export type ServerFailureKind =
  | 'load-failed'
  | 'unresponsive'
  | 'stuck'
  | 'renderer-gone';

/** Why the server view shows the failure view, kept for the user to read and copy. */
export type ServerFailure = {
  kind: ServerFailureKind;
  /** ISO time of the failure. */
  at: string;
  /**
   * ISO time of the first failure since the page last loaded, when it is
   * earlier than `at`. The automatic reloads keep failing in the meantime.
   */
  since?: string;
  /** Chromium net error code, for `load-failed`. */
  errorCode?: number;
  /** Chromium net error name, for `load-failed`. */
  errorDescription?: string;
  /** The URL that did not load, without its query string or fragment. */
  url?: string;
  /** Why navigation got stuck, or why the renderer is gone. */
  reason?: string;
  /** Exit code of the renderer, for `renderer-gone`. */
  exitCode?: number;
  /** Directory that holds the app's log files. */
  logsPath?: string;
};

export type Server = {
  url: string;
  title?: string;
  pageTitle?: string;
  badge?: '•' | number;
  favicon?: string | null;
  style?: {
    background: string | null;
    color: string | null;
    border: string | null;
  };
  customTheme?: string;
  lastPath?: string;
  failed?: boolean;
  failure?: ServerFailure;
  webContentsId?: number;
  userLoggedIn?: boolean;
  userRoles?: string[];
  gitCommitHash?: string;
  allowedRedirects?: string[];
  outlookCredentials?: OutlookCredentials;
  agentCredentials?: AgentCredentials;
  version?: string;
  uniqueID?: string;
  isSupportedVersion?: boolean;
  supportedVersionsSource?: 'server' | 'cloud' | 'builtin';
  supportedVersions?: SupportedVersions;
  supportedVersionsFetchState?: 'idle' | 'loading' | 'success' | 'error';
  expirationMessageLastTimeShown?: Date;
  supportedVersionsValidatedAt?: Date;
  /** Label of the web UI preview loaded in place of the server's UI, if any. */
  uiPreview?: string;
  /** Settings input of that preview, which keys its UI preview history entry. */
  uiPreviewSource?: string;
  presence?: UserPresence;
  presenceStatusText?: string;
  presenceConnection?: 'connected' | 'connecting' | 'disconnected';
  presenceSupported?: boolean;
  presenceStatusExpiresAt?: string;
  presenceAvailableStatuses?: UserPresence[];
  presenceCustomStatuses?: { id: string; name: string; status: UserPresence }[];
  isAudible?: boolean;
  isAudioMuted?: boolean;
  mediaCapture?: Partial<Record<MediaCaptureSource, MediaCaptureState>>;
};

// Conference pages host a call and are built to run in their own window; a
// server view restored onto one has no way back to the app.
export const isConferencePageUrl = (
  pageUrl: string,
  serverUrl: Server['url']
): boolean => {
  try {
    const page = new URL(pageUrl);
    const server = new URL(serverUrl);
    if (page.origin !== server.origin) {
      return false;
    }
    const { pathname } = page;
    const basePath = server.pathname.replace(/\/?$/, '/');
    return (
      pathname.startsWith(basePath) &&
      /^conference(\/|$)/.test(pathname.slice(basePath.length))
    );
  } catch {
    return false;
  }
};

// Chromium's fetch rejects a URL that includes credentials, and the web client
// builds its request URLs from the page URL. A workspace URL keeps its
// credentials for the HTTP login handler (src/navigation/main.ts), but its
// pages load without them.
export const getServerLoadUrl = (serverUrl: Server['url']): string => {
  try {
    const url = new URL(serverUrl);
    if (!url.username && !url.password) {
      return serverUrl;
    }
    url.username = '';
    url.password = '';
    return url.href;
  } catch {
    return serverUrl;
  }
};

// Logs and reports must not hold the password of a credentialed workspace URL.
export const redactServerUrl = getServerLoadUrl;

// URL userinfo is percent-encoded (`p%40ss`). A Basic header or a login
// callback needs the raw value (`p@ss`).
export const decodeUrlUserInfo = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

// A page of a credentialed workspace URL loads without the credentials, so
// match it against the load URL.
export const isServerPageUrl = (
  pageUrl: string,
  serverUrl: Server['url']
): boolean =>
  pageUrl.startsWith(getServerLoadUrl(serverUrl).replace(/\/$/, ''));

export const enum ServerUrlResolutionStatus {
  OK = 'ok',
  INVALID_URL = 'invalid-url',
  TIMEOUT = 'timeout',
  INVALID = 'invalid',
}

export type ServerUrlResolutionResult =
  | [resolvedServerUrl: Server['url'], result: ServerUrlResolutionStatus.OK]
  | [
      resolvedServerUrl: Server['url'],
      result: Exclude<ServerUrlResolutionStatus, 'OK'>,
      error: Error,
    ];

export const isServerUrlResolutionResult = (
  obj: unknown
): obj is ServerUrlResolutionResult => {
  if (!Array.isArray(obj)) {
    return false;
  }
  return (
    (obj.length === 3 &&
      typeof obj[0] === 'string' &&
      [
        ServerUrlResolutionStatus.INVALID,
        ServerUrlResolutionStatus.INVALID_URL,
        ServerUrlResolutionStatus.TIMEOUT,
      ].includes(obj[1]) &&
      typeof obj[2] === 'object') ||
    (obj.length === 2 &&
      typeof obj[0] === 'string' &&
      obj[1] === ServerUrlResolutionStatus.OK)
  );
};
