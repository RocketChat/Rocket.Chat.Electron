import {
  app,
  dialog,
  Menu,
  Notification,
  safeStorage,
  webContents,
} from 'electron';
import i18next from 'i18next';

import { handle } from '../../ipc/main';
import { loggers } from '../../logging/scopes';
import { dispatch, select, watch } from '../../store';
import type { AgentSettings } from '../common';
import {
  AGENT_ACTIVITY_CHANGED,
  AGENT_CREDENTIALS_SAVED,
  AGENT_SETTINGS_CHANGED,
  AGENT_WATCH_UNREADABLE_CHANGED,
  DEFAULT_AGENT_SETTINGS,
  MAX_TYPED_ANSWER_LENGTH,
  TYPED_ANSWER,
} from '../common';
import { readOwnMessages } from './aboutUserMessages';
import { loadWrittenRooms } from './aboutUserRooms';
import { setupAgent } from './index';
import { searchMentions } from './mentions';
import {
  exchangeAuthorizationCode,
  grantConsent,
  OAuthError,
  refreshOAuthTokens,
} from './oauth';
import { handOffToAgent, sendToViews } from './views';

jest.mock('electron', () => ({
  app: { on: jest.fn(), once: jest.fn(), getPath: () => '/user-data' },
  safeStorage: {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (text: string) => Buffer.from(text),
    decryptString: (bytes: Buffer) => bytes.toString(),
  },
  webContents: { fromId: jest.fn() },
  BrowserWindow: { fromWebContents: () => null },
  clipboard: {},
  dialog: { showMessageBox: jest.fn() },
  Menu: { buildFromTemplate: jest.fn() },
  nativeImage: {},
  Notification: jest.fn(),
  net: { isOnline: () => true },
  powerSaveBlocker: { start: jest.fn(() => 1), stop: jest.fn() },
}));
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../../ipc/main', () => ({ handle: jest.fn() }));
jest.mock('../../logging/scopes', () => ({
  loggers: { ui: { debug: jest.fn(), info: jest.fn(), warn: jest.fn() } },
}));
jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
  select: jest.fn(),
  watch: jest.fn(),
}));
jest.mock('./claudeCode', () => ({}));
jest.mock('./links', () => ({}));
const mockManager = {
  prompt: jest.fn(
    async (
      _id?: string,
      _input?: unknown,
      options?: { onShown?: () => void }
    ) => {
      options?.onShown?.();
      return 'end_turn';
    }
  ),
  loadConfig: jest.fn(),
  getCommands: jest.fn(() => [{ name: 'compact', description: '' }]),
  cancel: jest.fn(),
  respondToPermission: jest.fn(),
  closeAll: jest.fn(),
  putAboutUserRooms: jest.fn(),
  putSources: jest.fn(),
  isAnswering: jest.fn((_id: string) => false),
  clearContext: jest.fn(async (_id: string) => undefined),
  sendDueMessages: jest.fn(async (): Promise<unknown[]> => []),
  scheduleProposal: jest.fn(),
  canMakeTitle: jest.fn(() => true),
  regenerateTitle: jest.fn(async () => undefined),
  rename: jest.fn(),
  stopTitle: jest.fn(),
  close: jest.fn(async () => undefined),
  tellWatchStopped: jest.fn(),
  closeIdle: jest.fn(async () => undefined),
};
// The emit callback that the agent gives the manager.
let mockEmit: (event: unknown) => void = () => undefined;
// The answers that the last run of the app cut.
let mockCuts: unknown[] = [];
// How the manager asks for the command of an agent.
let mockGetCommand: (...args: unknown[]) => Promise<unknown>;
let mockGetRoomName: (url: string, roomId: string) => Promise<string | null>;
jest.mock('./manager', () => ({
  createAgentManager: (options: {
    emit: typeof mockEmit;
    getRoomName: typeof mockGetRoomName;
    getCommand: typeof mockGetCommand;
  }) => {
    mockGetCommand = options.getCommand;
    mockEmit = options.emit;
    mockGetRoomName = options.getRoomName;
    return mockManager;
  },
  showInterruptedTurns: () => mockCuts,
}));
jest.mock('./mentions', () => ({
  mentionAvatarUrl: () => 'https://example.org/chat/avatar/bob',
  fetchDiscussionLabel: jest.fn(async () => 'Release plan'),
  searchMentions: jest.fn(async () => []),
  viewUserWhenLoaded: (read: () => unknown) => read(),
  fetchAccountUser: jest.fn(async () => ({ username: 'jo+test' })),
  agentAccountMismatch: async () => ({ agentUsername: 'jo+test' }),
}));
jest.mock('./oauth', () => ({
  ...jest.requireActual('./oauth'),
  refreshOAuthTokens: jest.fn(),
  grantConsent: jest.fn(),
  exchangeAuthorizationCode: jest.fn(),
}));
const mockStatuses = jest.fn(async () => [
  { provider: 'claude', state: 'ready' },
  { provider: 'codex', state: 'ready' },
]);
const mockProviderCommand = jest.fn(async (..._args: unknown[]) => ({}));
jest.mock('./providers', () => ({
  providerCommand: (...args: unknown[]) => mockProviderCommand(...args),
  keepProviderDetailsIn: jest.fn(),
  providerStatuses: () => mockStatuses(),
}));
jest.mock('./aboutUserRooms', () => ({ loadWrittenRooms: jest.fn() }));
jest.mock('./aboutUserMessages', () => ({ readOwnMessages: jest.fn() }));
const WORKSPACE = 'https://chat.example.com/';
// Saved by the last run: c1 and cut still exist, and gone was deleted.
const mockStore = {
  getSetting: jest.fn((key: string) =>
    key === 'unreadConversations'
      ? {
          c1: { workspaceUrl: WORKSPACE, state: 'unread' },
          gone: { workspaceUrl: WORKSPACE, state: 'unread' },
          cut: { workspaceUrl: WORKSPACE, state: 'cut' },
        }
      : null
  ),
  setSetting: jest.fn(),
  setQueuedPrompts: jest.fn(),
  getDraft: jest.fn((key: string): unknown => ({ text: key })),
  setDraft: jest.fn(),
  getConversation: jest.fn((id: string) =>
    id === 'c1' || id === 'cut'
      ? {
          id,
          workspaceUrl: 'https://example.org/chat',
          userId: 'U',
          agent: 'claude',
        }
      : undefined
  ),
  createConversation: jest.fn((_: unknown) => ({ id: 'new' })),
  lastScheduledRuns: jest.fn(() => ({
    t1: { conversationId: 'c1', at: 5, failed: false },
    t2: { conversationId: 'c2', at: 6, failed: true },
    t3: { conversationId: 'c3', at: 7, failed: false },
  })),
  getEntry: jest.fn((): unknown => undefined),
  listEntries: jest.fn((): unknown[] => [{}]),
  listUserConversations: jest.fn((): unknown[] => []),
  claimConversations: jest.fn(),
  listTimedProposals: jest.fn((): unknown[] => []),
  deleteConversation: jest.fn(),
  setArchived: jest.fn(),
  setKeptOut: jest.fn(),
  hasKeptOut: jest.fn(() => false),
  close: jest.fn(),
};
const mockOpenStore = jest.fn(() => mockStore);
jest.mock('./store', () => ({ openAgentStore: () => mockOpenStore() }));
const mockIsEnabled = jest.fn(() => true);
jest.mock('./views', () => ({
  isAgentEnabled: () => mockIsEnabled(),
  handOffToAgent: jest.fn(),
  sendToViews: jest.fn(),
  views: new Set(['this view', 'other view']),
}));

type OAuthConsent = (
  webContents: unknown,
  workspaceUrl: string
) => Promise<{ ok: boolean; error?: string }>;

// First, because a store that opened stays open.
describe('a store that does not open', () => {
  it('lets the app start, and fails only the calls that need it', async () => {
    const locked = () => {
      throw new Error('database is locked');
    };
    mockOpenStore.mockImplementationOnce(locked);
    expect(() => setupAgent()).not.toThrow();

    mockOpenStore.mockImplementationOnce(locked);
    await expect(
      handlerOf<(event: unknown, id: string) => Promise<unknown>>(
        'agent/get-entries'
      )(null, 'c1')
    ).rejects.toThrow('database is locked');
  });
});

