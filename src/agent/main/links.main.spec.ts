import { shell } from 'electron';

import { select } from '../../store';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { findWorkspaceOf } from '../common';
import { openAgentLink } from './links';

jest.mock('electron', () => ({ shell: { openExternal: jest.fn() } }));
jest.mock('../../store', () => ({ dispatch: jest.fn(), select: jest.fn() }));
jest.mock('../../ui/main/rootWindow', () => ({
  getRootWindow: jest.fn(async () => ({
    isMinimized: () => false,
    show: jest.fn(),
    focus: jest.fn(),
  })),
}));
jest.mock('../../ui/main/serverView', () => ({
  getWebContentsByServerUrl: jest.fn(),
}));

const WORKSPACES = ['https://chat.example.com/', 'https://example.org/chat'];

describe('findWorkspaceOf', () => {
  it.each([
    ['https://chat.example.com/channel/general?msg=abc', WORKSPACES[0]],
    ['https://example.org/chat/direct/bob', WORKSPACES[1]],
    ['https://example.org/chat', WORKSPACES[1]],
    ['https://example.org/chatroom', undefined],
    ['http://chat.example.com/channel/general', undefined],
    ['https://example.com/channel/general', undefined],
  ])('%s -> %s', (href, workspace) => {
    expect(findWorkspaceOf(new URL(href), WORKSPACES)).toBe(workspace);
  });
});

describe('openAgentLink', () => {
  const webContents = {
    isDestroyed: () => false,
    getURL: () => 'https://chat.example.com/home',
    executeJavaScript: jest.fn(),
    loadURL: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(select)
      .mockImplementation((selector) =>
        selector({ servers: WORKSPACES.map((url) => ({ url })) } as never)
      );
    jest
      .mocked(getWebContentsByServerUrl)
      .mockReturnValue(webContents as never);
  });

  it('routes a workspace link inside the workspace view', async () => {
    await openAgentLink('https://chat.example.com/channel/general?msg=abc');
    expect(shell.openExternal).not.toHaveBeenCalled();
    // The web client router reads ?msg= only from the popstate state.
    expect(webContents.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining(
        `new PopStateEvent('popstate', { state: {"path":"/channel/general?msg=abc"} })`
      )
    );
  });

  it('opens other links in the browser and ignores other protocols', async () => {
    await openAgentLink('https://example.com/page');
    await openAgentLink('javascript:alert(1)');
    expect(shell.openExternal).toHaveBeenCalledTimes(1);
    expect(shell.openExternal).toHaveBeenCalledWith('https://example.com/page');
    expect(webContents.executeJavaScript).not.toHaveBeenCalled();
  });
});
