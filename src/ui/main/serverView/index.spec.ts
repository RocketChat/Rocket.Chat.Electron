import type { BrowserWindow, Event, WebContents } from 'electron';

import { setTrustedSenderCheck } from '../../../ipc/main';
import { loggers } from '../../../logging/scopes';
import { isProtocolAllowed } from '../../../navigation/main';
import { dispatch, listen, select } from '../../../store';
import { openExternal } from '../../../utils/browserLauncher';
import {
  SIDE_BAR_SERVER_TOGGLE_MUTE,
  WEBVIEW_ATTACHED,
  WEBVIEW_AUDIO_MUTED_CHANGED,
  WEBVIEW_AUDIO_STATE_CHANGED,
  WEBVIEW_READY,
  WEBVIEW_ZOOM_LEVEL_CHANGED,
} from '../../actions';
import { selectIsContextMenuEnabled } from '../../selectors';
import { handleMediaPermissionRequest } from '../mediaPermissions';
import {
  attachGuestWebContentsEvents,
  serverReloadView,
  setVideoCallGuestMatcher,
  setupServerViewPermissionHandler,
} from './index';
import { watchStuckNavigation } from './stuckNavigation';

jest.mock('electron', () => ({
  app: {
    userAgentFallback: 'test-agent',
    name: 'Rocket.Chat',
    getVersion: jest.fn(() => '1.0.0'),
  },
  clipboard: { writeText: jest.fn() },
  Menu: { buildFromTemplate: jest.fn(() => ({ popup: jest.fn() })) },
  webContents: { fromId: jest.fn() },
}));

jest.mock('../../../ipc/main', () => ({
  handle: jest.fn(),
  setTrustedSenderCheck: jest.fn(),
}));

jest.mock('../../../navigation/main', () => ({
  isProtocolAllowed: jest.fn(),
}));

jest.mock('../../../screenSharing/serverViewScreenSharing', () => ({
  setupServerViewDisplayMedia: jest.fn(),
}));

jest.mock('../../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
  select: jest.fn(),
}));