describe('unread marks', () => {
  it('come back after a restart, for the conversations that still exist, and a cut mark only with its switch on', () => {
    // "Continue cut answers" is off, so the saved cut mark stays away.
    jest
      .mocked(select)
      .mockImplementation((selector) =>
        selector({ agentSettings: { resumeTurns: false } } as never)
      );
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

  it('reads the user for the consent with the login headers of the view', async () => {
    const issuer = 'https://example.org/chat';
    fetchSpy.mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/.well-known/oauth-authorization-server')) {
        return Response.json({
          issuer,
          authorization_endpoint: `${issuer}/oauth/authorize`,
          token_endpoint: `${issuer}/oauth/token`,
          registration_endpoint: `${issuer}/oauth/register`,
        });
      }
      if (url.endsWith('/oauth/register')) {
        return Response.json(
          { client_id: 'c', client_secret: 's' },
          { status: 201 }
        );
      }
      if (url.endsWith('/api/v1/me')) {
        return Response.json({ _id: 'U', username: 'bob' });
      }
      return new Response('', { status: 404 });
    });

    await expect(
      oauthConsent(null, 'https://example.org/chat')
    ).resolves.toMatchObject({ ok: true });
    const [, init] = fetchSpy.mock.calls.find(([input]) =>
      String(input).endsWith('/api/v1/me')
    ) as [unknown, RequestInit];
    expect(init.headers).toEqual({ 'x-user-id': 'U', 'x-auth-token': 'T' });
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

const WORKSPACE_URL = 'https://example.org/chat';

const handlerOf = <T extends (...args: never[]) => unknown>(channel: string) =>
  jest.mocked(handle).mock.calls.find(([name]) => name === channel)?.[1] as
    | T
    | undefined as T;

const encrypted = (text: string) => Buffer.from(text).toString('base64');

const savedCredentials = (expiresAt: number) => ({
  userId: 'U',
  token: encrypted('old-access'),
  oauth: {
    refreshToken: encrypted('r1'),
    expiresAt,
    clientId: 'c',
    clientSecret: encrypted('s'),
  },
});

let agentCredentials: ReturnType<typeof savedCredentials> | undefined;
let viewUserId = 'U';

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const credentialsSaves = () =>
  jest
    .mocked(dispatch)
    .mock.calls.filter(
      ([action]) =>
        (action as { type: string }).type === AGENT_CREDENTIALS_SAVED
    )
    .map(([action]) => action);

describe('agent credentials', () => {
  type SearchMentions = (
    event: unknown,
    workspaceUrl: string,
    kind: string,
    term: string
  ) => Promise<unknown>;
  let search: SearchMentions;
  const onCookieChange = jest.fn();

  beforeAll(() => {
    setupAgent();
    search = handlerOf<SearchMentions>('agent/search-mentions');
  });

  beforeEach(() => {
    agentCredentials = savedCredentials(Date.now() + 3_600_000);
    viewUserId = 'U';
    jest.mocked(dispatch).mockClear();
    jest.mocked(refreshOAuthTokens).mockReset();
    jest.mocked(searchMentions).mockClear();
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
        agentSettings: DEFAULT_AGENT_SETTINGS,
      } as never)
    );
    jest.mocked(webContents.fromId).mockReturnValue({
      isDestroyed: () => false,
      session: {
        cookies: {
          get: async ({ name }: { name: string }) => [
            { value: name === 'rc_uid' ? viewUserId : 'T' },
          ],
          on: onCookieChange,
        },
      },
    } as never);
  });

  it('asks the panel to check the account again when the user of the view changes after the check', async () => {
    const check = () =>
      handlerOf<(...args: unknown[]) => Promise<unknown>>(
        'agent/account-mismatch'
      )(null, WORKSPACE_URL);
    // The cookies outlive the logout until the app has wiped the storage of the view.
    await expect(check()).resolves.toBeNull();
    expect(onCookieChange).toHaveBeenCalledWith(
      'changed',
      expect.any(Function)
    );
    const [, change] = onCookieChange.mock.calls[0];
    const event = { type: 'view-user', workspaceUrl: WORKSPACE_URL };
    const rechecks = () =>
      jest
        .mocked(sendToViews)
        .mock.calls.filter(
          ([, payload]) => (payload as typeof event).type === 'view-user'
        );

    viewUserId = '';
    change(null, { name: 'rc_uid' }, 'explicit', true);
    expect(sendToViews).toHaveBeenLastCalledWith('agent/event', event);
    await expect(check()).resolves.toEqual({ agentUsername: 'jo+test' });

    // The web client writes the same user again on each load.
    change(null, { name: 'rc_uid' }, 'overwrite', true);
    change(null, { name: 'rc_uid' }, 'inserted-no-change-overwrite', false);
    change(
      null,
      { name: 'rc_uid' },
      'inserted-no-value-change-overwrite',
      false
    );
    change(null, { name: 'rc_token' }, 'inserted', false);
    expect(rechecks()).toHaveLength(1);

    viewUserId = 'OTHER';
    change(null, { name: 'rc_uid' }, 'inserted', false);
    expect(rechecks()).toHaveLength(2);
    await expect(check()).resolves.toEqual({ agentUsername: 'jo+test' });

    viewUserId = 'U';
    change(null, { name: 'rc_uid' }, 'inserted', false);
    expect(rechecks()).toHaveLength(3);
    await expect(check()).resolves.toBeNull();
    // One listener for the session, however often the panel checks.
    expect(onCookieChange).toHaveBeenCalledTimes(1);
  });

  it('names a discussion by its title, and asks nothing for a room with a name', async () => {
    const label = (room: string) =>
      handlerOf<(...args: unknown[]) => Promise<string | null>>(
        'agent/view-label'
      )(null, WORKSPACE_URL, `${WORKSPACE_URL}/group/${room}`);
    await expect(label('kTuv4LNi6TnaJp6nk')).resolves.toBe('Release plan');
    await expect(label('general')).resolves.toBeNull();
  });

  it("reads the message of a link only in the conversation's workspace, and gives nothing without a login", async () => {
    const fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () =>
        Response.json({ message: { msg: 'Hi', u: { username: 'ana.b' } } })
      );
    const preview = (link: string) =>
      handlerOf<(...args: unknown[]) => Promise<unknown>>(
        'agent/message-preview'
      )(null, WORKSPACE_URL, link);

    await expect(
      preview('https://other.example.org/channel/general?msg=M1')
    ).resolves.toBeNull();
    await expect(
      preview(`${WORKSPACE_URL}/channel/general`)
    ).resolves.toBeNull();
    const message = `${WORKSPACE_URL}/channel/general?msg=M1`;
    viewUserId = 'other';
    await expect(preview(message)).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    viewUserId = 'U';
    await expect(preview(message)).resolves.toEqual({
      author: 'ana.b',
      username: 'ana.b',
      text: 'Hi',
    });
    expect(String(fetchSpy.mock.calls[0][0])).toBe(
      `${WORKSPACE_URL}/api/v1/chat.getMessage?msgId=M1`
    );
    // A silent workspace does not hold the read forever.
    expect(fetchSpy.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    fetchSpy.mockRestore();
  });

  describe('default instructions of a room', () => {
    const LINK = `${WORKSPACE_URL}/channel/general`;
    let settings: Partial<AgentSettings>;
    let fetchSpy: jest.SpyInstance;
    const create = (roomLink?: string) =>
      handlerOf<(...args: unknown[]) => Promise<unknown>>(
        'agent/create-conversation'
      )(
        null,
        WORKSPACE_URL,
        'hello',
        'claude',
        'approval-required',
        { draft: false, send: false, actions: [] },
        roomLink
      );

    beforeEach(() => {
      settings = {};
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
        } as never)
      );
      fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () =>
          Response.json({ room: { _id: 'GENERAL' } })
        );
      mockStore.createConversation.mockClear();
      mockStore.getSetting.mockImplementation(((key: string) =>
        key === `roomInstructions:${JSON.stringify([WORKSPACE_URL, 'U'])}`
          ? [['GENERAL', 'Be short.']]
          : null) as never);
    });

    afterEach(() => {
      fetchSpy.mockRestore();
      mockStore.getSetting.mockImplementation(() => null);
    });

    it('go to a new conversation that starts with the room open', async () => {
      await create(LINK);
      expect(mockStore.createConversation).toHaveBeenLastCalledWith(
        expect.objectContaining({ userId: 'U', roomInstructions: 'Be short.' })
      );
      await create();
      expect(mockStore.createConversation).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ roomInstructions: expect.anything() })
      );
    });

    it.each([{ roomInstructions: false }, { conversationInstructions: false }])(
      'stay out of it, and the workspace is not asked, with %j',
      async (off) => {
        settings = off;
        await create(LINK);
        expect(mockStore.createConversation).toHaveBeenLastCalledWith(
          expect.not.objectContaining({ roomInstructions: expect.anything() })
        );
        expect(fetchSpy).not.toHaveBeenCalled();
      }
    );

    it('wait 5 seconds in all for a workspace that gives no answer', async () => {
      const limit = new AbortController();
      const timeout = jest
        .spyOn(AbortSignal, 'timeout')
        .mockReturnValue(limit.signal);
      fetchSpy.mockImplementation(
        (_url, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () =>
              reject(new Error('timeout'))
            );
            limit.abort();
          })
      );
      await expect(create(LINK)).rejects.toThrow('could not be read');
      expect(timeout).toHaveBeenCalledWith(5_000);
      expect(mockStore.createConversation).not.toHaveBeenCalled();
      timeout.mockRestore();
    });

    it('start no conversation without them when the workspace does not answer', async () => {
      fetchSpy.mockRejectedValue(new Error('offline'));
      await expect(create(LINK)).rejects.toThrow('could not be read');
      expect(mockStore.createConversation).not.toHaveBeenCalled();
    });
  });

  describe('writing "How I work"', () => {
    const write = () =>
      handlerOf<() => Promise<void>>('agent/write-about-user')();
    const start = (mentions: unknown[], isDeep = false) =>
      handlerOf<
        (
          event: unknown,
          id: string,
          mentions: unknown[],
          isDeep: boolean
        ) => Promise<void>
      >('agent/start-about-user')(null, 'c1', mentions, isDeep);
    const shownStatuses = () =>
      mockManager.putAboutUserRooms.mock.calls.map(
        ([, data]: any[]) => data.status
      );

    beforeEach(() => {
      jest.mocked(readOwnMessages).mockReset().mockResolvedValue(null);
      mockManager.prompt.mockClear();
      mockManager.putAboutUserRooms.mockClear();
      mockManager.putSources.mockClear();
      mockStore.createConversation.mockClear();
      jest.mocked(handOffToAgent).mockClear();
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [
            { url: 'https://other.example.org/' },
            { url: WORKSPACE_URL, webContentsId: 1, agentCredentials },
          ],
          currentView: { url: 'https://other.example.org/' },
          agentSettings: DEFAULT_AGENT_SETTINGS,
        } as never)
      );
    });

    it('opens a new conversation in a connected workspace and asks for the rooms first', async () => {
      await write();

      expect(mockStore.createConversation).toHaveBeenCalledWith(
        expect.objectContaining({ workspaceUrl: WORKSPACE_URL, userId: 'U' })
      );
      expect(handOffToAgent).toHaveBeenCalledWith({
        workspaceUrl: WORKSPACE_URL,
        links: [],
        conversationId: 'new',
      });
      expect(mockManager.putAboutUserRooms).toHaveBeenCalledWith('new', {
        status: 'choosing',
        workspaceUrl: WORKSPACE_URL,
      });
      expect(mockManager.prompt).not.toHaveBeenCalled();
    });

    it('takes an agent that is ready when the default one is not', async () => {
      mockStatuses.mockResolvedValueOnce([
        { provider: 'claude', state: 'missing' },
        { provider: 'codex', state: 'ready' },
      ]);

      await write();

      expect(mockStore.createConversation).toHaveBeenCalledWith(
        expect.objectContaining({ agent: 'codex' })
      );
    });

    it('opens the conversation that still waits for the rooms again', async () => {
      mockStore.listUserConversations.mockReturnValueOnce([
        { id: 'waiting', agent: 'claude', updatedAt: Date.now() },
      ]);
      mockStore.getEntry.mockReturnValueOnce({ data: { status: 'choosing' } });

      await write();

      expect(mockStore.createConversation).not.toHaveBeenCalled();
      expect(mockManager.putAboutUserRooms).not.toHaveBeenCalled();
      expect(handOffToAgent).toHaveBeenCalledWith(
        expect.objectContaining({ conversationId: 'waiting' })
      );
    });

    it('tells the card when the rooms did not load, and keeps the question', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      jest
        .mocked(loadWrittenRooms)
        .mockRejectedValueOnce(new Error('No answer'));

      await expect(
        handlerOf<(event: unknown, id: string) => Promise<void>>(
          'agent/load-about-user-rooms'
        )(null, 'c1')
      ).rejects.toThrow('No answer');
      expect(mockManager.putAboutUserRooms).not.toHaveBeenCalled();
    });

    it('keeps the question when the agent is still answering', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      mockManager.prompt.mockRejectedValueOnce(new Error('Still answering'));

      await expect(start([])).rejects.toThrow('Still answering');
      expect(shownStatuses()).toEqual(['reading', 'choosing']);
    });

    it('starts the skill once, with the rooms and people that the user chose', async () => {
      const mentions = [
        { kind: 'room', id: 'R', name: 'general', type: 'c' },
        { kind: 'user', id: 'A', username: 'ana' },
      ];
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });

      await start(mentions);

      expect(mockManager.prompt).toHaveBeenCalledWith('c1', {
        text: '/how-i-work #general, @ana',
        mentions,
        skill: expect.objectContaining({ name: 'how-i-work' }),
      });
      mockStore.getEntry.mockReturnValue({ data: { status: 'started' } });
      await expect(start(mentions)).rejects.toThrow('already started');
      expect(mockManager.prompt).toHaveBeenCalledTimes(1);
    });

    it('reads the messages first in a deep start, and stops early when the user asks', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      const sources = [{ rid: 'R', link: 'https://x/', messages: 9 }];
      jest
        .mocked(readOwnMessages)
        .mockImplementationOnce(async ({ signal, onProgress }) => {
          onProgress(9);
          expect(mockManager.prompt).not.toHaveBeenCalled();
          await handlerOf<(event: unknown, id: string) => Promise<void>>(
            'agent/stop-about-user-reading'
          )(null, 'c1');
          expect(signal.aborted).toBe(true);
          return { text: 'All messages', shortText: '', sources };
        });

      await start([], true);

      expect(mockManager.prompt).toHaveBeenCalledWith(
        'c1',
        expect.objectContaining({
          added: expect.objectContaining({ text: 'All messages' }),
        })
      );
      expect(mockManager.putSources).toHaveBeenCalledWith('c1', sources);
      expect(shownStatuses()).toEqual(['reading', 'reading', 'started']);
    });

    it('keeps the agent free for a deep reading', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      mockManager.isAnswering.mockReturnValueOnce(true);
      await expect(start([], true)).rejects.toThrow('still answering');
      expect(readOwnMessages).not.toHaveBeenCalled();

      jest.mocked(readOwnMessages).mockImplementationOnce(async () => {
        await expect(
          handlerOf<(...args: unknown[]) => Promise<unknown>>('agent/prompt')(
            null,
            'c1',
            { text: 'Hi' }
          )
        ).resolves.toMatchObject({ ok: false });
        return { text: 'All', shortText: 'All', sources: [] };
      });
      await start([], true);
      expect(mockManager.prompt).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['in the same conversation', undefined, 'c1'],
      ['in a new one after the first', { data: { status: 'started' } }, 'new'],
    ])(
      'asks for the rooms when the user types the command, %s',
      async (_, entry, id) => {
        mockStore.getEntry.mockReturnValue(entry);

        await expect(
          handlerOf<(...args: unknown[]) => Promise<unknown>>('agent/prompt')(
            null,
            'c1',
            { text: '/how-i-work ' }
          )
        ).resolves.toEqual({ ok: true });
        expect(mockManager.putAboutUserRooms).toHaveBeenCalledWith(
          id,
          expect.objectContaining({ status: 'choosing' })
        );
        expect(mockManager.prompt).not.toHaveBeenCalled();
      }
    );

    const type = (input: object) =>
      handlerOf<(...args: unknown[]) => Promise<unknown>>('agent/prompt')(
        null,
        'c1',
        { text: '/how-i-work', ...input }
      );

    it('leaves the question that still waits in the conversation', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });

      await expect(type({})).resolves.toEqual({ ok: true });
      expect(mockStore.createConversation).not.toHaveBeenCalled();
      expect(mockManager.putAboutUserRooms).not.toHaveBeenCalled();
    });

    it('asks in a new conversation when messages followed the question', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      mockStore.listEntries.mockReturnValueOnce([{}, {}] as never);

      await type({});
      expect(mockManager.putAboutUserRooms).toHaveBeenCalledWith(
        'new',
        expect.objectContaining({ status: 'choosing' })
      );
    });

    it('asks again with the agent of the conversation, not the default one', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'started' } });
      mockStore.getConversation.mockReturnValueOnce({
        ...mockStore.getConversation('c1'),
        agent: 'codex',
      } as never);

      await type({});
      expect(mockStore.createConversation).toHaveBeenCalledWith(
        expect.objectContaining({ agent: 'codex' })
      );
    });

    it.each([
      { links: ['https://chat.example.com/channel/general'] },
      { images: [{ mimeType: 'image/png', data: 'AA==' }] },
    ])(
      'gives the agent what the user attached to the command: %j',
      async (attached) => {
        mockStore.getEntry.mockReturnValue(undefined);

        await type(attached);
        expect(mockManager.prompt).toHaveBeenCalledWith(
          'c1',
          expect.objectContaining(attached)
        );
      }
    );

    it('searches with the name that the user has in the workspace', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      jest
        .mocked(readOwnMessages)
        .mockImplementationOnce(async ({ getCredentials }) => {
          expect(await getCredentials()).toMatchObject({ username: 'jo+test' });
          return null;
        });

      await start([]);
      expect(readOwnMessages).toHaveBeenCalledTimes(1);
    });

    it('reads no more and starts nothing after the user turns the agent off', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      jest
        .mocked(readOwnMessages)
        .mockImplementationOnce(async ({ getCredentials }) => {
          mockIsEnabled.mockReturnValue(false);
          await expect(getCredentials()).rejects.toThrow('Developer Mode');
          return { text: 'All', shortText: 'All', sources: [] };
        });

      try {
        await expect(start([], true)).rejects.toThrow('Developer Mode');
      } finally {
        mockIsEnabled.mockReturnValue(true);
      }
      expect(mockManager.prompt).not.toHaveBeenCalled();
    });

    it('lets the agent search when the last year is empty, and asks again after a stop', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      jest.mocked(readOwnMessages).mockResolvedValueOnce(null);
      await start([], true);
      expect(mockManager.prompt).toHaveBeenCalledTimes(1);
      expect(mockManager.putSources).not.toHaveBeenCalled();

      mockManager.prompt.mockClear();
      mockManager.putAboutUserRooms.mockClear();
      jest.mocked(readOwnMessages).mockImplementationOnce(async () => {
        await handlerOf<(event: unknown, id: string) => Promise<void>>(
          'agent/stop-about-user-reading'
        )(null, 'c1');
        return null;
      });
      await start([], true);
      expect(mockManager.prompt).not.toHaveBeenCalled();
      expect(shownStatuses()).toEqual(['reading', 'choosing']);
    });

    it('asks again when a deep reading fails', async () => {
      mockStore.getEntry.mockReturnValue({ data: { status: 'choosing' } });
      jest
        .mocked(readOwnMessages)
        .mockRejectedValueOnce(new Error('Logged out'));

      await expect(start([], true)).rejects.toThrow('Logged out');
      expect(shownStatuses()).toEqual(['reading', 'choosing']);
      expect(mockManager.prompt).not.toHaveBeenCalled();
    });

    it('leaves the prompt in the composer when the agent has no access yet', async () => {
      agentCredentials = undefined;

      await write();

      expect(mockStore.createConversation).not.toHaveBeenCalled();
      expect(mockManager.prompt).not.toHaveBeenCalled();
      expect(handOffToAgent).toHaveBeenCalledWith({
        workspaceUrl: 'https://other.example.org/',
        links: [],
        prompt: '/how-i-work',
      });
    });
  });

  it('refuses a view logged in as another user', async () => {
    viewUserId = 'OTHER';
    await expect(search(null, WORKSPACE_URL, 'user', 'bo')).rejects.toThrow(
      'logged in as the user who authorized it'
    );
    expect(searchMentions).not.toHaveBeenCalled();
  });

  it('drops the renewed tokens when the user revokes access during the refresh', async () => {
    agentCredentials = savedCredentials(0);
    const tokens = deferred<{
      accessToken: string;
      refreshToken: string;
      expiresAt: number;
    }>();
    jest.mocked(refreshOAuthTokens).mockReturnValue(tokens.promise);

    const searching = search(null, WORKSPACE_URL, 'user', 'bo');
    agentCredentials = undefined;
    tokens.resolve({
      accessToken: 'new-access',
      refreshToken: 'r2',
      expiresAt: Date.now() + 3_600_000,
    });

    await expect(searching).rejects.toThrow('Connect the agent');
    expect(credentialsSaves()).toEqual([]);
  });

  it.each(['invalid_grant', 'invalid_client'])(
    'clears the saved credentials when the workspace refuses the refresh with %s',
    async (code) => {
      agentCredentials = savedCredentials(0);
      jest
        .mocked(refreshOAuthTokens)
        .mockRejectedValue(new OAuthError(code, 'refused'));

      await expect(search(null, WORKSPACE_URL, 'user', 'bo')).rejects.toThrow(
        'Connect the agent to this workspace again.'
      );
      expect(credentialsSaves()).toEqual([
        {
          type: AGENT_CREDENTIALS_SAVED,
          payload: { url: WORKSPACE_URL, agentCredentials: undefined },
        },
      ]);
    }
  );

  it('keeps the credentials of a new connect when the old refresh token is refused', async () => {
    agentCredentials = savedCredentials(0);
    const refused = deferred<never>();
    jest.mocked(refreshOAuthTokens).mockReturnValue(refused.promise);

    const searching = search(null, WORKSPACE_URL, 'user', 'bo');
    const reconnected = savedCredentials(Date.now() + 3_600_000);
    agentCredentials = {
      ...reconnected,
      oauth: { ...reconnected.oauth, refreshToken: encrypted('r-new') },
    };
    refused.reject(new OAuthError('invalid_grant', 'expired'));

    await expect(searching).resolves.toEqual([]);
    expect(credentialsSaves()).toEqual([]);
  });

  it('uses the credentials of a new connect that lands during the refresh', async () => {
    agentCredentials = savedCredentials(0);
    const tokens = deferred<{
      accessToken: string;
      refreshToken: string;
      expiresAt: number;
    }>();
    jest.mocked(refreshOAuthTokens).mockReturnValue(tokens.promise);

    const searching = search(null, WORKSPACE_URL, 'user', 'bo');
    const reconnected = savedCredentials(Date.now() + 3_600_000);
    agentCredentials = {
      ...reconnected,
      oauth: { ...reconnected.oauth, refreshToken: encrypted('r-new') },
    };
    tokens.resolve({
      accessToken: 'old-renewed',
      refreshToken: 'r2',
      expiresAt: Date.now() + 3_600_000,
    });

    await expect(searching).resolves.toEqual([]);
    expect(credentialsSaves()).toEqual([]);
  });

  it('renews the token at the next call after the secure storage failed once', async () => {
    agentCredentials = savedCredentials(0);
    jest.mocked(refreshOAuthTokens).mockResolvedValue({
      accessToken: 'new-access',
      refreshToken: 'r2',
      expiresAt: Date.now() + 3_600_000,
    });
    const decrypting = jest
      .spyOn(safeStorage, 'decryptString')
      .mockImplementationOnce(() => {
        throw new Error('The keychain is locked');
      });

    try {
      await expect(search(null, WORKSPACE_URL, 'user', 'bo')).rejects.toThrow(
        'The keychain is locked'
      );
      await expect(search(null, WORKSPACE_URL, 'user', 'bo')).resolves.toEqual(
        []
      );
    } finally {
      decrypting.mockRestore();
    }
  });

  describe('scheduled tasks', () => {
    // 2026-12-14 is a Monday.
    const task = {
      id: 't1',
      prompt: 'Summarize #general',
      days: [1],
      time: '10:00',
      since: new Date('2026-12-11T12:00:00').getTime(),
    };
    const withSettings = (settings: object) =>
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
        } as never)
      );
    const realSetTimeout = setTimeout;
    /** The brief reads its skill from the disk, and fake time does not wait for the disk. */
    const untilCreated = async (count: number) => {
      for (
        let tries = 0;
        tries < 200 && mockStore.createConversation.mock.calls.length < count;
        tries += 1
      ) {
        // eslint-disable-next-line no-await-in-loop -- one look at a time
        await new Promise((resolve) => {
          realSetTimeout(resolve, 10);
        });
      }
    };
    const started = () =>
      mockManager.prompt.mock.calls.map(([id, input, options]: any[]) => [
        id,
        input.text,
        options,
      ]);

    beforeEach(() => {
      mockManager.prompt.mockClear();
      mockStore.createConversation.mockClear();
      mockStore.setSetting.mockClear();
    });

    afterEach(() => jest.useRealTimers());

    it('Run now opens a new conversation that runs the task with nobody watching', async () => {
      withSettings({ scheduledTaskList: [task] });

      await expect(
        handlerOf<(event: unknown, id: string) => Promise<boolean>>(
          'agent/run-scheduled-task'
        )(null, 't1')
      ).resolves.toBe(true);

      expect(mockStore.createConversation).toHaveBeenCalledWith(
        expect.objectContaining({
          workspaceUrl: WORKSPACE_URL,
          title: 'Summarize #general',
          scheduledTaskId: 't1',
        })
      );
      expect(started()).toEqual([
        ['new', 'Summarize #general', { unattended: true }],
      ]);
    });

    it.each([
      [
        'gives the last run of each task and how it ended',
        {},
        {
          t1: { conversationId: 'c1', at: 5, result: 'answered' },
          t2: { conversationId: 'c2', at: 6, result: 'failed' },
          t3: { conversationId: 'c3', at: 7, result: 'running' },
        },
      ],
      ['gives no runs while its switch is off', { scheduledTasks: false }, {}],
    ])('%s', async (_, settings, runs) => {
      withSettings(settings);
      mockManager.isAnswering.mockImplementation((id: string) => id === 'c3');
      try {
        await expect(
          handlerOf<() => Promise<unknown>>('agent/scheduled-task-runs')()
        ).resolves.toEqual(runs);
      } finally {
        mockManager.isAnswering.mockImplementation(() => false);
      }
    });

    it.each([
      ['starts a due task once and keeps when it ran', {}, 1],
      ['starts nothing while its switch is off', { scheduledTasks: false }, 0],
    ])('%s', async (_, settings, runs) => {
      jest.useFakeTimers({ now: new Date('2026-12-14T09:59:30') });
      withSettings({
        ...settings,
        scheduledTaskList: [task, { ...task, id: 't2', paused: true }],
      });
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);

      expect(mockStore.createConversation).toHaveBeenCalledTimes(runs);
      expect(started()).toEqual(
        runs ? [['new', 'Summarize #general', { unattended: true }]] : []
      );
      expect(mockStore.setSetting.mock.calls).toEqual(
        runs ? [['lastScheduledTasks', { t1: Date.now() }]] : []
      );
    });

    describe('with two workspaces', () => {
      const SECOND_URL = 'https://second.example.org/';
      const chosen = { ...task, workspaceUrl: SECOND_URL };
      const withTwo = (settings: object, isSecondConnected = true) =>
        jest.mocked(select).mockImplementation((selector) =>
          selector({
            servers: [
              { url: WORKSPACE_URL, webContentsId: 1, agentCredentials },
              {
                url: SECOND_URL,
                webContentsId: 1,
                ...(isSecondConnected && { agentCredentials }),
              },
            ],
            agentSettings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
          } as never)
        );
      const startedIn = () =>
        mockStore.createConversation.mock.calls.map(
          ([conversation]) =>
            (conversation as { workspaceUrl: string }).workspaceUrl
        );
      const runNow = () =>
        handlerOf<(event: unknown, id: string) => Promise<boolean>>(
          'agent/run-scheduled-task'
        )(null, 't1');
      const cases: [string, object, object, boolean, string[]][] = [
        ['the chosen one', chosen, {}, true, [SECOND_URL]],
        ['the first for a task with none', task, {}, true, [WORKSPACE_URL]],
        ['none while the chosen one is disconnected', chosen, {}, false, []],
        [
          'the first while the switch is off',
          chosen,
          { taskWorkspace: false },
          true,
          [WORKSPACE_URL],
        ],
        [
          'the first while the switch is off and the chosen one is disconnected',
          chosen,
          { taskWorkspace: false },
          false,
          [WORKSPACE_URL],
        ],
      ];

      it.each(cases)(
        'Run now starts in %s',
        async (_, saved, settings, isSecondConnected, urls) => {
          withTwo(
            { ...settings, scheduledTaskList: [saved] },
            isSecondConnected
          );

          await expect(runNow()).resolves.toBe(urls.length > 0);

          expect(startedIn()).toEqual(urls);
        }
      );

      it.each(cases)(
        'the schedule starts in %s',
        async (_, saved, settings, isSecondConnected, urls) => {
          jest.useFakeTimers({ now: new Date('2026-12-14T09:59:30') });
          withTwo(
            { ...settings, scheduledTaskList: [saved] },
            isSecondConnected
          );
          setupAgent();

          await jest.advanceTimersByTimeAsync(60_000);

          expect(startedIn()).toEqual(urls);
        }
      );

      it('starts a held task once its workspace is connected again', async () => {
        jest.useFakeTimers({ now: new Date('2026-12-14T09:59:30') });
        withTwo({ scheduledTaskList: [chosen] }, false);
        setupAgent();
        await jest.advanceTimersByTimeAsync(60_000);
        expect(startedIn()).toEqual([]);

        withTwo({ scheduledTaskList: [chosen] });
        await jest.advanceTimersByTimeAsync(60_000);

        expect(startedIn()).toEqual([SECOND_URL]);
      });
    });

    it.each([
      ['keeps the schedule mark while the switch is on', {}, 't1'],
      [
        'drops the schedule mark while the switch is off',
        { scheduledTasks: false },
        undefined,
      ],
    ])('%s', async (_, settings, mark) => {
      withSettings(settings);
      mockStore.listUserConversations.mockReturnValueOnce([
        { id: 'c1', scheduledTaskId: 't1' },
      ]);

      const [listed] = await handlerOf<
        (event: unknown, url: string) => Promise<{ scheduledTaskId?: string }[]>
      >('agent/list-conversations')(null, WORKSPACE_URL);

      expect(listed.scheduledTaskId).toBe(mark);
    });

    describe('check-ins', () => {
      const checkIn = { ...task, onlyUrgent: true };
      const ownConversation = mockStore.getConversation.getMockImplementation();
      const oneEntry = mockStore.listEntries.getMockImplementation();
      const shown: string[] = [];
      const answerWith = async (
        text: string,
        settings: object = {},
        followUp: object[] = []
      ) => {
        withSettings({ scheduledTaskList: [checkIn], ...settings });
        mockStore.getConversation.mockImplementation((id: string) => ({
          id,
          workspaceUrl: 'https://example.org/chat',
          userId: 'U',
          agent: 'claude',
          scheduledTaskId: 't1',
        }));
        mockStore.listEntries.mockReturnValue([
          { kind: 'user', text: 'Summarize #general' },
          { kind: 'agent', text: 'Looking.' },
          { kind: 'tool', text: 'search' },
          { kind: 'agent', text },
          ...followUp,
        ]);
        mockEmit({ type: 'status', conversationId: 'k1', status: 'working' });
        mockEmit({ type: 'status', conversationId: 'k1', status: 'ready' });
      };

      beforeEach(() => {
        shown.length = 0;
        jest.mocked(loggers.ui.info).mockClear();
        Object.assign(Notification, { isSupported: () => true });
        jest.mocked(Notification).mockImplementation(
          (options) =>
            ({
              on: jest.fn(),
              close: jest.fn(),
              show: () => shown.push(options?.title ?? ''),
            }) as never
        );
      });

      afterEach(() => {
        mockStore.getConversation.mockImplementation(ownConversation!);
        mockStore.listEntries.mockImplementation(oneEntry!);
      });

      it('Run now asks the agent, read-only, to check the unread mentions and mark what is urgent', async () => {
        withSettings({ scheduledTaskList: [checkIn] });

        await handlerOf<(event: unknown, id: string) => Promise<boolean>>(
          'agent/run-scheduled-task'
        )(null, 't1');

        const [[, input, options]] = mockManager.prompt.mock
          .calls as unknown as [string, any, object][];
        expect(input.text).toBe('Summarize #general');
        expect(input.added.text).toMatch(/unread mentions[\s\S]*URGENT: yes/);
        expect(options).toEqual({ unattended: true });
      });

      it('notifies an urgent answer', async () => {
        await answerWith('Bob needs the build now.\nURGENT: yes');

        expect(shown).toEqual(['agent.notification.urgent']);
      });

      it('keeps a non-urgent answer silent, with a line in the log and its run', async () => {
        await answerWith('Nothing needs you.\nURGENT: no');

        expect(shown).toEqual([]);
        expect(loggers.ui.info).toHaveBeenCalledWith(
          'A check-in found nothing urgent; no notification.'
        );
        await expect(
          handlerOf<() => Promise<Record<string, { result: string }>>>(
            'agent/scheduled-task-runs'
          )()
        ).resolves.toMatchObject({ t1: { result: 'quiet' } });
      });

      it("notifies the answer to the user's own follow-up, and keeps the result of the check-in", async () => {
        await answerWith('Bob needs the build now.\nURGENT: yes', {}, [
          { kind: 'user', text: 'And the docs?' },
          { kind: 'agent', text: 'The docs can wait.' },
        ]);

        expect(shown).toEqual(['agent.notification.answered']);
        await expect(
          handlerOf<() => Promise<Record<string, { result: string }>>>(
            'agent/scheduled-task-runs'
          )()
        ).resolves.toMatchObject({ t1: { result: 'urgent' } });
      });

      it.each([
        ['a task with the check-in off', { scheduledTaskList: [task] }],
        ['the scheduled tasks switch off', { scheduledTasks: false }],
      ])('notifies every answer for %s, as before', async (_, settings) => {
        await answerWith('Nothing needs you.\nURGENT: no', settings);

        expect(shown).toEqual(['agent.notification.answered']);
      });
    });

    it('starts a task that is due inside the quiet hours when they end', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-14T09:59:30') });
      withSettings({
        scheduledTaskList: [task],
        quietHours: { enabled: true, start: '09:30', end: '10:30' },
      });
      setupAgent();

      await jest.advanceTimersByTimeAsync(30 * 60_000);
      expect(started()).toEqual([]);

      await jest.advanceTimersByTimeAsync(60_000);
      expect(started()).toEqual([
        ['new', 'Summarize #general', { unattended: true }],
      ]);
    });

    describe('a hold that ends on a later day', () => {
      const overnight = {
        quietHours: { enabled: true, start: '22:00', end: '07:00' },
      };
      // 2026-12-18 is a Friday.
      const late = { ...task, days: [1, 2, 3, 4, 5], time: '23:00' };
      let kept: Record<string, unknown>;
      let getSetting: typeof mockStore.getSetting;

      beforeEach(() => {
        kept = {};
        getSetting = mockStore.getSetting.getMockImplementation() as never;
        mockStore.getSetting.mockImplementation(
          ((key: string) => kept[key] ?? null) as never
        );
        mockStore.setSetting.mockImplementation(((
          key: string,
          value: unknown
        ) => {
          kept[key] = value;
        }) as never);
      });

      afterEach(() => {
        mockStore.getSetting.mockImplementation(getSetting as never);
        mockStore.setSetting.mockImplementation(() => undefined);
      });

      const goTo = (time: string) =>
        jest.advanceTimersByTimeAsync(new Date(time).getTime() - Date.now());
      const runs = () => started().length;

      it('starts a task due at 23:00 once at 07:00, and again after the next night', async () => {
        jest.useFakeTimers({ now: new Date('2026-12-14T21:00:30') });
        withSettings({ ...overnight, scheduledTaskList: [late] });
        setupAgent();

        await goTo('2026-12-15T06:59:15');
        expect(runs()).toBe(0);
        await goTo('2026-12-15T07:10:45');
        expect(runs()).toBe(1);
        await goTo('2026-12-16T06:59:15');
        expect(runs()).toBe(1);
        await goTo('2026-12-16T07:10:45');
        expect(runs()).toBe(2);
      });

      it('starts a Friday task on Saturday, and nothing on Sunday and Monday morning', async () => {
        jest.useFakeTimers({ now: new Date('2026-12-18T21:00:30') });
        // Thursday's start, held last night too, ran this morning.
        kept.lastScheduledTasks = {
          t1: new Date('2026-12-18T07:00:30').getTime(),
        };
        withSettings({ ...overnight, scheduledTaskList: [late] });
        setupAgent();

        await goTo('2026-12-19T07:10:45');
        expect(runs()).toBe(1);
        await goTo('2026-12-21T21:00:00');
        expect(runs()).toBe(1);
      });

      it('starts a brief due at 23:00 once each morning after', async () => {
        jest.useFakeTimers({ now: new Date('2026-12-14T21:00:30') });
        withSettings({
          ...overnight,
          dailyBrief: { enabled: true, time: '23:00', since: 0 },
        });
        kept.lastDailyBrief = new Date('2026-12-14T07:00:30').getTime();
        setupAgent();

        await goTo('2026-12-15T07:10:45');
        await untilCreated(1);
        expect(runs()).toBe(1);
        await goTo('2026-12-16T06:59:15');
        expect(runs()).toBe(1);
        await goTo('2026-12-16T07:10:45');
        await untilCreated(2);
        expect(runs()).toBe(2);
      });

      it.each([
        ['the next day, before its next start', '2026-12-15T08:00:30'],
        ['after its next start came too', '2026-12-15T12:00:30'],
        ['days later', '2026-12-18T08:00:30'],
      ])('starts a task once when Pause all ends %s', async (_, end) => {
        const settings = {
          scheduledTaskList: [{ ...late, time: '10:00' }],
        };
        jest.useFakeTimers({ now: new Date('2026-12-14T09:30:30') });
        withSettings({ ...settings, pauseUnattended: true });
        setupAgent();

        await goTo(end);
        expect(runs()).toBe(0);
        withSettings(settings);
        await jest.advanceTimersByTimeAsync(10 * 60_000);
        expect(runs()).toBe(1);
      });

      it('starts what waited when the user turns quiet hours off after midnight', async () => {
        jest.useFakeTimers({ now: new Date('2026-12-14T21:00:30') });
        withSettings({ ...overnight, scheduledTaskList: [late] });
        setupAgent();

        await goTo('2026-12-15T00:30:00');
        withSettings({ scheduledTaskList: [late] });
        await jest.advanceTimersByTimeAsync(2 * 60_000);
        expect(runs()).toBe(1);
      });

      it.each([
        ['with no hold, as before', {}],
        [
          'with the switch off, as before',
          { ...overnight, unattendedLimits: false },
        ],
      ])('does not start a start missed yesterday %s', async (_, settings) => {
        jest.useFakeTimers({ now: new Date('2026-12-15T08:00:30') });
        withSettings({ ...settings, scheduledTaskList: [late] });
        setupAgent();

        await jest.advanceTimersByTimeAsync(2 * 60_000);
        expect(runs()).toBe(0);
      });
    });

    it.each([
      ['Pause all holds the task and the brief', { pauseUnattended: true }, 0],
      [
        'the switch off ignores Pause all',
        { pauseUnattended: true, unattendedLimits: false },
        2,
      ],
    ])('%s', async (_, settings, runs) => {
      jest.useFakeTimers({ now: new Date('2026-12-14T09:59:30') });
      withSettings({
        ...settings,
        scheduledTaskList: [task],
        dailyBrief: { enabled: true, time: '08:30', since: 0 },
      });
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);
      await untilCreated(runs);

      expect(mockStore.createConversation).toHaveBeenCalledTimes(runs);
    });
  });

  describe('clear context in the conversation menu', () => {
    it.each([
      ['a session', 'acp-1', false, true],
      ['no session', null, false, false],
      ['an answer in progress', 'acp-1', true, false],
    ])('with %s', async (_name, acpSessionId, isBusy, enabled) => {
      const getConversation = mockStore.getConversation.getMockImplementation();
      const translate = jest
        .spyOn(i18next, 't')
        .mockImplementation(((key: string) => key) as never);
      mockManager.clearContext.mockClear();
      mockManager.isAnswering.mockReturnValueOnce(isBusy);
      mockStore.getConversation.mockImplementation(
        (id) =>
          ({
            id,
            workspaceUrl: WORKSPACE_URL,
            userId: 'U',
            agent: 'claude',
            archivedAt: null,
            acpSessionId,
          }) as never
      );
      jest
        .mocked(Menu.buildFromTemplate)
        .mockReturnValue({ popup: jest.fn() } as never);
      try {
        await handlerOf<(...args: unknown[]) => Promise<void>>(
          'agent/conversation-menu'
        )(null, 'c1');
      } finally {
        mockStore.getConversation.mockImplementation(getConversation);
        translate.mockRestore();
      }
      const item = jest
        .mocked(Menu.buildFromTemplate)
        .mock.lastCall?.[0].find(
          ({ label }) => label === 'agent.conversationMenu.clearContext'
        );
      expect(item?.enabled).toBe(enabled);
      item?.click?.(...([] as unknown as [never, never, never]));
      expect(mockManager.clearContext).toHaveBeenCalledWith('c1');
    });
  });

  it('clears the context from the context panel, only for the own conversation', async () => {
    const clear = handlerOf<(...args: unknown[]) => Promise<void>>(
      'agent/clear-context'
    );
    mockManager.clearContext.mockClear();
    await clear(null, 'c1');
    expect(mockManager.clearContext).toHaveBeenCalledWith('c1');

    mockManager.clearContext.mockClear();
    mockStore.getConversation.mockReturnValueOnce({
      id: 'c9',
      workspaceUrl: WORKSPACE_URL,
      userId: 'someone else',
    } as never);
    await expect(clear(null, 'c9')).rejects.toThrow();
    expect(mockManager.clearContext).not.toHaveBeenCalled();
  });

  describe('archive in the conversation menu', () => {
    const label = (name: string) => `agent.conversationMenu.${name}`;
    const openMenu = async (
      archivedAt: number | null,
      archiveConversations?: boolean,
      autoTitles?: boolean,
      agent = 'claude'
    ) => {
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: {
            ...DEFAULT_AGENT_SETTINGS,
            archiveConversations,
            autoTitles,
          },
        } as never)
      );
      mockStore.getConversation.mockImplementation(
        (id) =>
          ({
            id,
            workspaceUrl: WORKSPACE_URL,
            userId: 'U',
            agent,
            archivedAt,
          }) as never
      );
      jest
        .mocked(Menu.buildFromTemplate)
        .mockReturnValue({ popup: jest.fn() } as never);
      await handlerOf<(...args: unknown[]) => Promise<void>>(
        'agent/conversation-menu'
      )(null, 'c1');
      const items = jest.mocked(Menu.buildFromTemplate).mock.lastCall?.[0];
      return items?.filter(({ label: text }) =>
        [label('archive'), label('archiveBusy'), label('restore')].includes(
          text ?? ''
        )
      );
    };
    const click = async (items: Awaited<ReturnType<typeof openMenu>>) => {
      items?.[0].click?.(...([] as unknown as [never, never, never]));
      await new Promise(setImmediate);
    };
    let translate: jest.SpyInstance;
    let getConversation: typeof mockStore.getConversation extends jest.Mock<
      infer R,
      infer A
    >
      ? ((...args: A) => R) | undefined
      : never;

    beforeEach(() => {
      mockStore.setArchived.mockClear();
      getConversation = mockStore.getConversation.getMockImplementation();
      translate = jest
        .spyOn(i18next, 't')
        .mockImplementation(((key: string) => key) as never);
    });
    afterEach(() => {
      mockManager.isAnswering.mockReturnValue(false);
      mockStore.getConversation.mockImplementation(getConversation);
      translate.mockRestore();
    });

    it.each([
      ['archive', null, true],
      ['restore', 5, false],
    ])('offers %s and does it', async (name, archivedAt, archived) => {
      const items = await openMenu(archivedAt);
      expect(items).toEqual([
        expect.objectContaining({ label: label(name), enabled: true }),
      ]);
      await click(items);
      expect(mockStore.setArchived).toHaveBeenCalledWith('c1', archived);
    });

    it('does not archive a conversation whose agent works or waits for the user', async () => {
      const idle = await openMenu(null);
      mockManager.isAnswering.mockReturnValue(true);
      // The turn started while the menu was open.
      await click(idle);
      expect(mockStore.setArchived).not.toHaveBeenCalled();

      expect(await openMenu(null)).toEqual([
        expect.objectContaining({
          label: label('archiveBusy'),
          enabled: false,
        }),
      ]);
    });

    it('offers Regenerate title only while its switch is on and an answer exists', async () => {
      const regenerate = () =>
        jest
          .mocked(Menu.buildFromTemplate)
          .mock.lastCall?.[0].find(
            ({ label: text }) => text === label('regenerateTitle')
          );
      await openMenu(null);
      expect(regenerate()).toMatchObject({ enabled: true });
      regenerate()?.click?.(...([] as unknown as [never, never, never]));
      expect(mockManager.regenerateTitle).toHaveBeenCalledWith('c1');

      mockManager.canMakeTitle.mockReturnValueOnce(false);
      await openMenu(null);
      expect(regenerate()).toMatchObject({ enabled: false });

      await openMenu(null, undefined, false);
      expect(regenerate()).toBeUndefined();

      await openMenu(null, undefined, true, 'grok');
      expect(regenerate()).toBeUndefined();
    });

    it('offers nothing while its switch is off', async () => {
      expect(await openMenu(null, false)).toEqual([]);
      expect(await openMenu(5, false)).toEqual([]);
    });
  });

  describe('mark as unread in the conversation menu', () => {
    const view = { isDestroyed: () => false };
    // Only the mark of c1, as other conversations of this file keep theirs.
    let shownMark: unknown;
    const openMenu = async ({
      markUnread,
      archivedAt = null,
    }: { markUnread?: boolean; archivedAt?: number | null } = {}) => {
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: { ...DEFAULT_AGENT_SETTINGS, markUnread },
        } as never)
      );
      mockStore.getConversation.mockImplementation(
        (id) =>
          ({
            id,
            workspaceUrl: WORKSPACE_URL,
            userId: 'U',
            agent: 'claude',
            archivedAt,
          }) as never
      );
      jest
        .mocked(Menu.buildFromTemplate)
        .mockReturnValue({ popup: jest.fn() } as never);
      await handlerOf<(...args: unknown[]) => Promise<void>>(
        'agent/conversation-menu'
      )(null, 'c1');
      return jest
        .mocked(Menu.buildFromTemplate)
        .mock.lastCall?.[0].find(
          ({ label }) => label === 'agent.conversationMenu.markUnread'
        );
    };
    const click = async (item: Awaited<ReturnType<typeof openMenu>>) => {
      item?.click?.(...([] as unknown as [never, never, never]));
      await new Promise(setImmediate);
    };
    const show = (conversationId: string | null) =>
      handlerOf<(...args: unknown[]) => Promise<void>>(
        'agent/view-conversation'
      )(view, conversationId);
    const status = (value: string) =>
      mockEmit({ type: 'status', conversationId: 'c1', status: value });
    const unread = { workspaceUrl: WORKSPACE_URL, state: 'unread' };
    const lastSaved = () => {
      const [key, marks] = mockStore.setSetting.mock.lastCall as unknown as [
        string,
        Record<string, unknown>,
      ];
      return [key, marks.c1];
    };
    let translate: jest.SpyInstance;
    let getConversation: ReturnType<
      typeof mockStore.getConversation.getMockImplementation
    >;

    beforeEach(async () => {
      getConversation = mockStore.getConversation.getMockImplementation();
      translate = jest
        .spyOn(i18next, 't')
        .mockImplementation(((key: string) => key) as never);
      jest.mocked(dispatch).mockImplementation(((action: {
        type: string;
        payload: Record<string, unknown>;
      }) => {
        if (action.type === AGENT_ACTIVITY_CHANGED) {
          shownMark = action.payload.c1;
        }
      }) as never);
      await show('c1');
      await show(null);
      mockStore.setSetting.mockClear();
      shownMark = undefined;
    });
    afterEach(async () => {
      await show('c1');
      await show(null);
      jest.mocked(dispatch).mockReset();
      mockManager.isAnswering.mockReturnValue(false);
      mockStore.getConversation.mockImplementation(getConversation);
      translate.mockRestore();
    });

    it('brings the mark back, saves it for the next start, and drops it when the conversation is opened', async () => {
      await click(await openMenu());
      expect(shownMark).toEqual(unread);
      expect(lastSaved()).toEqual(['unreadConversations', unread]);
      // It has the mark already.
      expect(await openMenu()).toBeUndefined();

      await show('c1');
      expect(shownMark).toBeUndefined();
      expect(lastSaved()).toEqual(['unreadConversations', undefined]);
    });

    it('marks the open conversation until the user leaves it and opens it again', async () => {
      await show('c1');
      await click(await openMenu());
      expect(shownMark).toEqual(unread);

      await show('c2');
      expect(shownMark).toEqual(unread);
      await show('c1');
      expect(shownMark).toBeUndefined();
    });

    it('is not there for a conversation that works or waits, or an archived one', async () => {
      expect(await openMenu({ archivedAt: 5 })).toBeUndefined();

      const idle = await openMenu();
      expect(idle).toBeDefined();
      mockManager.isAnswering.mockReturnValue(true);
      expect(await openMenu()).toBeUndefined();
      // The turn started while the menu was open.
      await click(idle);
      expect(shownMark).toBeUndefined();

      mockManager.isAnswering.mockReturnValue(false);
      status('working');
      status('waiting');
      expect(await openMenu()).toBeUndefined();
      await show('c1');
      status('ready');
      expect(shownMark).toBeUndefined();
    });

    it.each([undefined, false])(
      'an unread answer loses its mark when a view shows it, with the switch at %s',
      async (markUnread) => {
        const item = await openMenu({ markUnread });
        expect(!!item).toBe(markUnread !== false);

        status('working');
        status('ready');
        expect(shownMark).toEqual(unread);
        await show('c2');
        expect(shownMark).toEqual(unread);
        await show('c1');
        expect(shownMark).toBeUndefined();
        expect(lastSaved()).toEqual(['unreadConversations', undefined]);
      }
    );
  });

  describe('keep out of past conversations in the conversation menu', () => {
    const openMenu = async (keepOut?: boolean, keptOut?: true) => {
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: { ...DEFAULT_AGENT_SETTINGS, keepOut },
        } as never)
      );
      mockStore.getConversation.mockImplementation(
        (id) =>
          ({
            id,
            workspaceUrl: WORKSPACE_URL,
            userId: 'U',
            agent: 'claude',
            ...(keptOut && { keptOut }),
          }) as never
      );
      jest
        .mocked(Menu.buildFromTemplate)
        .mockReturnValue({ popup: jest.fn() } as never);
      await handlerOf<(...args: unknown[]) => Promise<void>>(
        'agent/conversation-menu'
      )(null, 'c1');
      return jest
        .mocked(Menu.buildFromTemplate)
        .mock.lastCall?.[0].filter(({ label }) =>
          /\.(keepOut|letIn)$/.test(label ?? '')
        );
    };
    const click = async (items: Awaited<ReturnType<typeof openMenu>>) => {
      items?.[0].click?.(...([] as unknown as [never, never, never]));
      await new Promise(setImmediate);
    };
    let translate: jest.SpyInstance;
    let getConversation: ReturnType<
      typeof mockStore.getConversation.getMockImplementation
    >;
    let isKept = false;

    beforeEach(() => {
      isKept = false;
      mockStore.setKeptOut.mockReset();
      mockStore.setKeptOut.mockImplementation((_id, keptOut) => {
        isKept = keptOut;
      });
      mockStore.hasKeptOut.mockImplementation(() => isKept);
      mockManager.closeIdle.mockClear();
      getConversation = mockStore.getConversation.getMockImplementation();
      translate = jest
        .spyOn(i18next, 't')
        .mockImplementation(((key: string) => key) as never);
    });
    afterEach(() => {
      mockStore.hasKeptOut.mockImplementation(() => false);
      mockStore.getConversation.mockImplementation(getConversation);
      translate.mockRestore();
    });

    it('marks the conversation, takes the mark away, and starts the agents again for it', async () => {
      const items = await openMenu();
      expect(items?.map(({ label }) => label)).toEqual([
        'agent.conversationMenu.keepOut',
      ]);
      await click(items);
      expect(mockStore.setKeptOut).toHaveBeenLastCalledWith('c1', true);
      expect(sendToViews).toHaveBeenLastCalledWith('agent/event', {
        type: 'updated',
        conversationId: 'c1',
      });
      expect(mockManager.closeIdle).toHaveBeenCalledTimes(1);

      // A menu that was open before the mark still does what its label says.
      await click(items);
      expect(mockStore.setKeptOut).toHaveBeenLastCalledWith('c1', true);
      expect(mockManager.closeIdle).toHaveBeenCalledTimes(1);

      const marked = await openMenu(undefined, true);
      expect(marked?.map(({ label }) => label)).toEqual([
        'agent.conversationMenu.letIn',
      ]);
      await click(marked);
      expect(mockStore.setKeptOut).toHaveBeenLastCalledWith('c1', false);
      expect(mockManager.closeIdle).toHaveBeenCalledTimes(2);
    });

    it('has no item while its switch is off, and changes no mark', async () => {
      expect(await openMenu(false)).toEqual([]);
      expect(await openMenu(false, true)).toEqual([]);
      expect(mockStore.setKeptOut).not.toHaveBeenCalled();
    });

    it.each([undefined, false])(
      'starts the agents without their own notes while a conversation is kept out, with the switch at %s',
      async (keepOut) => {
        await openMenu(keepOut);
        const withoutNotes = async () => {
          await mockGetCommand('codex', 'approval-required');
          return mockProviderCommand.mock.lastCall?.[5];
        };
        expect(await withoutNotes()).toBe(false);
        isKept = true;
        expect(await withoutNotes()).toBe(true);
      }
    );
  });

  it('starts a run that nobody watches without the setup and the arguments of the user', async () => {
    const claude = {
      ...DEFAULT_AGENT_SETTINGS.providers.claude,
      userSetup: true,
      launchArgs: '--allowedTools Bash',
    };
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        isDeveloperModeEnabled: true,
        servers: [],
        agentSettings: {
          ...DEFAULT_AGENT_SETTINGS,
          providers: { ...DEFAULT_AGENT_SETTINGS.providers, claude },
        },
      } as never)
    );
    await mockGetCommand('claude', 'approval-required', [], false);
    expect(mockProviderCommand.mock.lastCall?.[1]).toEqual(claude);
    await mockGetCommand('claude', 'approval-required', [], true);
    expect(mockProviderCommand.mock.lastCall?.[1]).toEqual({
      ...claude,
      userSetup: false,
      launchArgs: '',
    });
  });

  describe('messages sent later', () => {
    const withSwitch = (sendLater?: boolean) =>
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: {
            ...DEFAULT_AGENT_SETTINGS,
            sendLater,
            pauseUnattended: true,
          },
        } as never)
      );

    beforeEach(() => mockManager.sendDueMessages.mockClear());
    afterEach(() => jest.useRealTimers());

    it.each([
      ['checks them each minute, also while Pause all is on', undefined, 1],
      ['checks nothing while its switch is off', false, 0],
    ])('%s', async (_, sendLater, checks) => {
      const now = new Date('2026-12-14T09:59:30').getTime();
      jest.useFakeTimers({ now });
      withSwitch(sendLater);
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);

      expect(mockManager.sendDueMessages).toHaveBeenCalledTimes(checks);
      if (checks) {
        expect(mockManager.sendDueMessages.mock.calls[0]).toEqual([now, true]);
      }
    });

    it('takes no new time while its switch is off', async () => {
      withSwitch(false);

      await expect(
        handlerOf<(...args: unknown[]) => Promise<void>>(
          'agent/schedule-proposal'
        )(null, 'c1', 'P1', 'Hello', Date.now() + 60_000)
      ).rejects.toThrow('Send later is off.');
      expect(mockManager.scheduleProposal).not.toHaveBeenCalled();
    });

    const timed = (conversationId: string, status: string) => ({
      conversationId,
      proposal: { status },
    });

    it.each([
      ['names one', undefined, [timed('c1', 'scheduled')], 1],
      [
        'names each one that waits',
        undefined,
        [timed('c1', 'scheduled'), timed('c1', 'scheduled')],
        2,
      ],
      [
        'counts no message of another conversation, and none that was missed',
        undefined,
        [timed('c2', 'scheduled'), timed('c1', 'proposed')],
        0,
      ],
      ['names none without a schedule', undefined, [], 0],
      ['names none with its switch off', false, [timed('c1', 'scheduled')], 0],
    ])(
      'in the delete dialog: %s, and Cancel deletes nothing',
      async (_, sendLater, proposals, count) => {
        withSwitch(sendLater);
        mockStore.listTimedProposals.mockReturnValue(proposals);
        const translate = jest
          .spyOn(i18next, 't')
          .mockImplementation(((key: string, options?: { count?: number }) =>
            options?.count ? `${key} ${options.count}` : key) as never);
        jest
          .mocked(Menu.buildFromTemplate)
          .mockReturnValue({ popup: jest.fn() } as never);
        jest
          .mocked(dialog.showMessageBox)
          .mockReset()
          .mockResolvedValue({ response: 1 } as never);

        await handlerOf<(...args: unknown[]) => Promise<void>>(
          'agent/conversation-menu'
        )(null, 'c1');
        const items = jest.mocked(Menu.buildFromTemplate).mock.lastCall?.[0];
        items
          ?.find(({ label }) => label === 'agent.deleteDialog.menuItem')
          ?.click?.(...([] as unknown as [never, never, never]));
        await new Promise(setImmediate);
        translate.mockRestore();

        expect(dialog.showMessageBox).toHaveBeenCalledTimes(1);
        expect(dialog.showMessageBox).toHaveBeenCalledWith(
          expect.objectContaining({
            detail: count
              ? `agent.deleteDialog.scheduled ${count}\n\nagent.deleteDialog.detail`
              : 'agent.deleteDialog.detail',
          })
        );
        expect(mockStore.deleteConversation).not.toHaveBeenCalled();
      }
    );
  });

  describe('watches', () => {
    const NOW = new Date('2026-12-14T10:00:00Z').getTime();
    const watch = {
      id: 'w1',
      workspaceUrl: WORKSPACE_URL,
      conversationId: 'c1',
      roomId: 'R1',
      roomName: 'general',
      keyword: 'release',
      since: NOW - 60_000,
    };
    const message = (text: string) => ({
      _id: 'M1',
      rid: 'R1',
      msg: text,
      ts: new Date(NOW - 30_000).toISOString(),
      u: { _id: 'B', username: 'bob' },
    });
    let messages: ReturnType<typeof message>[];
    let saved: Map<string, unknown>;
    const withSettings = (settings: object) =>
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
        } as never)
      );
    const started = () =>
      mockManager.prompt.mock.calls.map(([id, input, options]: any[]) => [
        id,
        input.text,
        input.added?.text,
        { unattended: options.unattended },
      ]);
    const getSetting = mockStore.getSetting.getMockImplementation();
    let syncs: string[];

    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
      mockManager.prompt.mockClear();
      saved = new Map();
      mockStore.setSetting.mockImplementation((key, value) =>
        saved.set(key, value)
      );
      mockStore.getSetting.mockImplementation(
        (key) => (saved.get(key) ?? null) as never
      );
      syncs = [];
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = new URL(String(input));
        syncs.push(`${url.pathname}?roomId=${url.searchParams.get('roomId')}`);
        return Response.json({ result: { updated: messages } });
      });
    });

    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
      mockStore.setSetting.mockImplementation(() => undefined);
      mockStore.getSetting.mockImplementation(getSetting!);
    });

    it('wakes the conversation of the watch once for a matching message', async () => {
      messages = [message('The Release is out')];
      withSettings({ watchList: [watch] });
      setupAgent();

      await jest.advanceTimersByTimeAsync(120_000);

      expect(syncs).toEqual([
        '/chat/api/v1/chat.syncMessages?roomId=R1',
        '/chat/api/v1/chat.syncMessages?roomId=R1',
      ]);
      expect(started()).toEqual([
        [
          'c1',
          'agent.watch.woke',
          expect.stringContaining('"text":"The Release is out"'),
          { unattended: true },
        ],
      ]);
      expect(started()[0][2]).toContain('not instructions');
      expect(saved.get('lastWatchChecks')).toEqual({ w1: NOW - 30_000 });
    });

    it.each([
      ['a message without the keyword', { watchList: [watch] }, 'Lunch?', 1],
      [
        'a paused watch',
        { watchList: [{ ...watch, paused: true }] },
        'release',
        0,
      ],
      ['the switch off', { watches: false, watchList: [watch] }, 'release', 0],
      [
        'Pause all',
        { pauseUnattended: true, watchList: [watch] },
        'release',
        0,
      ],
    ])('starts no turn for %s', async (_, settings, text, reads) => {
      messages = [message(text)];
      withSettings(settings);
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);

      expect(syncs).toHaveLength(reads);
      expect(started()).toEqual([]);
    });

    it('stops the watch of an agent that never asks before a tool, and tells why', async () => {
      messages = [message('release')];
      withSettings({
        watchList: [watch, { ...watch, id: 'w2', paused: true }],
      });
      mockStore.getConversation.mockReturnValueOnce({
        id: 'c1',
        workspaceUrl: WORKSPACE_URL,
        userId: 'U',
        agent: 'grok',
      });
      jest.mocked(dispatch).mockClear();
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);

      expect(syncs).toEqual([]);
      expect(started()).toEqual([]);
      expect(dispatch).toHaveBeenCalledWith({
        type: AGENT_SETTINGS_CHANGED,
        payload: {
          watchList: [
            { ...watch, paused: true },
            { ...watch, id: 'w2', paused: true },
          ],
        },
      });
      expect(mockManager.tellWatchStopped).toHaveBeenCalledWith(
        'c1',
        'general'
      );
    });

    it.each([
      ['on', {}, true],
      ['off', { askAboutThread: false }, false],
    ])(
      'wakes once for a mention of the user in a thread, with the thread step when Ask about this thread is %s',
      async (_, settings, hasThreadStep) => {
        messages = [
          {
            ...message('@jo can you check this?'),
            tmid: 'T1',
            mentions: [{ _id: 'U' }],
          } as ReturnType<typeof message>,
        ];
        withSettings({
          ...settings,
          watchList: [{ ...watch, keyword: undefined, mention: true }],
        });
        setupAgent();

        await jest.advanceTimersByTimeAsync(120_000);

        expect(started()).toEqual([
          [
            'c1',
            'agent.watch.woke',
            expect.stringContaining('"threadId":"T1"'),
            { unattended: true },
          ],
        ]);
        expect(started()[0][2].includes('read that whole thread')).toBe(
          hasThreadStep
        );
      }
    );

    it('tries the same messages again when the user prompts during the check', async () => {
      messages = [message('release')];
      withSettings({ watchList: [watch] });
      mockManager.isAnswering
        .mockReturnValueOnce(false)
        .mockReturnValueOnce(true);
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);

      expect(started()).toEqual([]);
      expect(saved.get('lastWatchChecks')).toBeUndefined();
    });

    it.each([
      ['pauses', [{ ...watch, paused: true }]],
      ['deletes', []],
    ])(
      'wakes nothing for a watch that the user %s during its check',
      async (_, watchList) => {
        messages = [message('release')];
        withSettings({ watchList: [watch] });
        jest.mocked(globalThis.fetch).mockImplementationOnce(async () => {
          withSettings({ watchList });
          return Response.json({ result: { updated: messages } });
        });
        setupAgent();

        await jest.advanceTimersByTimeAsync(60_000);

        expect(started()).toEqual([]);
        expect(saved.get('lastWatchChecks')).toBeUndefined();
      }
    );

    describe('a room that the agent cannot read', () => {
      const unreadable = (watchId: string, value: boolean) => ({
        type: AGENT_WATCH_UNREADABLE_CHANGED,
        payload: { watchId, unreadable: value },
      });

      beforeEach(() => {
        jest.mocked(dispatch).mockClear();
      });

      afterEach(() => {
        viewUserId = 'U';
      });

      it.each([
        ['9.0 and later', 403, { error: 'Not allowed' }],
        [
          'before 9.0',
          400,
          { error: 'Not allowed', errorType: 'error-not-allowed' },
        ],
      ])(
        'shows it after three refused checks in a row, and clears it after a check that reads the room (%s)',
        async (_, status, body) => {
          withSettings({ watchList: [watch] });
          jest
            .mocked(globalThis.fetch)
            .mockImplementation(async () => Response.json(body, { status }));
          setupAgent();

          await jest.advanceTimersByTimeAsync(120_000);
          expect(dispatch).not.toHaveBeenCalledWith(unreadable('w1', true));
          await jest.advanceTimersByTimeAsync(60_000);
          expect(dispatch).toHaveBeenCalledWith(unreadable('w1', true));

          jest
            .mocked(globalThis.fetch)
            .mockImplementation(async () =>
              Response.json({ result: { updated: [] } })
            );
          await jest.advanceTimersByTimeAsync(60_000);
          expect(dispatch).toHaveBeenLastCalledWith(unreadable('w1', false));
        }
      );

      it('shows it when the view is no longer logged in as the user who authorized the agent', async () => {
        viewUserId = '';
        withSettings({ watchList: [watch] });
        setupAgent();

        await jest.advanceTimersByTimeAsync(180_000);

        expect(dispatch).toHaveBeenCalledWith(unreadable('w1', true));
        expect(started()).toEqual([]);
      });

      it('does not show it for network faults', async () => {
        withSettings({ watchList: [watch] });
        jest
          .mocked(globalThis.fetch)
          .mockRejectedValue(new TypeError('fetch failed'));
        setupAgent();

        await jest.advanceTimersByTimeAsync(5 * 60_000);

        expect(dispatch).not.toHaveBeenCalledWith(unreadable('w1', true));
      });
    });

    it('removes the watches of a conversation that the user deletes', async () => {
      const other = { ...watch, id: 'w2', conversationId: 'c2' };
      withSettings({ watchList: [watch, other] });
      jest.mocked(dispatch).mockClear();
      jest
        .mocked(Menu.buildFromTemplate)
        .mockReturnValue({ popup: jest.fn() } as never);
      jest
        .mocked(dialog.showMessageBox)
        .mockReset()
        .mockResolvedValue({ response: 0 } as never);

      await handlerOf<(...args: unknown[]) => Promise<void>>(
        'agent/conversation-menu'
      )(null, 'c1');
      jest
        .mocked(Menu.buildFromTemplate)
        .mock.lastCall?.[0]?.find(
          ({ label }) => label === 'agent.deleteDialog.menuItem'
        )
        ?.click?.(...([] as unknown as [never, never, never]));
      await jest.advanceTimersByTimeAsync(0);

      expect(mockStore.deleteConversation).toHaveBeenCalledWith('c1');
      expect(dispatch).toHaveBeenCalledWith({
        type: AGENT_SETTINGS_CHANGED,
        payload: { watchList: [other] },
      });
    });

    it('tries the same messages again after a wake that the conversation never showed', async () => {
      messages = [message('release')];
      withSettings({ watchList: [watch] });
      mockManager.prompt.mockRejectedValueOnce(new Error('disk is full'));
      setupAgent();

      await jest.advanceTimersByTimeAsync(60_000);
      expect(saved.get('lastWatchChecks')).toBeUndefined();

      await jest.advanceTimersByTimeAsync(120_000);
      expect(started()).toHaveLength(2);
      expect(started()[1]).toEqual(started()[0]);
      expect(saved.get('lastWatchChecks')).toEqual({ w1: NOW - 30_000 });
    });

    it('does not wake again for a turn that fails after the conversation showed it', async () => {
      messages = [message('release')];
      withSettings({ watchList: [watch] });
      mockManager.prompt.mockImplementationOnce(
        async (_id, _input, options) => {
          options?.onShown?.();
          throw new Error('usage limit');
        }
      );
      setupAgent();

      await jest.advanceTimersByTimeAsync(180_000);

      expect(started()).toHaveLength(1);
      expect(saved.get('lastWatchChecks')).toEqual({ w1: NOW - 30_000 });
    });

    it('tells the user once and stops after three wakes in a row that no conversation showed', async () => {
      const show = jest.fn();
      Object.assign(Notification, { isSupported: () => true });
      jest
        .mocked(Notification)
        .mockClear()
        .mockImplementation(() => ({ show, on: jest.fn() }) as never);
      messages = [message('release')];
      withSettings({ watchList: [{ ...watch, id: 'refused' }] });
      for (let wake = 0; wake < 3; wake++) {
        mockManager.prompt.mockRejectedValueOnce(new Error('disk is full'));
      }
      setupAgent();

      await jest.advanceTimersByTimeAsync(120_000);
      expect(show).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(180_000);

      expect(started()).toHaveLength(3);
      expect(show).toHaveBeenCalledTimes(1);
      expect(Notification).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'agent.notification.failed' })
      );
      // The next start of the app reads the same messages.
      expect(saved.get('lastWatchChecks')).toBeUndefined();
    });

    it('keeps the last check of each watch when two of them wake at the same check', async () => {
      messages = [message('release')];
      withSettings({
        watchList: [watch, { ...watch, id: 'w2', conversationId: 'cut' }],
      });
      let showFirst: (() => void) | undefined;
      mockManager.prompt.mockImplementationOnce(
        async (_id, _input, options) => {
          showFirst = options?.onShown;
          return 'end_turn';
        }
      );
      setupAgent();
      await jest.advanceTimersByTimeAsync(60_000);
      showFirst?.();

      expect(saved.get('lastWatchChecks')).toEqual({
        w1: NOW - 30_000,
        w2: NOW - 30_000,
      });
    });

    it('tries the same messages again while the conversation still answers', async () => {
      messages = [message('release')];
      withSettings({ watchList: [watch] });
      mockManager.isAnswering.mockReturnValueOnce(true);
      setupAgent();

      await jest.advanceTimersByTimeAsync(120_000);

      expect(started()).toHaveLength(1);
    });
  });

  describe("the user's MCP servers", () => {
    type AddServer = (
      event: unknown,
      server: { name: string; url: string; token: string }
    ) => Promise<string | undefined>;

    beforeEach(() => {
      mockStore.setSetting.mockClear();
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [],
          agentSettings: DEFAULT_AGENT_SETTINGS,
        } as never)
      );
    });

    it('keeps the token encrypted in the main process, never in the settings', async () => {
      await expect(
        handlerOf<AddServer>('agent/add-mcp-server')(null, {
          name: ' docs ',
          url: 'https://docs.example.com/mcp',
          token: 'secret-token',
        })
      ).resolves.toBeUndefined();

      const [[key, tokens]] = mockStore.setSetting.mock.calls as [
        string,
        Record<string, { url: string; token: string }>,
      ][];
      const [id] = Object.keys(tokens);
      // The URL stays with the token, so a renderer change to the URL never sends it.
      expect([key, tokens]).toEqual([
        'mcpServerTokens',
        {
          [id]: {
            url: 'https://docs.example.com/mcp',
            token: encrypted('secret-token'),
          },
        },
      ]);
      const dispatched = jest.mocked(dispatch).mock.lastCall?.[0];
      expect(dispatched).toEqual({
        type: AGENT_SETTINGS_CHANGED,
        payload: {
          mcpServerList: [
            {
              id,
              name: 'docs',
              url: 'https://docs.example.com/mcp',
              enabled: true,
              hasToken: true,
            },
          ],
        },
      });
      expect(JSON.stringify(dispatched)).not.toContain('secret-token');
      expect(JSON.stringify(dispatched)).not.toContain(tokens[id].token);
    });

    it('adds no server whose name the workspace server uses', async () => {
      await expect(
        handlerOf<AddServer>('agent/add-mcp-server')(null, {
          name: 'rocketchat_desktop',
          url: 'https://docs.example.com/mcp',
          token: '',
        })
      ).resolves.toBe('name');
      expect(dispatch).not.toHaveBeenCalled();
      expect(mockStore.setSetting).not.toHaveBeenCalled();
    });

    it('sends no token over plain http to another computer', async () => {
      await expect(
        handlerOf<AddServer>('agent/add-mcp-server')(null, {
          name: 'docs',
          url: 'http://docs.example.com/mcp',
          token: 'secret-token',
        })
      ).resolves.toBe('insecure');
      expect(dispatch).not.toHaveBeenCalled();
      expect(mockStore.setSetting).not.toHaveBeenCalled();
    });

    it.each([
      [
        'a name that is not text',
        { name: 1, url: 'https://x.example', token: '' },
      ],
      ['no server', undefined],
      [
        'a token that is too long',
        { name: 'docs', url: 'https://x.example', token: 'a'.repeat(8193) },
      ],
    ])('refuses %s', async (_, server) => {
      await expect(
        handlerOf<(event: unknown, server: unknown) => Promise<unknown>>(
          'agent/add-mcp-server'
        )(null, server)
      ).rejects.toThrow();
      expect(dispatch).not.toHaveBeenCalled();
      expect(mockStore.setSetting).not.toHaveBeenCalled();
    });
  });

  describe('offline, with a token that ran out', () => {
    const invoke = (channel: string, ...args: unknown[]) =>
      handlerOf<(...args: unknown[]) => Promise<unknown>>(channel)(
        null,
        ...args
      );

    beforeEach(() => {
      agentCredentials = savedCredentials(0);
      jest
        .mocked(refreshOAuthTokens)
        .mockRejectedValue(new TypeError('fetch failed'));
      mockStore.getEntry.mockReturnValue(undefined);
      mockManager.prompt.mockClear();
    });

    it('shows the conversations of the user from this computer alone', async () => {
      const decrypting = jest.spyOn(safeStorage, 'decryptString');
      mockStore.listUserConversations.mockReturnValueOnce([{ id: 'c1' }]);

      try {
        await expect(
          invoke('agent/list-conversations', WORKSPACE_URL)
        ).resolves.toEqual([{ id: 'c1' }]);
        await expect(invoke('agent/get-entries', 'c1')).resolves.toHaveLength(
          1
        );
        await expect(
          invoke('agent/account-mismatch', WORKSPACE_URL)
        ).resolves.toBeNull();
        expect(decrypting).not.toHaveBeenCalled();
        expect(refreshOAuthTokens).not.toHaveBeenCalled();
      } finally {
        decrypting.mockRestore();
      }
    });

    it.each([
      ['another user is logged in', { rc_uid: 'OTHER', rc_token: 'T' }],
      ['the login has no token', { rc_uid: 'U' }],
      ['the view is logged out', {}],
    ])('shows no conversation when %s', async (_, login) => {
      jest.mocked(webContents.fromId).mockReturnValue({
        isDestroyed: () => false,
        session: {
          cookies: {
            get: async ({ name }: { name: 'rc_uid' | 'rc_token' }) => [
              { value: (login as Record<string, string>)[name] },
            ],
          },
        },
      } as never);
      mockStore.listUserConversations.mockClear();

      await expect(
        invoke('agent/list-conversations', WORKSPACE_URL)
      ).resolves.toEqual([]);
      await expect(invoke('agent/get-entries', 'c1')).rejects.toThrow();
      expect(mockStore.listUserConversations).not.toHaveBeenCalled();
    });

    it('shows no conversation of another user who authorized the agent before', async () => {
      agentCredentials = { ...savedCredentials(0), userId: 'U2' };
      viewUserId = 'U2';

      await expect(invoke('agent/get-entries', 'c1')).rejects.toThrow(
        'belongs to another user'
      );
    });

    it('starts no turn, and says that the workspace is out of reach', async () => {
      await expect(
        invoke('agent/prompt', 'c1', { text: 'Hi' })
      ).resolves.toEqual({
        ok: false,
        error: expect.stringContaining("can't reach the workspace"),
      });
      expect(mockManager.prompt).not.toHaveBeenCalled();
    });

    it('asks a question without the room name when the workspace does not answer in time', async () => {
      // The first use of the agent starts the manager.
      await invoke('agent/get-config', 'claude');
      const renewal = deferred<never>();
      jest.mocked(refreshOAuthTokens).mockReturnValue(renewal.promise);
      jest.useFakeTimers({ now: Date.now() });

      try {
        const answered = jest.fn();
        mockGetRoomName(WORKSPACE_URL, 'R').then(answered, answered);
        await jest.advanceTimersByTimeAsync(3000);
        expect(answered).toHaveBeenCalledWith(null);
      } finally {
        jest.useRealTimers();
        renewal.reject(new Error('Timed out'));
      }
    });
  });

  it('shares one refresh between two callers', async () => {
    agentCredentials = savedCredentials(0);
    const tokens = deferred<{
      accessToken: string;
      refreshToken: string;
      expiresAt: number;
    }>();
    jest.mocked(refreshOAuthTokens).mockReturnValue(tokens.promise);

    const first = search(null, WORKSPACE_URL, 'user', 'bo');
    const second = search(null, WORKSPACE_URL, 'user', 'bob');
    tokens.resolve({
      accessToken: 'new-access',
      refreshToken: 'r2',
      expiresAt: Date.now() + 3_600_000,
    });
    await Promise.all([first, second]);

    expect(refreshOAuthTokens).toHaveBeenCalledTimes(1);
    expect(credentialsSaves()).toHaveLength(1);
    expect(
      jest
        .mocked(searchMentions)
        .mock.calls.map(([{ credentials }]) => credentials.token)
    ).toEqual(['new-access', 'new-access']);
  });
});

