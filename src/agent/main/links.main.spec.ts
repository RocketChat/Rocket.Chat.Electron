import { shell } from 'electron';

import { select } from '../../store';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { findWorkspaceOf } from '../common';
import { canOpenDirectMessageInView, draftView, openAgentLink } from './links';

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

  it('does not open a workspace path that is not a place in the workspace', async () => {
    // An API route or a page that acts on load, such as an invite, runs with the login.
    await openAgentLink(
      'https://chat.example.com/api/v1/dm.messages?username=bob'
    );
    await openAgentLink('https://example.org/chat/api/v1/me');
    await openAgentLink('https://chat.example.com/invite/abc');
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(webContents.executeJavaScript).not.toHaveBeenCalled();
    expect(webContents.loadURL).not.toHaveBeenCalled();

    await openAgentLink('https://example.org/chat/account/tokens');
    await openAgentLink('https://example.org/chat/direct/RID/thread/T1');
    expect(shell.openExternal).not.toHaveBeenCalled();
    expect(webContents.loadURL).toHaveBeenCalledTimes(2);
  });

  it('loads the link in a view that has no page yet', async () => {
    jest.mocked(getWebContentsByServerUrl).mockReturnValue({
      ...webContents,
      getURL: () => '',
    } as never);

    await openAgentLink('https://chat.example.com/channel/general');

    expect(webContents.loadURL).toHaveBeenCalledWith(
      'https://chat.example.com/channel/general'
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
    viewUserId = 'Vb',
    origin = workspaceUrl
  ) => {
    const requests: { url: string; headers: unknown; redirect?: string }[] = [];
    const page = {
      location: { origin },
      localStorage: {
        getItem: (key: string) =>
          ({ 'Meteor.userId': viewUserId, 'Meteor.loginToken': 'T' })[key] ??
          null,
      },
      fetch: async (
        url: string,
        init: { headers: unknown; redirect?: string }
      ) => {
        requests.push({ url, ...init });
        const route = url.replace(`${workspaceUrl}/api/v1/`, '');
        const body = Object.entries(routes).find(([prefix]) =>
          route.startsWith(prefix)
        )?.[1];
        return { ok: body !== undefined, json: async () => body };
      },
    };
    // The page script runs with the fake page's globals.
    const executeJavaScript = async (code: string) =>
      new Function('localStorage', 'fetch', 'location', `return ${code}`)(
        page.localStorage,
        page.fetch,
        page.location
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
      // New workspaces give a direct message a random room ID.
      'subscriptions.get': {
        update: [
          { t: 'c', name: 'alice', rid: 'R1' },
          { t: 'd', name: 'alice', rid: 'xK3random' },
        ],
      },
      'me': { roles: ['user'] },
      'permissions.listAll': { update: [] },
    });
    await expect(
      canOpenDirectMessageInView('https://a.example.com', 'alice')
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
    expect(routesOf(again)).toEqual(['subscriptions.get']);
    const otherUser = answers(
      'https://d.example.com',
      { 'me': { roles: ['user'] }, 'permissions.listAll': permissions },
      'Vz'
    );
    await expect(
      canOpenDirectMessageInView('https://d.example.com', 'Va')
    ).resolves.toBe(false);
    expect(routesOf(otherUser)).toEqual([
      'subscriptions.get',
      'me',
      'permissions.listAll',
    ]);
  });

  it('sends the login nowhere while the view shows another site, or after a redirect', async () => {
    const routes = { 'me': { roles: ['staff'] }, 'permissions.listAll': {} };
    const elsewhere = answers(
      'https://f.example.com',
      routes,
      'Vb',
      'https://login.example.net'
    );
    await expect(
      canOpenDirectMessageInView('https://f.example.com', 'Va')
    ).resolves.toBeUndefined();
    expect(elsewhere).toEqual([]);

    const requests = answers('https://f.example.com', routes);
    await canOpenDirectMessageInView('https://f.example.com', 'Va');
    expect(requests.map(({ redirect }) => redirect)).toEqual([
      'error',
      'error',
      'error',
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

describe('draftView', () => {
  const viewAt = (url: string) => ({
    isDestroyed: () => false,
    getURL: () => url,
    // No composer text waits for its save.
    executeJavaScript: jest.fn(async () => false),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(select)
      .mockImplementation((selector) =>
        selector({ servers: WORKSPACES.map((url) => ({ url })) } as never)
      );
  });

  const showAt = (url: string) => {
    const view = viewAt(url);
    jest.mocked(getWebContentsByServerUrl).mockReturnValue(view as never);
    return view;
  };

  it('finds the room of a thread, and leaves it for the home page', async () => {
    const view = showAt('https://chat.example.com/channel/general');
    const links = ['https://chat.example.com/channel/general/thread/T1'];

    expect(draftView.shows(links)).toBe(true);
    await expect(
      draftView.leaveRoom(links, 'messagebox_GENERAL-T1')
    ).resolves.toBe(true);
    expect(view.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining('{"path":"/home"}')
    );
  });

  it('leaves another room alone, also one whose name starts the same', async () => {
    const view = showAt('https://chat.example.com/channel/general-2');
    const links = ['https://chat.example.com/channel/general'];

    expect(draftView.shows(links)).toBe(false);
    await expect(
      draftView.leaveRoom(links, 'messagebox_GENERAL')
    ).resolves.toBe(false);
    expect(view.executeJavaScript).not.toHaveBeenCalled();
  });

  it('finds a direct message opened by user name, in a workspace under a path', async () => {
    const view = showAt('https://example.org/chat/direct/bob');
    const links = [
      'https://example.org/chat/direct/RID',
      'https://example.org/chat/direct/bob',
    ];

    await expect(draftView.leaveRoom(links, 'messagebox_RID')).resolves.toBe(
      true
    );
    expect(view.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining('{"path":"/chat/home"}')
    );
  });
});
