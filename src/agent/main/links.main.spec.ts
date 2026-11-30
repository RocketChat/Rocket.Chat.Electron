import { shell } from 'electron';

import { select } from '../../store';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { findWorkspaceOf } from '../common';
import { canOpenDirectMessageInView, openAgentLink } from './links';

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

describe('canOpenDirectMessageInView', () => {
  // The create-d answer is kept per workspace, so each test uses its own workspace.
  const answers = (
    workspaceUrl: string,
    routes: Record<string, unknown>,
    viewUserId = 'Vb'
  ) => {
    const requests: { url: string; headers: unknown }[] = [];
    const page = {
      localStorage: {
        getItem: (key: string) =>
          ({ 'Meteor.userId': viewUserId, 'Meteor.loginToken': 'T' })[key] ??
          null,
      },
      fetch: async (url: string, init: { headers: unknown }) => {
        requests.push({ url, headers: init.headers });
        const route = url.replace(`${workspaceUrl}/api/v1/`, '');
        const body = Object.entries(routes).find(([prefix]) =>
          route.startsWith(prefix)
        )?.[1];
        return { ok: body !== undefined, json: async () => body };
      },
    };
    // The page script runs with the fake page's localStorage and fetch.
    const executeJavaScript = (code: string) =>
      new Function('localStorage', 'fetch', `return ${code}`)(
        page.localStorage,
        page.fetch
      );
    jest.mocked(getWebContentsByServerUrl).mockReturnValue({
      isDestroyed: () => false,
      executeJavaScript,
    } as never);
    return requests;
  };
  const permissions = {
    update: [{ _id: 'create-d', roles: ['admin', 'staff'] }],
  };

  it('allows a direct message the view user has, asking with the view login', async () => {
    const requests = answers('https://a.example.com', {
      'subscriptions.getOne?roomId=VaVb': { subscription: { rid: 'VaVb' } },
      'me': { roles: ['user'] },
      'permissions.listAll': { update: [] },
    });
    await expect(
      canOpenDirectMessageInView('https://a.example.com', 'Va')
    ).resolves.toBe(true);
    expect(requests[0].headers).toEqual({
      'x-user-id': 'Vb',
      'x-auth-token': 'T',
    });
  });

  it('allows a new direct message only for a view user with create-d', async () => {
    answers('https://b.example.com', {
      'me': { roles: ['user', 'staff'] },
      'permissions.listAll': permissions,
    });
    await expect(
      canOpenDirectMessageInView('https://b.example.com', 'Va')
    ).resolves.toBe(true);
    answers('https://c.example.com', {
      'me': { roles: ['user'] },
      'permissions.listAll': permissions,
    });
    await expect(
      canOpenDirectMessageInView('https://c.example.com', 'Va')
    ).resolves.toBe(false);
  });

  it('reads the permissions once per view user', async () => {
    const routes = {
      'me': { roles: ['staff'] },
      'permissions.listAll': permissions,
    };
    const routesOf = (requests: { url: string }[]) =>
      requests.map(({ url }) => url.split('/api/v1/')[1].split('?')[0]);
    answers('https://d.example.com', routes);
    await canOpenDirectMessageInView('https://d.example.com', 'Va');
    const again = answers('https://d.example.com', routes);
    await expect(
      canOpenDirectMessageInView('https://d.example.com', 'Vc')
    ).resolves.toBe(true);
    expect(routesOf(again)).toEqual(['subscriptions.getOne']);
    const otherUser = answers(
      'https://d.example.com',
      { 'me': { roles: ['user'] }, 'permissions.listAll': permissions },
      'Vz'
    );
    await expect(
      canOpenDirectMessageInView('https://d.example.com', 'Va')
    ).resolves.toBe(false);
    expect(routesOf(otherUser)).toEqual([
      'subscriptions.getOne',
      'me',
      'permissions.listAll',
    ]);
  });

  it('gives no answer when the view is stuck', async () => {
    jest.useFakeTimers();
    try {
      jest.mocked(getWebContentsByServerUrl).mockReturnValue({
        isDestroyed: () => false,
        executeJavaScript: () => new Promise(() => undefined),
      } as never);
      const answer = canOpenDirectMessageInView('https://e.example.com', 'Va');
      await jest.advanceTimersByTimeAsync(3000);
      await expect(answer).resolves.toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('allows nothing without a workspace view', async () => {
    jest.mocked(getWebContentsByServerUrl).mockReturnValue(undefined);
    await expect(
      canOpenDirectMessageInView('https://chat.example.com', 'Va')
    ).resolves.toBe(false);
  });
});
