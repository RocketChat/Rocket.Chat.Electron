import type * as Electron from 'electron';

jest.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: jest.fn() },
  ipcRenderer: { send: jest.fn() },
}));

const loadBridge = () => {
  jest.resetModules();
  const electron = jest.requireMock<typeof Electron>('electron');
  require('../../../conversationPreload');
  const exposeInMainWorld = jest.mocked(
    electron.contextBridge.exposeInMainWorld
  );
  expect(exposeInMainWorld).toHaveBeenCalledTimes(1);
  const [[name, bridge]] = exposeInMainWorld.mock.calls;
  expect(name).toBe('RocketChatDesktop');
  return { bridge, send: electron.ipcRenderer.send };
};

describe('conversation preload bridge', () => {
  it('accepts the workspace client initialization calls without sending IPC', () => {
    const { bridge: desktop, send } = loadBridge();
    const resolveUrl = jest.fn();
    const setUserOnline = jest.fn();

    desktop?.setUrlResolver(resolveUrl);
    desktop?.setFavicon('/favicon.ico');
    desktop?.setTitle('Conversation');
    desktop?.setUserPresenceDetection({
      isAutoAwayEnabled: true,
      idleThreshold: 300,
      setUserOnline,
    });

    expect(resolveUrl).not.toHaveBeenCalled();
    expect(setUserOnline).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('still forwards a call URL and ignores non-string inputs', () => {
    const { bridge, send } = loadBridge();
    const url = 'https://workspace.example.test/conference';

    bridge.openInternalVideoChatWindow(url);
    bridge.openInternalVideoChatWindow({ url });

    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('conversation/open-call', url);
  });
});
