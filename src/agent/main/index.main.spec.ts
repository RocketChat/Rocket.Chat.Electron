import { webContents } from 'electron';

import { handle } from '../../ipc/main';
import { dispatch, select } from '../../store';
import { AGENT_ACTIVITY_CHANGED } from '../common';
import { setupAgent } from './index';

jest.mock('electron', () => ({
  app: { on: jest.fn(), getPath: () => '/user-data' },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (text: string) => Buffer.from(text),
  },
  webContents: { fromId: jest.fn() },
  BrowserWindow: {},
  clipboard: {},
  dialog: {},
  Menu: {},
  nativeImage: {},
  Notification: jest.fn(),
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../../ipc/main', () => ({ handle: jest.fn() }));
jest.mock('../../logging/scopes', () => ({ loggers: {} }));
jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
  select: jest.fn(),
}));
jest.mock('./claudeCode', () => ({}));
jest.mock('./links', () => ({}));
jest.mock('./manager', () => ({}));
jest.mock('./mentions', () => ({}));
jest.mock('./providers', () => ({ keepProviderDetailsIn: jest.fn() }));
const WORKSPACE = 'https://chat.example.com/';
// Saved by the last run: c1 still exists, and gone was deleted.
const mockStore = {
  getSetting: jest.fn(() => ({
    c1: { workspaceUrl: WORKSPACE, state: 'unread' },
    gone: { workspaceUrl: WORKSPACE, state: 'unread' },
  })),
  setSetting: jest.fn(),
  getConversation: (id: string) => (id === 'c1' ? { id } : undefined),
};
jest.mock('./store', () => ({ openAgentStore: () => mockStore }));
jest.mock('./views', () => ({ isAgentEnabled: () => true }));

type OAuthConsent = (
  webContents: unknown,
  workspaceUrl: string
) => Promise<{ ok: boolean; error?: string }>;

describe('unread marks', () => {
  it('come back after a restart, for the conversations that still exist', () => {
    setupAgent();
    const unread = { c1: { workspaceUrl: WORKSPACE, state: 'unread' } };
    expect(dispatch).toHaveBeenCalledWith({
      type: AGENT_ACTIVITY_CHANGED,
      payload: unread,
    });
    expect(mockStore.setSetting).toHaveBeenCalledWith(
      'unreadConversations',
      unread
    );
  });
});

describe('agent/oauth-consent', () => {
  let oauthConsent: OAuthConsent;
  let fetchSpy: jest.SpyInstance;

  beforeAll(() => {
    setupAgent();
    oauthConsent = jest
      .mocked(handle)
      .mock.calls.find(
        ([channel]) => channel === 'agent/oauth-consent'
      )?.[1] as unknown as OAuthConsent;
  });

  beforeEach(() => {
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        servers: [{ url: 'https://example.org/chat', webContentsId: 1 }],
      } as never)
    );
    // The workspace view is logged in.
    jest.mocked(webContents.fromId).mockReturnValue({
      isDestroyed: () => false,
      session: {
        cookies: {
          get: async ({ name }: { name: string }) => [
            { value: name === 'rc_uid' ? 'U' : 'T' },
          ],
        },
      },
    } as never);
    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('', { status: 404 }));
  });

  afterEach(() => fetchSpy.mockRestore());

  it('asks only a workspace the user added, under its path', async () => {
    await expect(
      oauthConsent(null, 'https://evil.example')
    ).resolves.toMatchObject({ ok: false });
    expect(fetchSpy).not.toHaveBeenCalled();

    await oauthConsent(null, 'https://example.org/chat');
    expect(String(fetchSpy.mock.calls[0][0])).toBe(
      'https://example.org/chat/.well-known/oauth-authorization-server'
    );
  });
});

describe('agent/view-label', () => {
  type ViewLabel = (
    event: unknown,
    workspaceUrl: string,
    link: string
  ) => Promise<string | null>;

  it('shows the plain link, with no error, when the workspace has no saved token', async () => {
    setupAgent();
    const viewLabel = jest
      .mocked(handle)
      .mock.calls.find(
        ([channel]) => channel === 'agent/view-label'
      )?.[1] as unknown as ViewLabel;
    jest
      .mocked(select)
      .mockImplementation((selector) =>
        selector({ servers: [{ url: 'https://example.org' }] } as never)
      );

    await expect(
      viewLabel(null, 'https://example.org', 'https://example.org/direct/AB')
    ).resolves.toBeNull();
  });
});