jest.mock('../../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));

jest.mock('../mediaPermissions', () => ({
  handleMediaPermissionRequest: jest.fn(),
}));

jest.mock('../rootWindow', () => ({
  getRootWindow: jest.fn(() =>
    Promise.resolve({
      webContents: { addListener: jest.fn() },
    })
  ),
}));

jest.mock('./popupMenu', () => ({
  createPopupMenuForServerView: jest.fn(),
}));

jest.mock('./stuckNavigation', () => {
  const actual = jest.requireActual('./stuckNavigation');
  return {
    ...actual,
    watchStuckNavigation: jest.fn(actual.watchStuckNavigation),
  };
});

jest.mock('./hangRecovery', () => ({
  ...jest.requireActual('./hangRecovery'),
  startHeartbeat: jest.fn(() => ({ reset: jest.fn() })),
}));

describe('serverView attachGuestWebContentsEvents will-navigate guard', () => {
  const mockIsProtocolAllowed = isProtocolAllowed as jest.MockedFunction<
    typeof isProtocolAllowed
  >;
  const mockOpenExternal = openExternal as jest.MockedFunction<
    typeof openExternal
  >;
  const mockListen = listen as unknown as jest.Mock;

  let willNavigateHandler: (event: Event, url: string) => void;
  let webviewReadyCallback: (action: unknown) => void;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockIsProtocolAllowed.mockResolvedValue(true);

    await attachGuestWebContentsEvents();

    const webviewReadyCall = mockListen.mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_READY
    );
    webviewReadyCallback = webviewReadyCall?.[1] as (action: unknown) => void;

    const guestWebContents = {
      addListener: jest.fn(),
      on: jest.fn((event: string, handler: any) => {
        if (event === 'will-navigate') {
          willNavigateHandler = handler;
        }
      }),
      setWindowOpenHandler: jest.fn(),
      session: { setPermissionRequestHandler: jest.fn() },
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    webviewReadyCallback({
      payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
    });
  });

  const createEvent = (): Event =>
    ({ preventDefault: jest.fn() }) as unknown as Event;

  it('allows same-origin http navigation', () => {
    webviewReadyCallback({
      payload: { webContentsId: 1, url: 'http://open.rocket.chat' },
    });
    const event = createEvent();
    willNavigateHandler(event, 'http://open.rocket.chat/page');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('allows same-origin https navigation', () => {
    const event = createEvent();
    willNavigateHandler(event, 'https://open.rocket.chat/page');
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it('denies file:// navigation and does not open externally', async () => {
    mockIsProtocolAllowed.mockResolvedValueOnce(false);
    const event = createEvent();
    willNavigateHandler(event, 'file:///etc/passwd');
    expect(event.preventDefault).toHaveBeenCalled();

    await Promise.resolve();
    await Promise.resolve();

    expect(mockIsProtocolAllowed).toHaveBeenCalledWith('file:///etc/passwd');
    expect(mockOpenExternal).not.toHaveBeenCalled();
  });

  it('prevents in-app navigation and opens external markdown links externally when allowed', async () => {
    const event = createEvent();
    willNavigateHandler(event, 'https://github.com/RocketChat');

    expect(event.preventDefault).toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockIsProtocolAllowed).toHaveBeenCalledWith(
      'https://github.com/RocketChat'
    );
    expect(mockOpenExternal).toHaveBeenCalledWith(
      'https://github.com/RocketChat'
    );
  });

  it('still prevents and opens t.co links externally when allowed', async () => {
    const event = createEvent();
    willNavigateHandler(event, 'https://t.co/abc123');

    expect(event.preventDefault).toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockIsProtocolAllowed).toHaveBeenCalledWith('https://t.co/abc123');
    expect(mockOpenExternal).toHaveBeenCalledWith('https://t.co/abc123');
  });

  it('does not open externally when protocol is not allowed for external links', async () => {
    mockIsProtocolAllowed.mockResolvedValueOnce(false);
    const event = createEvent();
    willNavigateHandler(event, 'https://twitter.com/some/status');

    expect(event.preventDefault).toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockOpenExternal).not.toHaveBeenCalled();
  });

  it('prevents navigation and opens allowed custom schemes externally (e.g. mailto:)', async () => {
    const event = createEvent();
    willNavigateHandler(event, 'mailto:support@rocket.chat');

    expect(event.preventDefault).toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();

    expect(mockIsProtocolAllowed).toHaveBeenCalledWith(
      'mailto:support@rocket.chat'
    );
    expect(mockOpenExternal).toHaveBeenCalledWith('mailto:support@rocket.chat');
  });

  it('safely handles invalid URLs', () => {
    const event = createEvent();
    willNavigateHandler(event, 'not-a-valid-url');
    expect(event.preventDefault).toHaveBeenCalled();
  });

  describe('subpath-hosted workspace handling', () => {
    beforeEach(() => {
      webviewReadyCallback({
        payload: { webContentsId: 1, url: 'https://company.org/rocketchat/' },
      });
    });

    it('allows navigation within the workspace subpath', () => {
      const event = createEvent();
      willNavigateHandler(
        event,
        'https://company.org/rocketchat/channel/general'
      );
      expect(event.preventDefault).not.toHaveBeenCalled();
    });

    it('intercepts and opens external same-domain paths outside the workspace subpath', async () => {
      const event = createEvent();
      willNavigateHandler(event, 'https://company.org/wiki/page');

      expect(event.preventDefault).toHaveBeenCalled();
      await Promise.resolve();
      await Promise.resolve();

      expect(mockIsProtocolAllowed).toHaveBeenCalledWith(
        'https://company.org/wiki/page'
      );
      expect(mockOpenExternal).toHaveBeenCalledWith(
        'https://company.org/wiki/page'
      );
    });

    it('intercepts and opens links when protocol does not match (http vs https)', async () => {
      const event = createEvent();
      willNavigateHandler(
        event,
        'http://company.org/rocketchat/channel/general'
      );

      expect(event.preventDefault).toHaveBeenCalled();
      await Promise.resolve();
      await Promise.resolve();

      expect(mockIsProtocolAllowed).toHaveBeenCalledWith(
        'http://company.org/rocketchat/channel/general'
      );
      expect(mockOpenExternal).toHaveBeenCalledWith(
        'http://company.org/rocketchat/channel/general'
      );
    });
  });
});