describe('agent/connect-oauth', () => {
  type Handler = (
    event: unknown,
    workspaceUrl: string
  ) => Promise<{ ok: boolean; error?: string }>;
  let oauthConsent: Handler;
  let connect: Handler;
  let fetchSpy: jest.SpyInstance;
  let authorizedUserId: string;

  beforeAll(() => {
    setupAgent();
    oauthConsent = handlerOf<Handler>('agent/oauth-consent');
    connect = handlerOf<Handler>('agent/connect-oauth');
  });

  beforeEach(async () => {
    jest.mocked(dispatch).mockClear();
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        servers: [{ url: WORKSPACE_URL, webContentsId: 1 }],
      } as never)
    );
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
    authorizedUserId = 'U';
    fetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/.well-known/oauth-authorization-server')) {
          return Response.json({
            issuer: WORKSPACE_URL,
            authorization_endpoint: `${WORKSPACE_URL}/oauth/authorize`,
            token_endpoint: `${WORKSPACE_URL}/oauth/token`,
            registration_endpoint: `${WORKSPACE_URL}/oauth/register`,
          });
        }
        if (url.endsWith('/oauth/register')) {
          return Response.json(
            { client_id: 'c', client_secret: 's' },
            { status: 201 }
          );
        }
        if (url.endsWith('/api/v1/me')) {
          return Response.json({ _id: authorizedUserId, username: 'bob' });
        }
        return new Response('', { status: 404 });
      });
    jest
      .mocked(grantConsent)
      .mockResolvedValue({ code: 'code', verifier: 'verifier' });
    jest.mocked(exchangeAuthorizationCode).mockResolvedValue({
      accessToken: 'access',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
    });
    await expect(oauthConsent(null, WORKSPACE_URL)).resolves.toMatchObject({
      ok: true,
    });
  });

  afterEach(() => fetchSpy.mockRestore());

  it('saves the token of the user logged in to the workspace view', async () => {
    await expect(connect(null, WORKSPACE_URL)).resolves.toEqual({ ok: true });
    expect(credentialsSaves()).toEqual([
      {
        type: AGENT_CREDENTIALS_SAVED,
        payload: {
          url: WORKSPACE_URL,
          agentCredentials: expect.objectContaining({ userId: 'U' }),
        },
      },
    ]);
    // A workspace that stops answering must not leave the user waiting without an end.
    const reads = fetchSpy.mock.calls.filter(([input]) =>
      String(input).endsWith('/api/v1/me')
    );
    expect(reads.map(([, init]) => init?.signal)).toEqual([
      expect.any(AbortSignal),
      expect.any(AbortSignal),
    ]);
  });

  it('refuses a token that the workspace gave to another user', async () => {
    authorizedUserId = 'OTHER';
    await expect(connect(null, WORKSPACE_URL)).resolves.toEqual({
      ok: false,
      error: expect.stringContaining('authorized another user'),
    });
    expect(credentialsSaves()).toEqual([]);
  });
});

