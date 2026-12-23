import { EventEmitter } from 'events';

import type { WebContents } from 'electron';
import { BrowserWindow } from 'electron';

import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';
import { takePendingConferenceUrl } from './conferenceWindow';
import {
  closeConversationWindows,
  getConversationUrl,
  isConversationWindow,
  openConversationWindow,
  setWorkspaceAudioMuted,
  trackWorkspaceAudio,
} from './conversationWindow';

jest.mock('electron', () => ({
  app: { getAppPath: () => '/desktop' },
  BrowserWindow: jest.fn(),
}));
jest.mock('../../../logging/scopes', () => ({
  loggers: { servers: { warn: jest.fn() } },
}));
jest.mock('../../../navigation/main', () => ({ isProtocolAllowed: jest.fn() }));
jest.mock('../../../utils/browserLauncher', () => ({
  openExternal: jest.fn(),
}));

const serverUrl = 'https://chat.example.test/workspace/';
const roomUrl = `${serverUrl}group/ops`;

const createSource = () =>
  Object.assign(new EventEmitter(), {
    session: {},
    send: jest.fn(),
    isAudioMuted: jest.fn().mockReturnValue(false),
    setAudioMuted: jest.fn(),
    isDestroyed: jest.fn().mockReturnValue(false),
    getURL: jest.fn().mockReturnValue(roomUrl),
  });

const createWindow = () => {
  const contents = Object.assign(new EventEmitter(), {
    getURL: jest.fn().mockReturnValue(''),
    setAudioMuted: jest.fn(),
    ipc: new EventEmitter(),
    mainFrame: {},
    setWindowOpenHandler: jest.fn(),
  });
  const window = Object.assign(new EventEmitter(), {
    webContents: contents,
    loadURL: jest.fn().mockResolvedValue(undefined),
    show: jest.fn(),
    focus: jest.fn(),
    restore: jest.fn(),
    isMinimized: jest.fn().mockReturnValue(false),
    isDestroyed: jest.fn().mockReturnValue(false),
    destroy: jest.fn((): void => {
      window.emit('closed');
    }),
  });
  jest.mocked(BrowserWindow).mockReturnValueOnce(window as never);
  return window;
};

describe('getConversationUrl', () => {
  it.each(['channel/general', 'group/ops', 'direct/alex'])(
    'accepts %s under the configured workspace',
    (room) => {
      expect(
        getConversationUrl(
          'https://name:password@chat.example.test/workspace',
          `${serverUrl}${room}?msg=message-id&layout=embedded`
        )?.href
      ).toBe(`${serverUrl}${room}?msg=message-id`);
    }
  );

  it.each([
    'https://chat.example.test.evil.test/workspace/group/ops',
    'https://chat.example.test/workspace-other/group/ops',
    'https://chat.example.test/workspace/group/../admin',
    'https://chat.example.test/workspace/group/ops/extra',
    'https://chat.example.test/workspace/home',
    'https://chat.example.test/workspace/conference/call',
    'https://name@chat.example.test/workspace/group/ops',
    'javascript:void(0)',
  ])('rejects %s', (url) => {
    expect(getConversationUrl(serverUrl, url)).toBeUndefined();
  });
});