describe('serverView audio state and mute handling', () => {
  const mockListen = listen as unknown as jest.Mock;
  const mockDispatch = dispatch as unknown as jest.Mock;
  const mockSelect = select as unknown as jest.Mock;

  beforeEach(async () => {
    jest.clearAllMocks();
    (
      isProtocolAllowed as jest.MockedFunction<typeof isProtocolAllowed>
    ).mockResolvedValue(true);

    await attachGuestWebContentsEvents();
  });

  const getWebviewReadyCallback = () => {
    const call = mockListen.mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_READY
    );
    return call?.[1] as (action: unknown) => void;
  };

  const getWebviewAttachedCallback = () => {
    const call = mockListen.mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_ATTACHED
    );
    return call?.[1] as (action: unknown) => void;
  };

  it('dispatches WEBVIEW_AUDIO_STATE_CHANGED when the guest emits audio-state-changed', () => {
    let audioStateHandler: ((event: { audible: boolean }) => void) | undefined;

    const guestWebContents = {
      addListener: jest.fn((event: string, handler: any) => {
        if (event === 'audio-state-changed') {
          audioStateHandler = handler;
        }
      }),
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      setAudioMuted: jest.fn(),
      isDestroyed: jest.fn(() => false),
      isLoading: jest.fn(() => false),
      session: { on: jest.fn() },
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    const webviewAttachedCallback = getWebviewAttachedCallback();
    webviewAttachedCallback({
      payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
    });

    expect(audioStateHandler).toBeDefined();
    audioStateHandler?.({ audible: true });

    expect(mockDispatch).toHaveBeenCalledWith({
      type: WEBVIEW_AUDIO_STATE_CHANGED,
      payload: { url: 'https://open.rocket.chat', isAudible: true },
    });
  });

  it('reports the zoom level of the guest on each load', () => {
    const domReadyHandlers: (() => void)[] = [];
    const guestWebContents = {
      addListener: jest.fn((event: string, handler: any) => {
        if (event === 'dom-ready') {
          domReadyHandlers.push(handler);
        }
      }),
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      isDestroyed: jest.fn(() => false),
      isLoading: jest.fn(() => false),
      getZoomLevel: jest.fn(() => 2),
      session: { on: jest.fn() },
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    getWebviewAttachedCallback()({
      payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
    });
    domReadyHandlers.forEach((handler) => handler());

    expect(mockDispatch).toHaveBeenCalledWith({
      type: WEBVIEW_ZOOM_LEVEL_CHANGED,
      payload: { url: 'https://open.rocket.chat', zoomLevel: 2 },
    });
  });

  it('ignores a destroyed webview that has already been replaced for the same server', () => {
    const serverUrl = 'https://open.rocket.chat';

    const createGuest = () => {
      const handlers: Record<string, (...args: any[]) => void> = {};
      const guest = {
        addListener: jest.fn((event: string, handler: any) => {
          handlers[event] = handler;
        }),
        on: jest.fn(),
        removeAllListeners: jest.fn(),
        setWindowOpenHandler: jest.fn(),
        setAudioMuted: jest.fn(),
        isAudioMuted: jest.fn(() => false),
        isDestroyed: jest.fn(() => false),
        isLoading: jest.fn(() => false),
        session: {
          on: jest.fn(),
          off: jest.fn(),
          clearStorageData: jest.fn(),
          flushStorageData: jest.fn(),
        },
      } as unknown as WebContents;
      return { guest, handlers };
    };

    const mockFromId = jest.requireMock('electron').webContents
      .fromId as jest.Mock;
    const webviewAttachedCallback = getWebviewAttachedCallback();

    const outgoing = createGuest();
    mockFromId.mockReturnValue(outgoing.guest);
    webviewAttachedCallback({ payload: { webContentsId: 1, url: serverUrl } });

    const replacement = createGuest();
    mockFromId.mockReturnValue(replacement.guest);
    webviewAttachedCallback({ payload: { webContentsId: 2, url: serverUrl } });

    mockDispatch.mockClear();
    mockSelect.mockClear();

    outgoing.handlers.destroyed?.();

    expect(mockDispatch).not.toHaveBeenCalledWith({
      type: WEBVIEW_AUDIO_STATE_CHANGED,
      payload: { url: serverUrl, isAudible: false },
    });
    expect(outgoing.guest.session.clearStorageData).not.toHaveBeenCalled();
    expect(outgoing.guest.session.flushStorageData).not.toHaveBeenCalled();

    const toggleMuteCallback = mockListen.mock.calls.find(
      ([actionType]) => actionType === SIDE_BAR_SERVER_TOGGLE_MUTE
    )?.[1] as (action: unknown) => void;
    toggleMuteCallback({ payload: serverUrl });

    expect(replacement.guest.setAudioMuted).toHaveBeenCalledWith(true);
    expect(outgoing.guest.setAudioMuted).not.toHaveBeenCalled();
  });

  it('keeps other download listeners on the shared session when a webview is destroyed', () => {
    const serverUrl = 'https://open.rocket.chat';
    const { EventEmitter } = jest.requireActual('events');
    const sharedSession = Object.assign(new EventEmitter(), {
      clearStorageData: jest.fn(),
      flushStorageData: jest.fn(),
    });
    const downloadTracker = jest.fn();
    sharedSession.on('will-download', downloadTracker);

    const createGuest = () => {
      const handlers: Record<string, Array<(...args: any[]) => void>> = {};
      const guest = {
        addListener: jest.fn((event: string, handler: any) => {
          (handlers[event] ??= []).push(handler);
        }),
        on: jest.fn(),
        removeAllListeners: jest.fn(),
        setWindowOpenHandler: jest.fn(),
        setAudioMuted: jest.fn(),
        isAudioMuted: jest.fn(() => false),
        isDestroyed: jest.fn(() => false),
        isLoading: jest.fn(() => false),
        session: sharedSession,
      } as unknown as WebContents;
      return { guest, handlers };
    };

    const mockFromId = jest.requireMock('electron').webContents
      .fromId as jest.Mock;
    const webviewAttachedCallback = getWebviewAttachedCallback();

    const outgoing = createGuest();
    mockFromId.mockReturnValue(outgoing.guest);
    webviewAttachedCallback({ payload: { webContentsId: 1, url: serverUrl } });

    const replacement = createGuest();
    mockFromId.mockReturnValue(replacement.guest);
    webviewAttachedCallback({ payload: { webContentsId: 2, url: serverUrl } });

    outgoing.handlers.destroyed?.forEach((handler) => handler());

    const listeners = sharedSession.listeners('will-download');
    expect(listeners).toHaveLength(2);
    expect(listeners).toContain(downloadTracker);
  });

  describe('audible hold-off (debounce quiet gaps)', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    const attachAudioStateHandler = (): ((event: {
      audible: boolean;
    }) => void) => {
      let audioStateHandler:
        | ((event: { audible: boolean }) => void)
        | undefined;

      const guestWebContents = {
        addListener: jest.fn((event: string, handler: any) => {
          if (event === 'audio-state-changed') {
            audioStateHandler = handler;
          }
        }),
        on: jest.fn(),
        setWindowOpenHandler: jest.fn(),
        setAudioMuted: jest.fn(),
        isDestroyed: jest.fn(() => false),
        isLoading: jest.fn(() => false),
        session: { on: jest.fn() },
      } as unknown as WebContents;

      (
        jest.requireMock('electron').webContents.fromId as jest.Mock
      ).mockReturnValue(guestWebContents);

      const webviewAttachedCallback = getWebviewAttachedCallback();
      webviewAttachedCallback({
        payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
      });

      expect(audioStateHandler).toBeDefined();
      return audioStateHandler as (event: { audible: boolean }) => void;
    };

    it('does not dispatch isAudible:false immediately on a quiet gap', () => {
      const audioStateHandler = attachAudioStateHandler();

      audioStateHandler({ audible: true });
      mockDispatch.mockClear();

      audioStateHandler({ audible: false });

      expect(mockDispatch).not.toHaveBeenCalledWith({
        type: WEBVIEW_AUDIO_STATE_CHANGED,
        payload: { url: 'https://open.rocket.chat', isAudible: false },
      });
    });

    it('dispatches isAudible:false after the hold window elapses', () => {
      const audioStateHandler = attachAudioStateHandler();

      audioStateHandler({ audible: true });
      mockDispatch.mockClear();

      audioStateHandler({ audible: false });
      jest.advanceTimersByTime(2000);

      expect(mockDispatch).toHaveBeenCalledWith({
        type: WEBVIEW_AUDIO_STATE_CHANGED,
        payload: { url: 'https://open.rocket.chat', isAudible: false },
      });
    });

    it('cancels the pending false dispatch when audio resumes within the hold window', () => {
      const audioStateHandler = attachAudioStateHandler();

      audioStateHandler({ audible: true });
      mockDispatch.mockClear();

      audioStateHandler({ audible: false });
      audioStateHandler({ audible: true });
      jest.advanceTimersByTime(2000);

      expect(mockDispatch).not.toHaveBeenCalledWith({
        type: WEBVIEW_AUDIO_STATE_CHANGED,
        payload: { url: 'https://open.rocket.chat', isAudible: false },
      });
    });
  });

  it('mutes the guest webContents on ready when the server is marked muted', () => {
    mockSelect.mockReturnValue(true);

    const guestWebContents = {
      addListener: jest.fn(),
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      setAudioMuted: jest.fn(),
      session: { setPermissionRequestHandler: jest.fn() },
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    const webviewReadyCallback = getWebviewReadyCallback();
    webviewReadyCallback({
      payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
    });

    expect(guestWebContents.setAudioMuted).toHaveBeenCalledWith(true);
  });

  it('toggles mute and dispatches WEBVIEW_AUDIO_MUTED_CHANGED on SIDE_BAR_SERVER_TOGGLE_MUTE', () => {
    const guestWebContents = {
      addListener: jest.fn(),
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      setAudioMuted: jest.fn(),
      isAudioMuted: jest.fn(() => false),
      isDestroyed: jest.fn(() => false),
      isLoading: jest.fn(() => false),
      session: { on: jest.fn() },
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    const webviewAttachedCallback = getWebviewAttachedCallback();
    webviewAttachedCallback({
      payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
    });

    const toggleMuteCall = mockListen.mock.calls.find(
      ([actionType]) => actionType === SIDE_BAR_SERVER_TOGGLE_MUTE
    );
    const toggleMuteCallback = toggleMuteCall?.[1] as (action: unknown) => void;

    toggleMuteCallback({ payload: 'https://open.rocket.chat' });

    expect(guestWebContents.setAudioMuted).toHaveBeenCalledWith(true);
    expect(mockDispatch).toHaveBeenCalledWith({
      type: WEBVIEW_AUDIO_MUTED_CHANGED,
      payload: { url: 'https://open.rocket.chat', isAudioMuted: true },
    });
  });
});

describe('serverView media permission', () => {
  const mockSelect = select as unknown as jest.Mock;
  const mockHandleMedia = handleMediaPermissionRequest as jest.MockedFunction<
    typeof handleMediaPermissionRequest
  >;
  const rootWindow = {} as BrowserWindow;
  const servers = [{ url: 'https://chat.example.com' }];
  const videoCallHost = { id: 1 } as unknown as WebContents;
  const otherHost = { id: 2 } as unknown as WebContents;

  type PermissionHandler = (
    requestingWebContents: unknown,
    permission: string,
    callback: (allowed: boolean) => void,
    details: Record<string, unknown>
  ) => Promise<void>;
  let permissionHandler: PermissionHandler;

  const requestMedia = (
    requestingWebContents: unknown,
    requestingUrl: string,
    callback: (allowed: boolean) => void
  ): Promise<void> =>
    permissionHandler(requestingWebContents, 'media', callback, {
      requestingUrl,
      isMainFrame: true,
      mediaTypes: ['video', 'audio'],
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockSelect.mockReturnValue(servers);
    const guestWebContents = {
      session: {
        setPermissionRequestHandler: jest.fn((handler: PermissionHandler) => {
          permissionHandler = handler;
        }),
      },
    } as unknown as WebContents;
    setupServerViewPermissionHandler(guestWebContents, rootWindow);
  });

  it('denies media for a page that is not a workspace or a call', async () => {
    const callback = jest.fn();

    await requestMedia(
      { hostWebContents: otherHost },
      'https://meet.jit.si/room',
      callback
    );

    expect(callback).toHaveBeenCalledWith(false);
    expect(mockHandleMedia).not.toHaveBeenCalled();
  });

  it('sends media from the server origin to the OS check', async () => {
    const callback = jest.fn();

    await requestMedia(
      { hostWebContents: null },
      'https://chat.example.com/channel/general',
      callback
    );

    expect(mockHandleMedia).toHaveBeenCalledWith(
      ['video', 'audio'],
      rootWindow,
      'recordMessage',
      callback
    );
  });

  it('sends media from a webview hosted by the video call window to the OS check', async () => {
    const callback = jest.fn();
    setVideoCallGuestMatcher(
      (webContents) => webContents?.hostWebContents === videoCallHost
    );

    try {
      await requestMedia(
        { hostWebContents: videoCallHost },
        'https://meet.jit.si/room',
        callback
      );
    } finally {
      setVideoCallGuestMatcher(() => false);
    }

    expect(mockHandleMedia).toHaveBeenCalledWith(
      ['video', 'audio'],
      rootWindow,
      'recordMessage',
      callback
    );
  });
});

describe('serverView context menu', () => {
  const mockListen = listen as unknown as jest.Mock;
  const mockSelect = select as unknown as jest.Mock;
  const { createPopupMenuForServerView } = jest.requireMock('./popupMenu');

  const setup = async (isContextMenuEnabled: boolean) => {
    jest.clearAllMocks();
    mockSelect.mockImplementation((selector) =>
      selector === selectIsContextMenuEnabled ? isContextMenuEnabled : undefined
    );
    const popup = jest.fn();
    createPopupMenuForServerView.mockReturnValue({ popup });

    await attachGuestWebContentsEvents();
    const webviewReady = mockListen.mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_READY
    )?.[1] as (action: unknown) => void;

    let contextMenuHandler: (
      event: Event,
      params: unknown
    ) => Promise<void> = async () => undefined;
    const guestWebContents = {
      addListener: jest.fn((event: string, handler: any) => {
        if (event === 'context-menu') {
          contextMenuHandler = handler;
        }
      }),
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      session: { setPermissionRequestHandler: jest.fn() },
    } as unknown as WebContents;
    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);
    webviewReady({
      payload: { webContentsId: 1, url: 'https://open.rocket.chat' },
    });

    const event = { preventDefault: jest.fn() } as unknown as Event;
    await contextMenuHandler(event, {});
    return { event, popup };
  };

  it('opens the menu when the setting is on', async () => {
    const { event, popup } = await setup(true);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(popup).toHaveBeenCalled();
  });

  it('opens no menu when the setting is off', async () => {
    const { event, popup } = await setup(false);

    expect(event.preventDefault).toHaveBeenCalled();
    expect(createPopupMenuForServerView).not.toHaveBeenCalled();
    expect(popup).not.toHaveBeenCalled();
  });
});

