/* eslint-disable complexity */
import type { Reducer } from 'redux';

import { AGENT_CREDENTIALS_SAVED } from '../agent/common';
import { APP_SETTINGS_LOADED } from '../app/actions';
import { DEEP_LINKS_SERVER_ADDED } from '../deepLinks/actions';
import { OUTLOOK_CALENDAR_SAVE_CREDENTIALS } from '../outlookCalendar/actions';
import type { ActionOf } from '../store/actions';
import type { SIDE_BAR_SERVER_REMOVE } from '../ui/actions';
import {
  WEBVIEW_PAGE_TITLE_CHANGED,
  ADD_SERVER_VIEW_SERVER_ADDED,
  SIDE_BAR_REMOVE_SERVER_CLICKED,
  SIDE_BAR_SERVERS_SORTED,
  WEBVIEW_DID_NAVIGATE,
  WEBVIEW_SIDEBAR_STYLE_CHANGED,
  WEBVIEW_TITLE_CHANGED,
  WEBVIEW_UNREAD_CHANGED,
  WEBVIEW_USER_LOGGED_IN,
  WEBVIEW_USER_ROLES_CHANGED,
  WEBVIEW_USER_PRESENCE_CHANGED,
  WEBVIEW_FAVICON_CHANGED,
  WEBVIEW_AUDIO_STATE_CHANGED,
  WEBVIEW_AUDIO_MUTED_CHANGED,
  WEBVIEW_MEDIA_CAPTURE_CHANGED,
  WEBVIEW_DID_START_LOADING,
  WEBVIEW_BECAME_RESPONSIVE,
  WEBVIEW_DID_FAIL_LOAD,
  WEBVIEW_READY,
  WEBVIEW_ATTACHED,
  WEBVIEW_GIT_COMMIT_HASH_CHANGED,
  WEBVIEW_ALLOWED_REDIRECTS_CHANGED,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
  WEBVIEW_SERVER_UNIQUE_ID_UPDATED,
  WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
  WEBVIEW_SERVER_VERSION_UPDATED,
  SUPPORTED_VERSION_DIALOG_DISMISS,
  WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED,
} from '../ui/actions';
import { SERVERS_LOADED, SERVER_UI_PREVIEW_CHANGED } from './actions';
import { getServerLoadUrl, isConferencePageUrl } from './common';
import type { Server } from './common';

const ensureUrlFormat = (serverUrl: string | null): string => {
  if (serverUrl) {
    return new URL(serverUrl).href;
  }

  throw new Error('cannot handle null server URLs');
};

type ServersActionTypes =
  | ActionOf<typeof ADD_SERVER_VIEW_SERVER_ADDED>
  | ActionOf<typeof DEEP_LINKS_SERVER_ADDED>
  | ActionOf<typeof SERVERS_LOADED>
  | ActionOf<typeof AGENT_CREDENTIALS_SAVED>
  | ActionOf<typeof SIDE_BAR_REMOVE_SERVER_CLICKED>
  | ActionOf<typeof SIDE_BAR_SERVERS_SORTED>
  | ActionOf<typeof WEBVIEW_DID_NAVIGATE>
  | ActionOf<typeof WEBVIEW_SIDEBAR_STYLE_CHANGED>
  | ActionOf<typeof WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED>
  | ActionOf<typeof WEBVIEW_GIT_COMMIT_HASH_CHANGED>
  | ActionOf<typeof WEBVIEW_TITLE_CHANGED>
  | ActionOf<typeof WEBVIEW_UNREAD_CHANGED>
  | ActionOf<typeof WEBVIEW_USER_LOGGED_IN>
  | ActionOf<typeof WEBVIEW_USER_ROLES_CHANGED>
  | ActionOf<typeof WEBVIEW_USER_PRESENCE_CHANGED>
  | ActionOf<typeof WEBVIEW_ALLOWED_REDIRECTS_CHANGED>
  | ActionOf<typeof WEBVIEW_FAVICON_CHANGED>
  | ActionOf<typeof WEBVIEW_AUDIO_STATE_CHANGED>
  | ActionOf<typeof WEBVIEW_AUDIO_MUTED_CHANGED>
  | ActionOf<typeof WEBVIEW_MEDIA_CAPTURE_CHANGED>
  | ActionOf<typeof APP_SETTINGS_LOADED>
  | ActionOf<typeof WEBVIEW_DID_START_LOADING>
  | ActionOf<typeof WEBVIEW_BECAME_RESPONSIVE>
  | ActionOf<typeof WEBVIEW_DID_FAIL_LOAD>
  | ActionOf<typeof WEBVIEW_READY>
  | ActionOf<typeof WEBVIEW_ATTACHED>
  | ActionOf<typeof OUTLOOK_CALENDAR_SAVE_CREDENTIALS>
  | ActionOf<typeof SERVER_UI_PREVIEW_CHANGED>
  | ActionOf<typeof WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED>
  | ActionOf<typeof WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING>
  | ActionOf<typeof WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR>
  | ActionOf<typeof WEBVIEW_SERVER_UNIQUE_ID_UPDATED>
  | ActionOf<typeof WEBVIEW_SERVER_IS_SUPPORTED_VERSION>
  | ActionOf<typeof WEBVIEW_SERVER_VERSION_UPDATED>
  | ActionOf<typeof SUPPORTED_VERSION_DIALOG_DISMISS>
  | ActionOf<typeof WEBVIEW_PAGE_TITLE_CHANGED>
  | ActionOf<typeof SIDE_BAR_SERVER_REMOVE>;