describe('openConversationWindow', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('uses the source session, reuses the room window, and keeps another room independent', () => {
    const workspace = createSource();
    workspace.isAudioMuted.mockReturnValue(true);
    const source = workspace as unknown as WebContents;
    const first = createWindow();
    const second = createWindow();

    openConversationWindow(serverUrl, source, roomUrl);
    openConversationWindow(serverUrl, source, roomUrl);
    expect(first.loadURL).toHaveBeenCalledTimes(1);
    first.webContents.getURL.mockReturnValue(roomUrl);
    first.isMinimized.mockReturnValue(true);
    openConversationWindow(serverUrl, source, `${roomUrl}/?msg=other`);
    openConversationWindow(serverUrl, source, `${serverUrl}direct/alex`);

    expect(BrowserWindow).toHaveBeenCalledTimes(2);
    expect(BrowserWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        webPreferences: {
          session: source.session,
          preload: expect.stringContaining('conversationPreload.js'),
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
        },
      })
    );
    expect(first.webContents.setAudioMuted).toHaveBeenCalledWith(true);
    expect(first.loadURL).toHaveBeenCalledWith(roomUrl);
    expect(first.restore).toHaveBeenCalledTimes(1);
    expect(first.focus).toHaveBeenCalledTimes(1);
    expect(second.loadURL).toHaveBeenCalledWith(`${serverUrl}direct/alex`);
    expect(isConversationWindow(first.webContents as never)).toBe(true);
    expect(isConversationWindow(source)).toBe(false);
  });

  it('propagates mute and unmute only to windows of the selected workspace', () => {
    const workspace = createSource();
    const source = workspace as unknown as WebContents;
    const first = createWindow();
    const second = createWindow();
    const other = createWindow();

    openConversationWindow(serverUrl, source, roomUrl);
    openConversationWindow(serverUrl, source, `${serverUrl}direct/alex`);
    openConversationWindow(
      serverUrl,
      createSource() as unknown as WebContents,
      roomUrl
    );

    setWorkspaceAudioMuted(source, true);
    setWorkspaceAudioMuted(source, false);

    expect(workspace.setAudioMuted.mock.calls).toEqual([[true], [false]]);
    expect(first.webContents.setAudioMuted.mock.calls).toEqual([
      [false],
      [true],
      [false],
    ]);
    expect(second.webContents.setAudioMuted.mock.calls).toEqual([
      [false],
      [true],
      [false],
    ]);
    expect(other.webContents.setAudioMuted.mock.calls).toEqual([[false]]);
  });

  it('keeps the workspace audible while a detached room plays and clears it on close', () => {
    jest.useFakeTimers();
    const workspace = createSource();
    const source = workspace as unknown as WebContents;
    const room = createWindow();
    const publish = jest.fn();
    const cleanup = trackWorkspaceAudio(source, publish);
    try {
      openConversationWindow(serverUrl, source, roomUrl);
      workspace.emit('audio-state-changed', { audible: true });
      room.webContents.emit('audio-state-changed', { audible: true });
      workspace.emit('audio-state-changed', { audible: false });
      jest.advanceTimersByTime(2000);
      expect(publish).not.toHaveBeenCalledWith(false);

      room.emit('closed');
      expect(publish).toHaveBeenLastCalledWith(false);
    } finally {
      cleanup();
      jest.useRealTimers();
    }
  });

  it('reopens a closed conversation and destroys remaining windows with the source', () => {
    const source = createSource();
    const original = createWindow();
    const reopened = createWindow();
    const contents = source as unknown as WebContents;

    openConversationWindow(serverUrl, contents, roomUrl);
    original.emit('closed');
    openConversationWindow(serverUrl, contents, roomUrl);
    source.emit('destroyed');

    expect(original.destroy).not.toHaveBeenCalled();
    expect(reopened.destroy).toHaveBeenCalledTimes(1);
    closeConversationWindows(contents);
    expect(reopened.destroy).toHaveBeenCalledTimes(1);
  });

  it('blocks navigation outside the workspace and hands links to their normal handlers', async () => {
    const source = createSource() as unknown as WebContents;
    const window = createWindow();
    openConversationWindow(serverUrl, source, roomUrl);
    const handler = window.webContents.setWindowOpenHandler.mock.calls[0][0];
    const external = 'https://docs.example.test/help';
    const outside = {
      url: external,
      isMainFrame: true,
      preventDefault: jest.fn(),
    };
    const within = { url: roomUrl, preventDefault: jest.fn() };
    jest.mocked(isProtocolAllowed).mockResolvedValue(true);

    window.webContents.emit('will-redirect', outside);
    expect(outside.preventDefault).toHaveBeenCalledTimes(1);
    expect(openExternal).not.toHaveBeenCalled();
    window.webContents.emit('will-navigate', within);
    expect(within.preventDefault).not.toHaveBeenCalled();

    expect(handler({ url: external })).toEqual({ action: 'deny' });
    await Promise.resolve();
    expect(openExternal).toHaveBeenCalledWith(external);

    const conference = `${serverUrl}conference/call-id`;
    expect(handler({ url: conference })).toEqual({ action: 'deny' });
    expect(source.send).toHaveBeenCalledWith(
      'server-view/conference-requested'
    );
    expect(openExternal).toHaveBeenCalledTimes(1);
  });

  it('keeps concurrent calls separate and private to the original workspace', () => {
    const source = createSource() as unknown as WebContents;
    const successor = createSource() as unknown as WebContents;
    const first = createWindow();
    const second = createWindow();
    openConversationWindow(serverUrl, source, roomUrl);
    openConversationWindow(serverUrl, source, `${serverUrl}direct/alex`);
    const a = `${serverUrl}conference/one`;
    const b = `${serverUrl}conference/two`;
    const { webContents } = first;
    webContents.ipc.emit('conversation/open-call', { senderFrame: {} }, b);
    webContents.ipc.emit(
      'conversation/open-call',
      { senderFrame: webContents.mainFrame },
      a
    );
    expect(source.send).toHaveBeenCalledTimes(1);
    second.webContents.setWindowOpenHandler.mock.calls[0][0]({ url: b });
    expect(source.send).toHaveBeenCalledTimes(2);
    expect(takePendingConferenceUrl(serverUrl, successor)).toBeNull();
    expect(takePendingConferenceUrl(serverUrl, source)).toEqual({
      url: a,
      requireWorkspaceSession: true,
    });
    expect(takePendingConferenceUrl(serverUrl, source)).toEqual({
      url: b,
      requireWorkspaceSession: true,
    });
    expect(takePendingConferenceUrl(serverUrl, source)).toBeNull();
  });

  it('does not open a room after the source leaves its workspace', () => {
    const source = createSource();
    source.getURL.mockReturnValue('https://other.example.test/');
    openConversationWindow(
      serverUrl,
      source as unknown as WebContents,
      roomUrl
    );
    expect(BrowserWindow).not.toHaveBeenCalled();
  });
});