describe('serverView desktop API sender check', () => {
  const serverUrl = 'https://open.rocket.chat/';
  let isTrusted: (event: unknown) => boolean;
  let guest: WebContents;

  beforeEach(async () => {
    jest.clearAllMocks();
    await attachGuestWebContentsEvents();
    isTrusted = (setTrustedSenderCheck as jest.Mock).mock.calls[0][0];

    guest = {
      id: 1,
      addListener: jest.fn(),
      on: jest.fn(),
      removeAllListeners: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      setAudioMuted: jest.fn(),
      isAudioMuted: jest.fn(() => false),
      isDestroyed: jest.fn(() => false),
      isLoading: jest.fn(() => false),
      session: { on: jest.fn(), off: jest.fn() },
    } as unknown as WebContents;
    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockImplementation((id: number) => (id === 1 ? guest : undefined));

    const webviewAttached = (listen as unknown as jest.Mock).mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_ATTACHED
    )?.[1] as (action: unknown) => void;
    webviewAttached({ payload: { webContentsId: 1, url: serverUrl } });
  });

  it('accepts calls from the workspace origin', () => {
    expect(
      isTrusted({
        sender: guest,
        senderFrame: { url: 'https://open.rocket.chat/home' },
      })
    ).toBe(true);
  });

  it('refuses calls from another origin in the workspace webview', () => {
    expect(
      isTrusted({
        sender: guest,
        senderFrame: {
          url: 'https://sso.example.com/login',
          origin: 'https://sso.example.com',
        },
      })
    ).toBe(false);
  });

  it('refuses calls when the sender frame is gone', () => {
    expect(isTrusted({ sender: guest, senderFrame: null })).toBe(false);
  });

  it('accepts calls from webContents that are not workspace webviews', () => {
    expect(
      isTrusted({
        sender: { id: 2 },
        senderFrame: { url: 'file:///app/index.html' },
      })
    ).toBe(true);
  });
});