// Returns the original object (preserving identity) when the patch would not
// change any field — a new array identity here re-renders every
// server-subscribed component, so no-op actions must not mint one.
const patchServer = (server: Server, patch: Server): Server => {
  const changed = Object.entries(patch).some(
    ([key, value]) => !Object.is(server[key as keyof Server], value)
  );
  return changed ? { ...server, ...patch } : server;
};

// Only the add and deep-link actions may create a server. Any other action
// uses update, so a late event from a removed server cannot add it back.
const upsert = (state: Server[], server: Server): Server[] => {
  const index = state.findIndex(({ url }) => url === server.url);

  if (index === -1) {
    return [...state, server];
  }

  const patched = patchServer(state[index], server);
  return patched === state[index]
    ? state
    : state.map((_server, i) => (i === index ? patched : _server));
};

const update = (state: Server[], server: Server): Server[] => {
  const index = state.findIndex(({ url }) => url === server.url);

  if (index === -1) {
    return state;
  }

  const patched = patchServer(state[index], server);
  return patched === state[index]
    ? state
    : state.map((_server, i) => (i === index ? patched : _server));
};

// A server URL saved without a trailing slash (`/chat`) must not match a
// sibling path such as `/chat-other`.
const isUnderPath = (pageUrl: string, baseUrl: string): boolean => {
  if (!pageUrl.startsWith(baseUrl)) return false;
  const rest = pageUrl.slice(baseUrl.length);
  return baseUrl.endsWith('/') || rest === '' || /^[/?#]/.test(rest);
};

// A page belongs to the server when it has the server's origin and is under
// the server's path. An invalid URL belongs to no server.
const isServerPage = (pageUrl: string, serverUrl: Server['url']): boolean => {
  try {
    return (
      new URL(pageUrl).origin === new URL(serverUrl).origin &&
      isUnderPath(pageUrl, getServerLoadUrl(serverUrl))
    );
  } catch {
    return false;
  }
};

export const servers: Reducer<Server[], ServersActionTypes> = (
  state = [],
  action
) => {
  switch (action.type) {
    case ADD_SERVER_VIEW_SERVER_ADDED:
    case DEEP_LINKS_SERVER_ADDED: {
      const url = action.payload;
      return upsert(state, { url, title: url });
    }

    case SIDE_BAR_REMOVE_SERVER_CLICKED: {
      const _url = action.payload;
      return state.filter(({ url }) => url !== _url);
    }

    case SIDE_BAR_SERVERS_SORTED: {
      const urls = action.payload;
      return [...state].sort(
        ({ url: a }, { url: b }) => urls.indexOf(a) - urls.indexOf(b)
      );
    }

    case WEBVIEW_TITLE_CHANGED: {
      const { url, title = url } = action.payload;
      return update(state, { url, title });
    }

    case WEBVIEW_PAGE_TITLE_CHANGED: {
      const { url, pageTitle } = action.payload;
      return update(state, { url, pageTitle });
    }

    case WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED: {
      const { url, supportedVersions, source } = action.payload;
      return update(state, {
        url,
        supportedVersions,
        supportedVersionsSource: source,
        supportedVersionsFetchState: 'success',
      });
    }

    case WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING: {
      const { url } = action.payload;
      return update(state, { url, supportedVersionsFetchState: 'loading' });
    }

    case WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR: {
      const { url } = action.payload;
      return update(state, { url, supportedVersionsFetchState: 'error' });
    }

    case SUPPORTED_VERSION_DIALOG_DISMISS: {
      const { url } = action.payload;
      return update(state, { url, expirationMessageLastTimeShown: new Date() });
    }

    case WEBVIEW_SERVER_UNIQUE_ID_UPDATED: {
      const { url, uniqueID } = action.payload;
      return update(state, { url, uniqueID });
    }

    case WEBVIEW_SERVER_IS_SUPPORTED_VERSION: {
      const { url, isSupportedVersion } = action.payload;
      return update(state, {
        url,
        isSupportedVersion,
        supportedVersionsValidatedAt: new Date(),
      });
    }

    case WEBVIEW_SERVER_VERSION_UPDATED: {
      const { url, version, gitCommitHash } = action.payload;
      // Only overwrite gitCommitHash when the payload provides one. The same
      // action is dispatched from the renderer preload's setVersion without a
      // hash; preserving the value avoids erasing the commit hash captured
      // from /api/info, which the SupportedVersionDialog needs for sha-based
      // exception matching.
      const patch: Server =
        gitCommitHash !== undefined
          ? { url, version, gitCommitHash }
          : { url, version };
      return update(state, patch);
    }

    case WEBVIEW_UNREAD_CHANGED: {
      const { url, badge } = action.payload;
      return update(state, { url, badge });
    }

    case WEBVIEW_USER_LOGGED_IN: {
      const { url, userLoggedIn } = action.payload;
      return update(state, { url, userLoggedIn });
    }

    case WEBVIEW_USER_ROLES_CHANGED: {
      const { url, userRoles } = action.payload;
      return update(state, { url, userRoles });
    }

    case WEBVIEW_USER_PRESENCE_CHANGED: {
      const {
        url,
        presence,
        presenceStatusText,
        presenceConnection,
        presenceSupported,
        presenceStatusExpiresAt,
        presenceAvailableStatuses,
        presenceCustomStatuses,
      } = action.payload;
      return update(state, {
        url,
        presence,
        presenceStatusText,
        presenceConnection,
        presenceSupported,
        presenceStatusExpiresAt,
        presenceAvailableStatuses,
        presenceCustomStatuses,
      });
    }

    case WEBVIEW_ALLOWED_REDIRECTS_CHANGED: {
      const { url, allowedRedirects } = action.payload;
      return update(state, { url, allowedRedirects });
    }

    case WEBVIEW_SIDEBAR_STYLE_CHANGED: {
      const { url, style } = action.payload;
      return update(state, { url, style });
    }

    case WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED: {
      const { url, customTheme } = action.payload;
      return update(state, { url, customTheme });
    }

    case WEBVIEW_GIT_COMMIT_HASH_CHANGED: {
      const { url, gitCommitHash } = action.payload;
      return update(state, { url, gitCommitHash });
    }

    case WEBVIEW_FAVICON_CHANGED: {
      const { url, favicon } = action.payload;
      return update(state, { url, favicon });
    }

    case WEBVIEW_AUDIO_STATE_CHANGED: {
      const { url, isAudible } = action.payload;
      return update(state, { url, isAudible });
    }

    case WEBVIEW_AUDIO_MUTED_CHANGED: {
      const { url, isAudioMuted } = action.payload;
      return update(state, { url, isAudioMuted });
    }

    case WEBVIEW_MEDIA_CAPTURE_CHANGED: {
      const { url, source, state: captureState } = action.payload;
      const index = state.findIndex((server) => server.url === url);
      if (index === -1) {
        return state;
      }
      const server = state[index];
      const nextMediaCapture = { ...server.mediaCapture };
      if (captureState === null) {
        delete nextMediaCapture[source];
      } else {
        nextMediaCapture[source] = captureState;
      }
      return update(state, { url, mediaCapture: nextMediaCapture });
    }

    case WEBVIEW_DID_NAVIGATE: {
      const { url, pageUrl } = action.payload;
      if (
        pageUrl &&
        isServerPage(pageUrl, url) &&
        !isConferencePageUrl(pageUrl, url)
      ) {
        return update(state, { url, lastPath: pageUrl });
      }

      return state;
    }

    case WEBVIEW_DID_START_LOADING:
    case WEBVIEW_BECAME_RESPONSIVE: {
      const { url } = action.payload;
      return update(state, { url, failed: false, failure: undefined });
    }

    case WEBVIEW_DID_FAIL_LOAD: {
      const { url, isMainFrame, failure } = action.payload;
      if (isMainFrame) {
        return update(state, { url, failed: true, failure });
      }

      return state;
    }

    case SERVERS_LOADED: {
      const { servers = state } = action.payload;
      return servers.map((server: Server) => ({
        ...server,
        url: ensureUrlFormat(server.url),
        isAudible: false,
        isAudioMuted: false,
        mediaCapture: undefined,
        failure: undefined,
      }));
    }

    case APP_SETTINGS_LOADED: {
      const { servers = state } = action.payload;
      return servers.map((server: Server) => ({
        ...server,
        url: ensureUrlFormat(server.url),
        isAudible: false,
        isAudioMuted: false,
        mediaCapture: undefined,
        // Previews live in memory only, so none survive a restart.
        uiPreview: undefined,
        uiPreviewSource: undefined,
        // A webContents id is valid for one run only. A stale one can equal
        // the id of another server's webview, so a lookup by id would name
        // the wrong server. The webview sets the id again when it attaches.
        webContentsId: undefined,
      }));
    }

    case WEBVIEW_READY: {
      const { url, webContentsId } = action.payload;
      return update(state, { url, webContentsId });
    }

    case WEBVIEW_ATTACHED: {
      const { url, webContentsId } = action.payload;
      return update(state, { url, webContentsId });
    }

    case AGENT_CREDENTIALS_SAVED: {
      const { url, agentCredentials } = action.payload;
      return update(state, { url, agentCredentials });
    }

    case OUTLOOK_CALENDAR_SAVE_CREDENTIALS: {
      const { url, outlookCredentials } = action.payload;
      return update(state, { url, outlookCredentials });
    }

    case SERVER_UI_PREVIEW_CHANGED: {
      const { url, uiPreview, uiPreviewSource } = action.payload;
      return state.map((server) =>
        server.url === url ? { ...server, uiPreview, uiPreviewSource } : server
      );
    }

    default:
      return state;
  }
};
