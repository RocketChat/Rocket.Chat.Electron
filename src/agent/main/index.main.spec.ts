import { handle } from '../../ipc/main';
import { select } from '../../store';
import { setupAgent } from './index';

jest.mock('electron', () => ({
  app: { on: jest.fn() },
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
jest.mock('./store', () => ({}));
jest.mock('./views', () => ({ isAgentEnabled: () => true }));

type SaveCredentials = (
  webContents: unknown,
  workspaceUrl: string,
  userId: string,
  token: string
) => Promise<{ ok: boolean; error?: string }>;

describe('agent/save-credentials', () => {
  let saveCredentials: SaveCredentials;
  let fetchSpy: jest.SpyInstance;

  beforeAll(() => {
    setupAgent();
    saveCredentials = jest
      .mocked(handle)
      .mock.calls.find(
        ([channel]) => channel === 'agent/save-credentials'
      )?.[1] as unknown as SaveCredentials;
  });

  beforeEach(() => {
    jest
      .mocked(select)
      .mockImplementation((selector) =>
        selector({ servers: [{ url: 'https://example.org/chat' }] } as never)
      );
    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ username: 'bob' })));
  });

  afterEach(() => fetchSpy.mockRestore());

  it('sends the token only to a workspace the user added, under its path', async () => {
    await expect(
      saveCredentials(null, 'https://evil.example', 'U', 'T')
    ).resolves.toMatchObject({ ok: false });
    expect(fetchSpy).not.toHaveBeenCalled();

    await saveCredentials(null, 'https://example.org/chat', 'U', 'T');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toBe(
      'https://example.org/chat/api/v1/me'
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