describe('serverView stuck-navigation log lines', () => {
  const mockListen = listen as unknown as jest.Mock;
  const mockWatchStuckNavigation = watchStuckNavigation as jest.Mock;
  const credentialedUrl = 'https://alice:s3cr3t@open.rocket.chat/';

  beforeEach(async () => {
    jest.clearAllMocks();
    (
      isProtocolAllowed as jest.MockedFunction<typeof isProtocolAllowed>
    ).mockResolvedValue(true);

    await attachGuestWebContentsEvents();

    const guestWebContents = {
      addListener: jest.fn(),
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      setAudioMuted: jest.fn(),
      isDestroyed: jest.fn(() => true),
      isLoading: jest.fn(() => false),
      session: { on: jest.fn() },
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    const attachedCall = mockListen.mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_ATTACHED
    );
    (attachedCall?.[1] as (action: unknown) => void)({
      payload: { webContentsId: 1, url: credentialedUrl },
    });
  });

  const getWatchCallbacks = () => {
    const call = mockWatchStuckNavigation.mock.calls.find(
      ([, url]) => url === credentialedUrl
    );
    return call?.[2] as {
      onStuck: (reason: string, isUnreachable: boolean) => void;
      onHeld: () => void;
    };
  };

  it.each([
    [
      'onStuck',
      (callbacks: ReturnType<typeof getWatchCallbacks>) =>
        callbacks.onStuck('timeout', false),
    ],
    [
      'onHeld',
      (callbacks: ReturnType<typeof getWatchCallbacks>) => callbacks.onHeld(),
    ],
  ])('does not write the URL password to the log on %s', (_name, fire) => {
    const warn = jest.spyOn(loggers.servers, 'warn').mockImplementation();

    fire(getWatchCallbacks());

    expect(warn).toHaveBeenCalled();
    for (const [message] of warn.mock.calls) {
      expect(String(message)).not.toContain('s3cr3t');
      expect(String(message)).toContain('open.rocket.chat');
    }
    warn.mockRestore();
  });
});