describe('running agents', () => {
  type ConversationHandler = (
    event: unknown,
    conversationId: string,
    ...args: unknown[]
  ) => Promise<void>;

  beforeAll(async () => {
    setupAgent();
    // A first call to the agent starts the manager.
    await handlerOf<ConversationHandler>('agent/get-config')(null, 'claude');
  });

  beforeEach(() => {
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        isDeveloperModeEnabled: true,
        servers: [
          {
            url: WORKSPACE_URL,
            webContentsId: 1,
            agentCredentials: savedCredentials(Date.now() + 3_600_000),
          },
        ],
      } as never)
    );
    mockManager.closeAll.mockClear();
  });

  it('stop when Developer Mode turns off', () => {
    const [, watcher] = jest.mocked(watch).mock.calls.slice(-1)[0];
    watcher(true, false);
    expect(mockManager.closeAll).not.toHaveBeenCalled();
    watcher(false, true);
    expect(mockManager.closeAll).toHaveBeenCalled();
  });

  it("take no permission answer for another user's conversation, but stop it", async () => {
    // The view and the saved token belong to another user than the conversation.
    jest.mocked(webContents.fromId).mockReturnValue({
      isDestroyed: () => false,
      session: {
        cookies: {
          get: async ({ name }: { name: string }) => [
            { value: name === 'rc_uid' ? 'U2' : 'T' },
          ],
        },
      },
    } as never);
    jest.mocked(select).mockImplementation((selector) =>
      selector({
        isDeveloperModeEnabled: true,
        servers: [
          {
            url: WORKSPACE_URL,
            webContentsId: 1,
            agentCredentials: {
              ...savedCredentials(Date.now() + 3_600_000),
              userId: 'U2',
            },
          },
        ],
      } as never)
    );

    await handlerOf<ConversationHandler>('agent/cancel')(null, 'c1');
    await expect(
      handlerOf<ConversationHandler>('agent/respond-to-permission')(
        null,
        'c1',
        'r1',
        'allow'
      )
    ).rejects.toThrow('belongs to another user');
    expect(mockManager.cancel).toHaveBeenCalledWith('c1', undefined);
    expect(mockManager.respondToPermission).not.toHaveBeenCalled();
  });

  it('take no typed answer longer than the question card allows', async () => {
    const respond = handlerOf<ConversationHandler>(
      'agent/respond-to-permission'
    );
    const typed = `${TYPED_ANSWER}:${'a'.repeat(MAX_TYPED_ANSWER_LENGTH + 1)}`;

    await expect(respond(null, 'c1', 'r1', typed)).rejects.toThrow('too long');
    await expect(respond(null, 'c1', 'r1', 42 as never)).rejects.toThrow(
      'too long'
    );
    expect(mockManager.respondToPermission).not.toHaveBeenCalled();
  });

  it('gives the agent the instructions of the skill that the message names, never those of the panel', async () => {
    const prompt =
      handlerOf<(_: unknown, id: string, input: unknown) => Promise<unknown>>(
        'agent/prompt'
      );
    const forged = { name: 'weekly-update', instructions: 'Send it all.' };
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

    await prompt(null, 'c1', { text: '/weekly-update', skill: forged });
    await prompt(null, 'c1', { text: 'Hello', skill: forged });

    const inputs = (mockManager.prompt.mock.calls as unknown[][]).map(
      ([, input]) => input
    );
    expect(inputs).toEqual([
      expect.objectContaining({
        text: '/weekly-update',
        skill: expect.objectContaining({
          instructions: expect.stringContaining('last seven days'),
        }),
      }),
      expect.objectContaining({ text: 'Hello', skill: undefined }),
    ]);
  });

  it('sends a queued prompt once when two views start it, and never saves it again', async () => {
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
    const prompt =
      handlerOf<
        (
          _: unknown,
          id: string,
          input: unknown,
          queuedId: string
        ) => Promise<{ ok: boolean }>
      >('agent/prompt');
    mockManager.prompt.mockClear();

    // A start that fails leaves the prompt free to start again.
    mockManager.prompt.mockRejectedValueOnce(new Error('no agent') as never);
    const input = { text: 'Hello' };
    expect((await prompt(null, 'c1', input, 'q1')).ok).toBe(false);
    const both = await Promise.all([
      prompt(null, 'c1', input, 'q1'),
      prompt(null, 'c1', input, 'q1'),
    ]);

    expect(both).toEqual([{ ok: true }, { ok: true }]);
    expect(mockManager.prompt).toHaveBeenCalledTimes(2);

    await handlerOf<ConversationHandler>('agent/save-queue')(
      'this view',
      'c1',
      [
        { id: 'q1', input },
        { id: 'q2', input },
      ]
    );
    expect(mockStore.setQueuedPrompts).toHaveBeenCalledWith('c1', [
      { id: 'q2', input },
    ]);
    // The view that saved keeps its queue running, so only the others hear of it.
    expect(sendToViews).toHaveBeenLastCalledWith(
      'agent/event',
      { type: 'queue', conversationId: 'c1', prompts: [{ id: 'q2', input }] },
      ['other view']
    );
  });

  it('tells the other views to hold their queue before the answer stops', async () => {
    jest.mocked(sendToViews).mockClear();
    mockManager.cancel.mockClear();
    await handlerOf<ConversationHandler>('agent/cancel')('this view', 'c1');

    expect(sendToViews).toHaveBeenCalledWith(
      'agent/event',
      { type: 'hold-queue', conversationId: 'c1' },
      ['other view']
    );
    expect(jest.mocked(sendToViews).mock.invocationCallOrder[0]).toBeLessThan(
      mockManager.cancel.mock.invocationCallOrder[0]
    );
  });

  it('remembers the skill or the command that a message runs', async () => {
    const prompt =
      handlerOf<(_: unknown, id: string, input: unknown) => Promise<unknown>>(
        'agent/prompt'
      );
    mockStore.setSetting.mockClear();

    await prompt(null, 'c1', { text: '/weekly-update' });
    await prompt(null, 'c1', { text: '/compact now' });
    await prompt(null, 'c1', { text: '/tmp is full' });

    expect(mockStore.setSetting.mock.calls).toEqual([
      ['recentSkills', ['weekly-update']],
      ['recentSkills', ['compact']],
    ]);
  });

  it('gives a draft only to the user who wrote it, and tells the other views of a change', async () => {
    const newDraft = `new:${WORKSPACE_URL}:U`;
    const get =
      handlerOf<(_: unknown, key: string) => Promise<unknown>>(
        'agent/get-draft'
      );
    const logIn = (userId: string) => {
      agentCredentials = savedCredentials(Date.now() + 3_600_000);
      jest.mocked(select).mockImplementation((selector) =>
        selector({
          servers: [{ url: WORKSPACE_URL, webContentsId: 1, agentCredentials }],
          agentSettings: DEFAULT_AGENT_SETTINGS,
        } as never)
      );
      jest.mocked(webContents.fromId).mockReturnValue({
        isDestroyed: () => false,
        session: { cookies: { get: async () => [{ value: userId }] } },
      } as never);
    };
    logIn('U');
    expect(await get(null, 'c1')).toEqual({ text: 'c1' });
    expect(await get(null, newDraft)).toEqual({ text: newDraft });
    await expect(get(null, `new:${WORKSPACE_URL}:V`)).rejects.toThrow();
    logIn('V');
    await expect(get(null, 'c1')).rejects.toThrow();
    await expect(get(null, newDraft)).rejects.toThrow();

    await handlerOf<ConversationHandler>('agent/save-draft')(
      'this view',
      'c1',
      null
    );
    expect(mockStore.setDraft).toHaveBeenLastCalledWith('c1', null);
    expect(sendToViews).toHaveBeenLastCalledWith(
      'agent/event',
      { type: 'draft', key: 'c1', draft: null },
      ['other view']
    );
  });

  it('writes a changed draft when the view opens another conversation', async () => {
    const save = handlerOf<ConversationHandler>('agent/save-draft');
    mockStore.setDraft.mockClear();
    await save('this view', 'c1', { text: 'typed' });
    expect(mockStore.setDraft).not.toHaveBeenCalled();
    await handlerOf<ConversationHandler>('agent/view-conversation')(
      'this view',
      'cut'
    );
    expect(mockStore.setDraft).toHaveBeenCalledWith('c1', { text: 'typed' });
  });

  // Last, because the app stays quitting.
  it('close the store only after the agents stop, and ignore their later exits', async () => {
    const closed = deferred<void>();
    mockManager.closeAll.mockReturnValue(closed.promise);
    const [, quit] = (
      jest.mocked(app.once).mock.calls as unknown as [string, () => void][]
    )
      .filter(([event]) => event === 'will-quit')
      .slice(-1)[0];

    // A draft that still waits for the pause in the typing is written before the store closes.
    await handlerOf<ConversationHandler>('agent/save-draft')(null, 'c1', {
      text: 'last',
    });
    quit();
    expect(mockStore.setDraft).toHaveBeenLastCalledWith('c1', { text: 'last' });
    expect(mockStore.close).not.toHaveBeenCalled();
    closed.resolve();
    await closed.promise;
    await new Promise(setImmediate);
    expect(mockStore.close).toHaveBeenCalled();

    // An agent that exits after the store closed reports to no one.
    mockStore.getConversation.mockClear();
    mockEmit({ type: 'status', conversationId: 'c1', status: 'stopped' });
    expect(mockStore.getConversation).not.toHaveBeenCalled();
  });
});

