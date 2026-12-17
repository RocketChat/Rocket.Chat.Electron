import { APP_SETTINGS_LOADED } from '../../../app/actions';
import { DEEP_LINKS_SERVER_ADDED } from '../../../deepLinks/actions';
import { OUTLOOK_CALENDAR_SAVE_CREDENTIALS } from '../../../outlookCalendar/actions';
import {
  ADD_SERVER_VIEW_SERVER_ADDED,
  SIDE_BAR_REMOVE_SERVER_CLICKED,
  SIDE_BAR_SERVERS_SORTED,
  WEBVIEW_PAGE_TITLE_CHANGED,
  WEBVIEW_DID_NAVIGATE,
  WEBVIEW_SIDEBAR_STYLE_CHANGED,
  WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED,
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
} from '../../../ui/actions';
import { SERVERS_LOADED } from '../../actions';
import type { Server } from '../../common';
import { servers } from '../../reducers';

const url = 'https://open.rocket.chat/';
const existing: Server = { url, title: 'Open' };

describe('servers reducer', () => {
  it('should return initial state as empty array', () => {
    expect(servers(undefined, { type: 'UNKNOWN_ACTION' } as any)).toEqual([]);
  });

  it('should return current state on unknown action', () => {
    const state = [existing];
    expect(servers(state, { type: 'UNKNOWN_ACTION' } as any)).toBe(state);
  });

  describe('ADD_SERVER_VIEW_SERVER_ADDED / DEEP_LINKS_SERVER_ADDED (upsert insert)', () => {
    it('should add a new server with url as title', () => {
      const newState = servers([], {
        type: ADD_SERVER_VIEW_SERVER_ADDED,
        payload: url,
      } as any);

      expect(newState).toEqual([{ url, title: url }]);
    });

    it('should handle DEEP_LINKS_SERVER_ADDED the same way', () => {
      const newState = servers([], {
        type: DEEP_LINKS_SERVER_ADDED,
        payload: url,
      } as any);

      expect(newState).toEqual([{ url, title: url }]);
    });

    it('should merge into an existing server (upsert update path)', () => {
      const newState = servers([existing], {
        type: ADD_SERVER_VIEW_SERVER_ADDED,
        payload: url,
      } as any);

      expect(newState).toEqual([{ url, title: url }]);
      expect(newState).not.toBe([existing]);
    });
  });

  describe('SIDE_BAR_REMOVE_SERVER_CLICKED', () => {
    it('should remove the server with matching url', () => {
      const other: Server = { url: 'https://other.rocket.chat/' };
      const newState = servers([existing, other], {
        type: SIDE_BAR_REMOVE_SERVER_CLICKED,
        payload: url,
      } as any);

      expect(newState).toEqual([other]);
    });
  });

  describe('SIDE_BAR_SERVERS_SORTED', () => {
    it('should sort servers by the order of urls in payload', () => {
      const a: Server = { url: 'https://a/' };
      const b: Server = { url: 'https://b/' };
      const c: Server = { url: 'https://c/' };

      const newState = servers([c, a, b], {
        type: SIDE_BAR_SERVERS_SORTED,
        payload: ['https://a/', 'https://b/', 'https://c/'],
      } as any);

      expect(newState.map((s) => s.url)).toEqual([
        'https://a/',
        'https://b/',
        'https://c/',
      ]);
    });
    it('does not mutate the input state array and returns a new reference', () => {
      const state: Server[] = [
        { url: 'https://server1.com' },
        { url: 'https://server2.com' },
      ];

      const result = servers(state, {
        type: SIDE_BAR_SERVERS_SORTED,
        payload: ['https://server2.com', 'https://server1.com'],
      });

      expect(result).not.toBe(state);
      expect(state.map((s) => s.url)).toEqual([
        'https://server1.com',
        'https://server2.com',
      ]);
    });
  });

  describe('WEBVIEW_TITLE_CHANGED', () => {
    it('should update the title', () => {
      const newState = servers([existing], {
        type: WEBVIEW_TITLE_CHANGED,
        payload: { url, title: 'New Title' },
      } as any);

      expect(newState[0].title).toBe('New Title');
    });

    it('should fall back to url when title is missing', () => {
      const newState = servers([existing], {
        type: WEBVIEW_TITLE_CHANGED,
        payload: { url },
      } as any);

      expect(newState[0].title).toBe(url);
    });
  });

  describe('WEBVIEW_PAGE_TITLE_CHANGED', () => {
    it('should update the pageTitle', () => {
      const newState = servers([existing], {
        type: WEBVIEW_PAGE_TITLE_CHANGED,
        payload: { url, pageTitle: 'Page' },
      } as any);

      expect(newState[0].pageTitle).toBe('Page');
    });
  });

  describe('WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED', () => {
    it('should set supportedVersions, source and success fetch state', () => {
      const supportedVersions = { foo: 'bar' };
      const newState = servers([existing], {
        type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED,
        payload: { url, supportedVersions, source: 'cloud' },
      } as any);

      expect(newState[0].supportedVersions).toBe(supportedVersions);
      expect(newState[0].supportedVersionsSource).toBe('cloud');
      expect(newState[0].supportedVersionsFetchState).toBe('success');
    });
  });

  describe('WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING', () => {
    it('should set fetch state to loading', () => {
      const newState = servers([existing], {
        type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
        payload: { url },
      } as any);

      expect(newState[0].supportedVersionsFetchState).toBe('loading');
    });
  });

  describe('WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR', () => {
    it('should set fetch state to error', () => {
      const newState = servers([existing], {
        type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
        payload: { url },
      } as any);

      expect(newState[0].supportedVersionsFetchState).toBe('error');
    });
  });

  describe('SUPPORTED_VERSION_DIALOG_DISMISS', () => {
    it('should set expirationMessageLastTimeShown to a Date', () => {
      const newState = servers([existing], {
        type: SUPPORTED_VERSION_DIALOG_DISMISS,
        payload: { url },
      } as any);

      expect(newState[0].expirationMessageLastTimeShown).toBeInstanceOf(Date);
    });
  });

  describe('WEBVIEW_SERVER_UNIQUE_ID_UPDATED', () => {
    it('should set uniqueID', () => {
      const newState = servers([existing], {
        type: WEBVIEW_SERVER_UNIQUE_ID_UPDATED,
        payload: { url, uniqueID: 'abc' },
      } as any);

      expect(newState[0].uniqueID).toBe('abc');
    });

    it('should not resurrect a ghost server for a url not present in state', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_SERVER_UNIQUE_ID_UPDATED,
        payload: { url: 'https://deleted.rocket.chat/', uniqueID: 'abc' },
      } as any);

      expect(newState).toBe(state);
      expect(newState).toHaveLength(1);
    });
  });

  describe('WEBVIEW_SERVER_IS_SUPPORTED_VERSION', () => {
    it('should set isSupportedVersion and validatedAt', () => {
      const newState = servers([existing], {
        type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
        payload: { url, isSupportedVersion: true },
      } as any);

      expect(newState[0].isSupportedVersion).toBe(true);
      expect(newState[0].supportedVersionsValidatedAt).toBeInstanceOf(Date);
    });
  });

  describe('supported-version actions after the server was removed', () => {
    const removedUrl = 'https://removed.rocket.chat/';
    const cases: [
      string,
      (serverUrl: string) => Record<string, unknown>,
      (server: Server) => unknown,
    ][] = [
      [
        WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED,
        (serverUrl) => ({
          url: serverUrl,
          supportedVersions: { foo: 'bar' },
          source: 'cloud',
        }),
        (server) => server.supportedVersionsFetchState,
      ],
      [
        WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
        (serverUrl) => ({ url: serverUrl }),
        (server) => server.supportedVersionsFetchState,
      ],
      [
        WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
        (serverUrl) => ({ url: serverUrl }),
        (server) => server.supportedVersionsFetchState,
      ],
      [
        SUPPORTED_VERSION_DIALOG_DISMISS,
        (serverUrl) => ({ url: serverUrl }),
        (server) => server.expirationMessageLastTimeShown,
      ],
      [
        WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
        (serverUrl) => ({ url: serverUrl, isSupportedVersion: true }),
        (server) => server.isSupportedVersion,
      ],
    ];

    it.each(cases)(
      '%s returns the same state when the server is not in it',
      (type, payload) => {
        const state = [existing];
        expect(
          servers(state, { type, payload: payload(removedUrl) } as any)
        ).toBe(state);
      }
    );

    it.each(cases)(
      '%s still updates a server that is in the state',
      (type, payload, read) => {
        const newState = servers([existing], {
          type,
          payload: payload(url),
        } as any);

        expect(newState).toHaveLength(1);
        expect(newState[0].url).toBe(url);
        expect(newState[0].title).toBe(existing.title);
        expect(read(newState[0])).toBeDefined();
      }
    );
  });

  describe('webview actions after the server was removed', () => {
    const removedUrl = 'https://removed.rocket.chat/';
    const cases: [
      string,
      (serverUrl: string) => Record<string, unknown>,
      (server: Server) => unknown,
      unknown,
    ][] = [
      [
        WEBVIEW_TITLE_CHANGED,
        (serverUrl) => ({ url: serverUrl, title: 'Title' }),
        (server) => server.title,
        'Title',
      ],
      [
        WEBVIEW_PAGE_TITLE_CHANGED,
        (serverUrl) => ({ url: serverUrl, pageTitle: 'Page' }),
        (server) => server.pageTitle,
        'Page',
      ],
      [
        WEBVIEW_UNREAD_CHANGED,
        (serverUrl) => ({ url: serverUrl, badge: 2 }),
        (server) => server.badge,
        2,
      ],
      [
        WEBVIEW_USER_LOGGED_IN,
        (serverUrl) => ({ url: serverUrl, userLoggedIn: true }),
        (server) => server.userLoggedIn,
        true,
      ],
      [
        WEBVIEW_USER_ROLES_CHANGED,
        (serverUrl) => ({ url: serverUrl, userRoles: ['admin'] }),
        (server) => server.userRoles,
        ['admin'],
      ],
      [
        WEBVIEW_USER_PRESENCE_CHANGED,
        (serverUrl) => ({ url: serverUrl, presence: 'online' }),
        (server) => server.presence,
        'online',
      ],
      [
        WEBVIEW_ALLOWED_REDIRECTS_CHANGED,
        (serverUrl) => ({
          url: serverUrl,
          allowedRedirects: ['https://sso.example/'],
        }),
        (server) => server.allowedRedirects,
        ['https://sso.example/'],
      ],
      [
        WEBVIEW_SIDEBAR_STYLE_CHANGED,
        (serverUrl) => ({
          url: serverUrl,
          style: { background: '#fff', color: '#000', border: '#ccc' },
        }),
        (server) => server.style,
        { background: '#fff', color: '#000', border: '#ccc' },
      ],
      [
        WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED,
        (serverUrl) => ({ url: serverUrl, customTheme: 'theme' }),
        (server) => server.customTheme,
        'theme',
      ],
      [
        WEBVIEW_FAVICON_CHANGED,
        (serverUrl) => ({ url: serverUrl, favicon: 'favicon.png' }),
        (server) => server.favicon,
        'favicon.png',
      ],
      [
        WEBVIEW_DID_NAVIGATE,
        (serverUrl) => ({
          url: serverUrl,
          pageUrl: `${serverUrl}channel/general`,
        }),
        (server) => server.lastPath,
        `${url}channel/general`,
      ],
      [
        WEBVIEW_DID_START_LOADING,
        (serverUrl) => ({ url: serverUrl }),
        (server) => server.failed,
        false,
      ],
      [
        WEBVIEW_BECAME_RESPONSIVE,
        (serverUrl) => ({ url: serverUrl }),
        (server) => server.failed,
        false,
      ],
      [
        WEBVIEW_DID_FAIL_LOAD,
        (serverUrl) => ({
          url: serverUrl,
          isMainFrame: true,
          failure: { kind: 'unresponsive' },
        }),
        (server) => server.failed,
        true,
      ],
      [
        OUTLOOK_CALENDAR_SAVE_CREDENTIALS,
        (serverUrl) => ({
          url: serverUrl,
          outlookCredentials: {
            userId: 'user',
            serverUrl: 'https://outlook.example/',
            login: 'login',
            password: 'password',
          },
        }),
        (server) => server.outlookCredentials,
        {
          userId: 'user',
          serverUrl: 'https://outlook.example/',
          login: 'login',
          password: 'password',
        },
      ],
    ];

    it.each(cases)(
      '%s returns the same state when the server is not in it',
      (type, payload) => {
        const state = [existing];
        expect(
          servers(state, { type, payload: payload(removedUrl) } as any)
        ).toBe(state);
      }
    );

    it.each(cases)(
      '%s still updates a server that is in the state',
      (type, payload, read, expected) => {
        const newState = servers([existing], {
          type,
          payload: payload(url),
        } as any);

        expect(newState).toHaveLength(1);
        expect(newState[0].url).toBe(url);
        expect(read(newState[0])).toEqual(expected);
      }
    );
  });

  describe('WEBVIEW_SERVER_VERSION_UPDATED', () => {
    it('should set version and gitCommitHash when hash provided', () => {
      const newState = servers([existing], {
        type: WEBVIEW_SERVER_VERSION_UPDATED,
        payload: { url, version: '7.0.0', gitCommitHash: 'deadbeef' },
      } as any);

      expect(newState[0].version).toBe('7.0.0');
      expect(newState[0].gitCommitHash).toBe('deadbeef');
    });

    it('should not overwrite gitCommitHash when hash is undefined', () => {
      const withHash: Server = { url, gitCommitHash: 'keepme' };
      const newState = servers([withHash], {
        type: WEBVIEW_SERVER_VERSION_UPDATED,
        payload: { url, version: '7.0.0' },
      } as any);

      expect(newState[0].version).toBe('7.0.0');
      expect(newState[0].gitCommitHash).toBe('keepme');
    });

    it('should not resurrect a ghost server for a url not present in state', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_SERVER_VERSION_UPDATED,
        payload: { url: 'https://deleted.rocket.chat/', version: '7.0.0' },
      } as any);

      expect(newState).toBe(state);
      expect(newState).toHaveLength(1);
    });
  });

  describe('WEBVIEW_UNREAD_CHANGED', () => {
    it('should set badge', () => {
      const newState = servers([existing], {
        type: WEBVIEW_UNREAD_CHANGED,
        payload: { url, badge: 5 },
      } as any);

      expect(newState[0].badge).toBe(5);
    });
  });

  describe('WEBVIEW_USER_LOGGED_IN', () => {
    it('should set userLoggedIn', () => {
      const newState = servers([existing], {
        type: WEBVIEW_USER_LOGGED_IN,
        payload: { url, userLoggedIn: true },
      } as any);

      expect(newState[0].userLoggedIn).toBe(true);
    });
  });

  describe('WEBVIEW_ALLOWED_REDIRECTS_CHANGED', () => {
    it('should set allowedRedirects', () => {
      const newState = servers([existing], {
        type: WEBVIEW_ALLOWED_REDIRECTS_CHANGED,
        payload: { url, allowedRedirects: ['https://x/'] },
      } as any);

      expect(newState[0].allowedRedirects).toEqual(['https://x/']);
    });
  });

  describe('WEBVIEW_SIDEBAR_STYLE_CHANGED', () => {
    it('should set style', () => {
      const style = { background: '#000', color: '#fff', border: null };
      const newState = servers([existing], {
        type: WEBVIEW_SIDEBAR_STYLE_CHANGED,
        payload: { url, style },
      } as any);

      expect(newState[0].style).toBe(style);
    });
  });

  describe('WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED', () => {
    it('should set customTheme', () => {
      const newState = servers([existing], {
        type: WEBVIEW_SIDEBAR_CUSTOM_THEME_CHANGED,
        payload: { url, customTheme: 'dark' },
      } as any);

      expect(newState[0].customTheme).toBe('dark');
    });
  });

  describe('WEBVIEW_GIT_COMMIT_HASH_CHANGED', () => {
    it('should set gitCommitHash', () => {
      const newState = servers([existing], {
        type: WEBVIEW_GIT_COMMIT_HASH_CHANGED,
        payload: { url, gitCommitHash: 'abc123' },
      } as any);

      expect(newState[0].gitCommitHash).toBe('abc123');
    });

    it('should not resurrect a ghost server for a url not present in state', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_GIT_COMMIT_HASH_CHANGED,
        payload: { url: 'https://deleted.rocket.chat/', gitCommitHash: 'x' },
      } as any);

      expect(newState).toBe(state);
      expect(newState).toHaveLength(1);
    });
  });

  describe('WEBVIEW_FAVICON_CHANGED', () => {
    it('should set favicon', () => {
      const newState = servers([existing], {
        type: WEBVIEW_FAVICON_CHANGED,
        payload: { url, favicon: 'data:image/png;base64,xxx' },
      } as any);

      expect(newState[0].favicon).toBe('data:image/png;base64,xxx');
    });
  });

  describe('WEBVIEW_AUDIO_STATE_CHANGED', () => {
    it('should set isAudible', () => {
      const newState = servers([existing], {
        type: WEBVIEW_AUDIO_STATE_CHANGED,
        payload: { url, isAudible: true },
      } as any);

      expect(newState[0].isAudible).toBe(true);
    });
  });

  describe('WEBVIEW_AUDIO_MUTED_CHANGED', () => {
    it('should set isAudioMuted', () => {
      const newState = servers([existing], {
        type: WEBVIEW_AUDIO_MUTED_CHANGED,
        payload: { url, isAudioMuted: true },
      } as any);

      expect(newState[0].isAudioMuted).toBe(true);
    });
  });

  describe('WEBVIEW_MEDIA_CAPTURE_CHANGED', () => {
    it('should set the media capture state for a source', () => {
      const newState = servers([existing], {
        type: WEBVIEW_MEDIA_CAPTURE_CHANGED,
        payload: {
          url,
          source: 'workspace',
          state: { camera: true, microphone: false, screen: false },
        },
      } as any);

      expect(newState[0].mediaCapture).toEqual({
        workspace: { camera: true, microphone: false, screen: false },
      });
    });

    it('should merge a second source alongside an existing one', () => {
      const withWorkspace: Server = {
        ...existing,
        mediaCapture: {
          workspace: { camera: true, microphone: false, screen: false },
        },
      };

      const newState = servers([withWorkspace], {
        type: WEBVIEW_MEDIA_CAPTURE_CHANGED,
        payload: {
          url,
          source: 'videoCall',
          state: { camera: false, microphone: true, screen: false },
        },
      } as any);

      expect(newState[0].mediaCapture).toEqual({
        workspace: { camera: true, microphone: false, screen: false },
        videoCall: { camera: false, microphone: true, screen: false },
      });
    });

    it('should clear a source when state is null', () => {
      const withBoth: Server = {
        ...existing,
        mediaCapture: {
          workspace: { camera: true, microphone: false, screen: false },
          videoCall: { camera: false, microphone: true, screen: false },
        },
      };

      const newState = servers([withBoth], {
        type: WEBVIEW_MEDIA_CAPTURE_CHANGED,
        payload: { url, source: 'workspace', state: null },
      } as any);

      expect(newState[0].mediaCapture).toEqual({
        videoCall: { camera: false, microphone: true, screen: false },
      });
    });

    it('should not modify state for an unknown url', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_MEDIA_CAPTURE_CHANGED,
        payload: {
          url: 'https://unknown.rocket.chat/',
          source: 'workspace',
          state: { camera: true, microphone: false, screen: false },
        },
      } as any);

      expect(newState).toBe(state);
    });
  });

  describe('WEBVIEW_DID_NAVIGATE', () => {
    it('should set lastPath when pageUrl includes the server url', () => {
      const newState = servers([existing], {
        type: WEBVIEW_DID_NAVIGATE,
        payload: { url, pageUrl: `${url}channel/general` },
      } as any);

      expect(newState[0].lastPath).toBe(`${url}channel/general`);
    });

    it('should return unchanged state when pageUrl does not include url', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: { url, pageUrl: 'https://elsewhere/' },
      } as any);

      expect(newState).toBe(state);
    });

    it.each([
      'https://evil.example/?https://chat.example.com/',
      'https://chat.example.com.evil.net/?https://chat.example.com/',
      'not a url',
    ])(
      'should not set lastPath for a page on another origin (%s)',
      (pageUrl) => {
        const state = [{ url: 'https://chat.example.com/', title: 'Chat' }];
        const newState = servers(state, {
          type: WEBVIEW_DID_NAVIGATE,
          payload: { url: 'https://chat.example.com/', pageUrl },
        } as any);

        expect(newState).toBe(state);
      }
    );

    it('should set lastPath for a page on the server origin', () => {
      const state = [{ url: 'https://chat.example.com/', title: 'Chat' }];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: {
          url: 'https://chat.example.com/',
          pageUrl: 'https://chat.example.com/channel/general',
        },
      } as any);

      expect(newState[0].lastPath).toBe(
        'https://chat.example.com/channel/general'
      );
    });

    it('should not store a page outside the path of a subpath server', () => {
      const state = [{ url: 'https://host.example.com/chat/', title: 'Chat' }];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: {
          url: 'https://host.example.com/chat/',
          pageUrl: 'https://host.example.com/other-app/',
        },
      } as any);

      expect(newState).toBe(state);
    });

    it('should not store a sibling path of a subpath server saved without a slash', () => {
      const state = [{ url: 'https://host.example.com/chat', title: 'Chat' }];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: {
          url: 'https://host.example.com/chat',
          pageUrl: 'https://host.example.com/chat-other/channel/general',
        },
      } as any);

      expect(newState).toBe(state);
    });

    it('should store a page under a subpath server saved without a slash', () => {
      const state = [{ url: 'https://host.example.com/chat', title: 'Chat' }];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: {
          url: 'https://host.example.com/chat',
          pageUrl: 'https://host.example.com/chat/channel/general',
        },
      } as any);

      expect(newState[0].lastPath).toBe(
        'https://host.example.com/chat/channel/general'
      );
    });

    it('should not store a conference page as lastPath', () => {
      const state = [{ ...existing, lastPath: `${url}home` }];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: { url, pageUrl: `${url}conference/abc?scheduled=true` },
      } as any);

      expect(newState).toBe(state);
      expect(newState[0].lastPath).toBe(`${url}home`);
    });

    it('should return unchanged state when pageUrl is undefined', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_DID_NAVIGATE,
        payload: { url, pageUrl: undefined },
      } as any);

      expect(newState).toBe(state);
    });
  });

  describe('WEBVIEW_DID_START_LOADING', () => {
    it('should clear the failed flag', () => {
      const failed: Server = { url, failed: true };
      const newState = servers([failed], {
        type: WEBVIEW_DID_START_LOADING,
        payload: { url },
      } as any);

      expect(newState[0].failed).toBe(false);
    });

    it('should clear the failure cause', () => {
      const failed: Server = {
        url,
        failed: true,
        failure: { kind: 'unresponsive', at: '2026-11-03T12:00:00.000Z' },
      };
      const newState = servers([failed], {
        type: WEBVIEW_DID_START_LOADING,
        payload: { url },
      } as any);

      expect(newState[0].failure).toBeUndefined();
    });
  });

  describe('WEBVIEW_BECAME_RESPONSIVE', () => {
    it('should clear the failed flag', () => {
      const failed: Server = { url, failed: true };
      const newState = servers([failed], {
        type: WEBVIEW_BECAME_RESPONSIVE,
        payload: { url },
      } as any);

      expect(newState[0].failed).toBe(false);
    });
  });

  describe('WEBVIEW_DID_FAIL_LOAD', () => {
    it('should set failed when main frame', () => {
      const newState = servers([existing], {
        type: WEBVIEW_DID_FAIL_LOAD,
        payload: { url, isMainFrame: true },
      } as any);

      expect(newState[0].failed).toBe(true);
    });

    it('should keep the failure cause when main frame', () => {
      const failure = {
        kind: 'load-failed',
        at: '2026-11-03T12:00:00.000Z',
        errorCode: -105,
        errorDescription: 'ERR_NAME_NOT_RESOLVED',
      } as const;
      const newState = servers([existing], {
        type: WEBVIEW_DID_FAIL_LOAD,
        payload: { url, isMainFrame: true, failure },
      } as any);

      expect(newState[0].failure).toEqual(failure);
    });

    it('should return unchanged state when not main frame', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_DID_FAIL_LOAD,
        payload: { url, isMainFrame: false },
      } as any);

      expect(newState).toBe(state);
    });
  });

  describe('SERVERS_LOADED', () => {
    it('should normalize server urls from payload', () => {
      const newState = servers([], {
        type: SERVERS_LOADED,
        payload: { servers: [{ url: 'https://open.rocket.chat' }] },
      } as any);

      expect(newState[0].url).toBe('https://open.rocket.chat/');
    });

    it('should fall back to current state when servers missing in payload', () => {
      const state = [{ url: 'https://open.rocket.chat' } as Server];
      const newState = servers(state, {
        type: SERVERS_LOADED,
        payload: {},
      } as any);

      expect(newState[0].url).toBe('https://open.rocket.chat/');
    });

    it('should drop a failure cause saved with a persisted server', () => {
      const newState = servers([], {
        type: SERVERS_LOADED,
        payload: {
          servers: [
            {
              url: 'https://open.rocket.chat',
              failure: { kind: 'unresponsive', at: '2026-11-03T12:00:00.000Z' },
            },
          ],
        },
      } as any);

      expect(newState[0].failure).toBeUndefined();
    });

    it('should reset audio state flags and mediaCapture for a persisted server', () => {
      const newState = servers([], {
        type: SERVERS_LOADED,
        payload: {
          servers: [
            {
              url: 'https://open.rocket.chat',
              isAudible: true,
              isAudioMuted: true,
              mediaCapture: {
                workspace: { camera: true, microphone: false, screen: false },
              },
            },
          ],
        },
      } as any);

      expect(newState[0].isAudible).toBe(false);
      expect(newState[0].isAudioMuted).toBe(false);
      expect(newState[0].mediaCapture).toBeUndefined();
    });
  });

  describe('APP_SETTINGS_LOADED', () => {
    it('should normalize urls', () => {
      const newState = servers([], {
        type: APP_SETTINGS_LOADED,
        payload: { servers: [{ url: 'https://open.rocket.chat' }] },
      } as any);

      expect(newState[0].url).toBe('https://open.rocket.chat/');
    });

    it('should reset audio state flags', () => {
      const newState = servers([], {
        type: APP_SETTINGS_LOADED,
        payload: {
          servers: [
            {
              url: 'https://open.rocket.chat',
              isAudible: true,
              isAudioMuted: true,
            },
          ],
        },
      } as any);

      expect(newState[0].isAudible).toBe(false);
      expect(newState[0].isAudioMuted).toBe(false);
    });

    it('should reset mediaCapture', () => {
      const newState = servers([], {
        type: APP_SETTINGS_LOADED,
        payload: {
          servers: [
            {
              url: 'https://open.rocket.chat',
              mediaCapture: {
                workspace: { camera: true, microphone: false, screen: false },
              },
            },
          ],
        },
      } as any);

      expect(newState[0].mediaCapture).toBeUndefined();
    });

    it('should fall back to current state when servers missing', () => {
      const state = [{ url: 'https://open.rocket.chat' } as Server];
      const newState = servers(state, {
        type: APP_SETTINGS_LOADED,
        payload: {},
      } as any);

      expect(newState[0].url).toBe('https://open.rocket.chat/');
    });
  });

  describe('WEBVIEW_READY / WEBVIEW_ATTACHED (update path)', () => {
    it('should set webContentsId on an existing server', () => {
      const newState = servers([existing], {
        type: WEBVIEW_READY,
        payload: { url, webContentsId: 42 },
      } as any);

      expect(newState[0].webContentsId).toBe(42);
    });

    it('should return unchanged state for unknown url (update no-op)', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_ATTACHED,
        payload: { url: 'https://unknown/', webContentsId: 7 },
      } as any);

      expect(newState).toBe(state);
    });
  });

  describe('OUTLOOK_CALENDAR_SAVE_CREDENTIALS', () => {
    it('should set outlookCredentials', () => {
      const outlookCredentials = {
        userId: 'u',
        login: 'l',
        password: 'p',
        serverUrl: url,
      };
      const newState = servers([existing], {
        type: OUTLOOK_CALENDAR_SAVE_CREDENTIALS,
        payload: { url, outlookCredentials },
      } as any);

      expect(newState[0].outlookCredentials).toBe(outlookCredentials);
    });
  });

  describe('immutability', () => {
    it('should not mutate the original state array on upsert', () => {
      const state = [existing];
      const newState = servers(state, {
        type: WEBVIEW_TITLE_CHANGED,
        payload: { url, title: 'Changed' },
      } as any);

      expect(newState).not.toBe(state);
      expect(state[0].title).toBe('Open');
    });
  });
});