describe('serverView failed-load log lines', () => {
  const mockListen = listen as unknown as jest.Mock;
  const credentialedUrl = 'https://alice:s3cr3t@open.rocket.chat/';
  const failedUrl =
    'https://alice:s3cr3t@open.rocket.chat/home?resumeToken=SECRET123#frag';
  let guestAddListener: jest.Mock;
  let guestWebContents: WebContents;

  beforeEach(async () => {
    jest.clearAllMocks();
    (
      isProtocolAllowed as jest.MockedFunction<typeof isProtocolAllowed>
    ).mockResolvedValue(true);

    await attachGuestWebContentsEvents();

    guestAddListener = jest.fn();
    guestWebContents = {
      addListener: guestAddListener,
      on: jest.fn(),
      setWindowOpenHandler: jest.fn(),
      setAudioMuted: jest.fn(),
      isDestroyed: jest.fn(() => false),
      isLoading: jest.fn(() => false),
      session: { on: jest.fn() },
      loadURL: jest.fn(() =>
        Promise.reject(
          new Error(
            "ERR_ABORTED (-3) loading 'https://open.rocket.chat/home?resumeToken=SECRET123#frag'"
          )
        )
      ),
    } as unknown as WebContents;

    (
      jest.requireMock('electron').webContents.fromId as jest.Mock
    ).mockReturnValue(guestWebContents);

    const attachedCall = mockListen.mock.calls.find(
      ([actionType]) => actionType === WEBVIEW_ATTACHED
    );
    (attachedCall?.[1] as (action: unknown) => void)({
      payload: { webContentsId: 1, url: credentialedUrl },
    });
  });

  const getDidFailLoad = () =>
    guestAddListener.mock.calls.find(
      ([event]) => event === 'did-fail-load'
    )?.[1] as (
      event: unknown,
      errorCode: number,
      errorDescription: string,
      validatedURL: string,
      isMainFrame: boolean,
      frameProcessId: number,
      frameRoutingId: number
    ) => void;

  it('logs a failed main-frame load with the origin and path only', () => {
    const warn = jest.spyOn(loggers.servers, 'warn').mockImplementation();

    getDidFailLoad()({}, -2, 'ERR_FAILED', failedUrl, true, 0, 0);

    expect(warn).toHaveBeenCalledWith(
      'Server view failed to load (ERR_FAILED, -2): https://open.rocket.chat/home'
    );
    warn.mockRestore();
  });

  it('does not throw on an unparsable failed-load URL', () => {
    const warn = jest.spyOn(loggers.servers, 'warn').mockImplementation();

    expect(() =>
      getDidFailLoad()(
        {},
        -2,
        'ERR_FAILED',
        'not a url?resumeToken=SECRET123',
        true,
        0,
        0
      )
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith(
      'Server view failed to load (ERR_FAILED, -2): not a url'
    );
    warn.mockRestore();
  });

  it('logs a rejected reload without the query string and fragment', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation();

    await serverReloadView(credentialedUrl);

    expect(error).toHaveBeenCalled();
    for (const args of error.mock.calls) {
      expect(String(args.join(' '))).not.toContain('SECRET123');
      expect(String(args.join(' '))).toContain('https://open.rocket.chat/home');
    }
    error.mockRestore();
  });
});