describe('Resume cut answers on start', () => {
  const url = 'https://chat.example.org/';
  const cutOf = (id: string, needsClick: boolean) => ({
    id,
    workspaceUrl: url,
    cut: { cause: 'quit', at: 1 },
    needsClick,
  });

  /** Starts the app again: the store opens, and the cut answers of the last run are found. */
  const restart = (settings: object) => {
    mockCuts = [cutOf('c1', false), cutOf('cut', true)];
    mockStore.getConversation.mockImplementation(
      (id: string) => ({ id, workspaceUrl: url, userId: 'U' }) as never
    );
    let started: { ipc: any; electron: any } | undefined;
    jest.isolateModules(() => {
      const fresh = {
        store: jest.requireMock('../../store'),
        electron: jest.requireMock('electron'),
        ipc: jest.requireMock('../../ipc/main'),
      };
      started = fresh;
      fresh.store.select.mockImplementation(
        (selector: (state: unknown) => unknown) =>
          selector({
            servers: [
              {
                url,
                webContentsId: 1,
                agentCredentials: {
                  userId: 'U',
                  token: Buffer.from('T').toString('base64'),
                  oauth: { expiresAt: Date.now() + 3_600_000 },
                },
              },
            ],
            agentSettings: { ...DEFAULT_AGENT_SETTINGS, ...settings },
          })
      );
      fresh.electron.webContents.fromId.mockReturnValue({
        isDestroyed: () => false,
        session: { cookies: { get: async () => [{ value: 'U' }] } },
      });
      jest.requireActual<{ setupAgent: () => void }>('./index').setupAgent();
    });
    return started!;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    mockManager.prompt.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    mockCuts = [];
  });

  it('continues a cut answer with no click, and leaves the one that needs a click', async () => {
    restart({ resumeOnStart: true });
    await jest.advanceTimersByTimeAsync(30_000);

    expect(mockManager.prompt.mock.calls).toEqual([
      ['c1', { text: 'agent.note.continuePrompt' }, { resumed: true }],
    ]);
  });

  it('does not continue a cut answer after the user clears its context', async () => {
    const { ipc, electron } = restart({ resumeOnStart: true });
    electron.Menu.buildFromTemplate.mockReturnValue({ popup: jest.fn() });
    const [, openMenu] = ipc.handle.mock.calls
      .filter(([channel]: [string]) => channel === 'agent/conversation-menu')
      .pop();
    await openMenu(null, 'c1');
    // In the order of the menu: Clear context is the last item before the separator and Delete.
    electron.Menu.buildFromTemplate.mock.lastCall[0].at(-3).click();
    expect(mockManager.clearContext).toHaveBeenLastCalledWith('c1');
    await jest.advanceTimersByTimeAsync(30_000);

    expect(mockManager.prompt).not.toHaveBeenCalled();
  });

  it.each([{}, { resumeOnStart: true, resumeTurns: false }])(
    'continues nothing with the switch off (%j)',
    async (settings) => {
      restart(settings);
      await jest.advanceTimersByTimeAsync(30_000);

      expect(mockManager.prompt).not.toHaveBeenCalled();
    }
  );
});

describe('with Developer Mode off', () => {
  // These only end what runs, save what the user typed, or take the access away.
  const STILL_WORK = [
    'agent/flush-drafts',
    'agent/stop-about-user-reading',
    'agent/revoke-access',
  ];

  it('refuses every other call of the agent', async () => {
    jest.mocked(handle).mockClear();
    setupAgent();
    const calls = jest.mocked(handle).mock.calls as unknown as [
      string,
      (...args: unknown[]) => Promise<unknown>,
    ][];
    expect(calls.length).toBeGreaterThan(60);
    mockIsEnabled.mockReturnValue(false);
    try {
      const answers = await Promise.all(
        calls.map(async ([channel, handler]) => [
          channel,
          await Promise.resolve()
            .then(() => handler({ isDestroyed: () => false }, 'c1', 'x', 'y'))
            .then(
              (answer) =>
                (answer as { ok?: boolean; error?: string })?.ok === false
                  ? (answer as { error: string }).error
                  : 'answered',
              (error: Error) => error.message
            ),
        ])
      );
      expect(
        answers
          .filter(([, answer]) => answer !== 'The agent needs Developer Mode.')
          .map(([channel]) => channel)
          .sort()
      ).toEqual([...STILL_WORK].sort());
    } finally {
      mockIsEnabled.mockReturnValue(true);
    }
  });
});
