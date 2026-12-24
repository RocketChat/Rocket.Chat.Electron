import type { Ref } from 'react';

import { AgentView } from '.';
import type {
  AgentConversation,
  AgentDraft,
  AgentEntry,
  AgentHandOff,
  AgentPanelEvent,
  AgentPlanStep,
  AgentProviderStatus,
  AgentSettings,
  AgentSetupProblem,
  AgentWorkspaceRefusal,
} from '../../../agent/common';
import {
  AGENT_ACTIVITY_CHANGED,
  AGENT_CREDENTIALS_SAVED,
  AGENT_SETTINGS_CHANGED,
} from '../../../agent/common';
import { handle, invoke } from '../../../ipc/renderer';
import {
  SIDE_BAR_REMOVE_SERVER_CLICKED,
  WEBVIEW_USER_LOGGED_IN,
} from '../../actions';
import {
  act,
  cleanup,
  fireEvent,
  renderWithStore,
  screen,
} from '../../test-utils';
import type * as EditPromptAction from './EditPromptAction';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(),
  handle: jest.fn(),
}));

jest.mock('./ConversationList', () => ({
  ConversationList: ({
    workspaces,
    onSelectWorkspace,
    conversations,
    onSelect,
    onNew,
  }: {
    workspaces: { url: string }[];
    onSelectWorkspace?: (url: string) => void;
    conversations: { id: string }[];
    onSelect: (id: string, term?: string) => void;
    onNew: () => void;
  }) => (
    <div>
      {workspaces.map(({ url }) => (
        <button key={url} onClick={() => onSelectWorkspace?.(url)}>
          {`workspace ${url}`}
        </button>
      ))}
      {conversations.map(({ id }) => (
        <button key={id} onClick={() => onSelect(id)}>
          {`row ${id}`}
        </button>
      ))}
      {conversations.map(({ id }) => (
        <button key={id} onClick={() => onSelect(id, 'budget')}>
          {`found ${id}`}
        </button>
      ))}
      <button onClick={onNew}>new</button>
    </div>
  ),
}));

const mockOpenModelPicker = jest.fn();
jest.mock('./Composer', () => ({
  Composer: ({
    inputRef,
    modelButtonRef,
    text,
    onTextChange,
    onSend,
    onStop,
    queued,
    queuePaused,
    onResumeQueue,
    onEditQueued,
    onSendNowQueued,
    editingQueued,
    onCancelEditQueued,
    messageTools,
    onMessageToolsChange,
    meter,
  }: {
    meter?: React.ReactNode;
    inputRef: Ref<HTMLTextAreaElement>;
    modelButtonRef: Ref<HTMLButtonElement>;
    text: string;
    onTextChange: (text: string) => void;
    onSend: () => void;
    onStop: () => void;
    queued: { id: string; input: { text: string } }[];
    queuePaused?: boolean;
    onResumeQueue?: () => void;
    onEditQueued: (id: string) => void;
    onSendNowQueued?: (id: string) => void;
    editingQueued: string | null;
    onCancelEditQueued: () => void;
    messageTools: { draft: boolean; send: boolean; actions: string[] };
    onMessageToolsChange: (tools: unknown) => void;
  }) => (
    <>
      <textarea
        ref={inputRef}
        aria-label='draft'
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
      />
      <span data-testid='composer-toolbar'>{meter}</span>
      <button onClick={onSend}>send</button>
      <button ref={modelButtonRef} onClick={() => mockOpenModelPicker()}>
        model
      </button>
      <button onClick={onStop}>stop</button>
      {queuePaused && <button onClick={onResumeQueue}>resume queue</button>}
      {queued.map(({ id, input }) => (
        <span key={id}>
          queued {input.text}
          <button onClick={() => onEditQueued(id)}>edit {input.text}</button>
          <button onClick={() => onSendNowQueued?.(id)}>
            send now {input.text}
          </button>
          {editingQueued === id && ' (editing)'}
        </span>
      ))}
      <button onClick={onCancelEditQueued}>cancel edit</button>
      <button
        onClick={() =>
          onMessageToolsChange({ ...messageTools, actions: ['membership'] })
        }
      >
        allow adding people
      </button>
      <button
        onClick={() =>
          onMessageToolsChange({ ...messageTools, draft: !messageTools.draft })
        }
      >
        allow drafts
      </button>
    </>
  ),
}));

jest.mock('./SetupGuide', () => ({
  SetupGuide: () => <div>setup guide</div>,
}));

// Memoized as the real log, so the count shows whether the view gives it stable props.
let mockLogRenders = 0;
jest.mock('./TranscriptLog', () => {
  const { memo, useContext } = jest.requireActual('react');
  const { CanEditPromptContext } =
    jest.requireActual<typeof EditPromptAction>('./EditPromptAction');
  return {
    TranscriptLog: memo(
      ({
        conversationId,
        entries,
        onEditPrompt,
        onRetry,
        onChooseModel,
        canFind,
        isShown,
        findRequest,
      }: {
        conversationId: string;
        entries: AgentEntry[];
        onEditPrompt: (entry: AgentEntry) => void;
        onRetry?: () => void;
        onChooseModel?: () => void;
        canFind: boolean;
        isShown: boolean;
        findRequest: { term: string } | null;
      }) => {
        const canEditPrompt = useContext(CanEditPromptContext);
        mockLogRenders += 1;
        return (
          <>
            <button
              disabled={!canEditPrompt}
              onClick={() => onEditPrompt(entries[entries.length - 1])}
            >
              edit
            </button>
            {onRetry && <button onClick={onRetry}>retry</button>}
            <button onClick={onChooseModel}>choose model</button>
            <div>{`transcript ${conversationId}`}</div>
            <span aria-label='find'>
              {`${canFind} ${isShown} ${findRequest?.term}`}
            </span>
            <span aria-label='rows'>
              {entries.map(({ text }) => text).join(' ')}
            </span>
          </>
        );
      }
    ),
  };
});

const A = 'https://a.example.com';
const B = 'https://b.example.com';

const conversation = (id: string, workspaceUrl: string): AgentConversation => ({
  id,
  workspaceUrl,
  title: id,
  agent: 'claude',
  runtimeMode: 'approval-required',
  messageTools: { draft: false, send: false, actions: [] },
  model: null,
  pinnedAt: null,
  archivedAt: null,
  instructions: null,
  place: null,
  preview: null,
  createdAt: 0,
  updatedAt: 0,
});

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

let lists: Record<string, ReturnType<typeof deferred<AgentConversation[]>>>;
let entryLists: Record<string, ReturnType<typeof deferred<AgentEntry[]>>>;
let creation: ReturnType<typeof deferred<AgentConversation>>;
let providerStatuses: AgentProviderStatus[];
let hasCredentials: boolean;
/** What the main process has, by key. */
let savedDrafts: Record<string, AgentDraft | null>;
let setupProblem: AgentSetupProblem | null;
let promptAnswer: () => Promise<{ ok: boolean; error?: string }>;
let workspaceRefusals: (AgentWorkspaceRefusal | null)[];

const entry = (text: string): AgentEntry => ({
  kind: 'user',
  ref: text,
  text,
  data: null,
  createdAt: 0,
});

beforeEach(() => {
  jest.clearAllMocks();
  lists = { [A]: deferred(), [B]: deferred() };
  entryLists = {};
  creation = deferred();
  providerStatuses = [];
  hasCredentials = true;
  savedDrafts = {};
  setupProblem = null;
  promptAnswer = () => Promise.resolve({ ok: true });
  workspaceRefusals = [];
  jest.mocked(handle).mockReturnValue(() => undefined);
  jest.mocked(invoke).mockImplementation(((
    channel: string,
    ...args: unknown[]
  ) => {
    switch (channel) {
      case 'agent/list-conversations':
        return lists[args[0] as string].promise;
      case 'agent/create-conversation':
        return creation.promise;
      case 'agent/has-credentials':
        return Promise.resolve(hasCredentials);
      case 'agent/workspace-access':
        return Promise.resolve(workspaceRefusals.shift() ?? null);
      case 'agent/prompt':
        return promptAnswer();
      case 'agent/check-setup':
        return Promise.resolve(setupProblem);
      case 'agent/provider-status':
        return Promise.resolve(providerStatuses);
      case 'agent/get-entries': {
        const id = args[0] as string;
        if (!entryLists[id]) entryLists[id] = deferred();
        return entryLists[id].promise;
      }
      case 'agent/get-draft':
        return Promise.resolve(savedDrafts[args[0] as string] ?? null);
      case 'agent/save-draft':
        savedDrafts[args[0] as string] = args[1] as AgentDraft | null;
        return Promise.resolve();
      case 'agent/get-queue':
        return Promise.resolve([]);
      case 'agent/get-config':
      case 'todos/list':
        return Promise.resolve([]);
      default:
        return Promise.resolve(null);
    }
  }) as typeof invoke);
});

const OAUTH = {
  refreshToken: 'r',
  expiresAt: 0,
  clientId: 'c',
  clientSecret: 's',
};

const renderView = async (hasSavedCredentialsOfA = true, isNarrow = false) => {
  const { store } = renderWithStore(
    <AgentView defaultWorkspaceUrl={A} isNarrow={isNarrow} />,
    {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            agentCredentials: hasSavedCredentialsOfA
              ? { userId: 'u1', token: 'x', oauth: OAUTH }
              : undefined,
          },
          {
            url: B,
            title: 'B',
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    }
  );
  await act(async () => undefined);
  return store;
};

const settle = (resolve: () => void) =>
  act(async () => {
    resolve();
  });

const click = (text: string) =>
  settle(() => fireEvent.click(screen.getByText(text)));

const type = (value: string) =>
  settle(() =>
    fireEvent.change(screen.getByLabelText('draft'), { target: { value } })
  );

const sendEvent = async (event: AgentPanelEvent) => {
  const calls = jest
    .mocked(handle)
    .mock.calls.filter(([channel]) => channel === 'agent/event');
  const handler = calls[calls.length - 1][1] as unknown as (
    event: AgentPanelEvent
  ) => void;
  await settle(() => handler(event));
};

describe('AgentView edit and send again', () => {
  const sent = {
    links: [`${A}/channel/general?msg=1`],
    images: ['data:image/png;base64,AQID'],
    mentions: [{ kind: 'user', id: 'a', username: 'ana.b' }],
  };

  it('puts the prompt back in the composer and sends it with all it carried', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() =>
      entryLists.a1.resolve([{ ...entry('ask @ana.b'), data: sent }])
    );

    await click('edit');
    const draft = screen.getByLabelText<HTMLTextAreaElement>('draft');
    expect(draft.value).toBe('ask @ana.b');

    await type('ask @ana.b again');
    await click('send');
    expect(invoke).toHaveBeenCalledWith('agent/prompt', 'a1', {
      ...sent,
      text: 'ask @ana.b again',
      view: undefined,
    });
  });

  it('does not replace a text the user already wrote', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() => entryLists.a1.resolve([entry('first')]));
    const edit = screen.getByText<HTMLButtonElement>('edit');
    expect(edit.disabled).toBe(false);
    await type('mine');
    expect(edit.disabled).toBe(true);
  });
});

describe('AgentView default instructions of the open room', () => {
  const LINK = `${A}/channel/general`;
  const renderInRoom = async (agentSettings: Partial<AgentSettings> = {}) => {
    const { store } = renderWithStore(<AgentView defaultWorkspaceUrl={A} />, {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            lastPath: LINK,
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    });
    act(() => {
      store.dispatch({ type: AGENT_SETTINGS_CHANGED, payload: agentSettings });
    });
    await settle(() => lists[A].resolve([conversation('a1', A)]));
  };
  const creations = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(
        ([channel]) => (channel as string) === 'agent/create-conversation'
      )
      .map((call) => call.slice(6));
  const editor = () => screen.queryByText('agent.instructions.room.title');

  it('go with a new conversation, and the editor of an open one can change them', async () => {
    await renderInRoom();
    await type('hello');
    await click('send');
    expect(creations()).toEqual([[LINK]]);

    await sendEvent({ type: 'instructions', conversationId: 'a1' });
    expect(editor()).not.toBeNull();
  });

  it('do neither with the switch off', async () => {
    await renderInRoom({ roomInstructions: false });
    await type('hello');
    await click('send');
    expect(creations()).toEqual([[]]);

    await sendEvent({ type: 'instructions', conversationId: 'a1' });
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(editor()).toBeNull();
  });
});

describe('AgentView conversations of the open room', () => {
  const inRoom = (id: string, room: string, updatedAt: number) => ({
    ...conversation(id, A),
    place: { link: `${A}/${room}`, label: room },
    updatedAt,
  });

  const renderInRoom = async (lastPath: string) => {
    renderWithStore(<AgentView defaultWorkspaceUrl={A} />, {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            lastPath,
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    });
    await settle(() =>
      lists[A].resolve([
        inRoom('oldest', 'channel/general', 1),
        inRoom('older', 'channel/general', 2),
        inRoom('newest', 'channel/general', 4),
        inRoom('newer', 'channel/general', 3),
        inRoom('thread', 'channel/general/thread/t1', 5),
        conversation('nowhere', A),
      ])
    );
  };
  const offered = () =>
    [
      ...(screen
        .queryByRole('group', { name: 'agent.empty.continue' })
        ?.querySelectorAll('button') ?? []),
    ].map(({ title }) => title);

  it('offers the three latest of the room, and opens the one the user picks', async () => {
    await renderInRoom(`${A}/channel/general`);
    expect(offered()).toEqual(['newest', 'newer', 'older']);

    await click('newer');
    expect(screen.getByText('transcript newer')).toBeTruthy();
    expect(offered()).toEqual([]);
  });

  it('tells a thread from its room', async () => {
    await renderInRoom(`${A}/channel/general/thread/t1`);
    expect(offered()).toEqual(['thread']);
  });

  it('offers nothing in a room without a conversation', async () => {
    await renderInRoom(`${A}/channel/random`);
    expect(offered()).toEqual([]);
  });
});

describe('AgentView workspace access', () => {
  it('blocks the agent of a user without the access-mcp permission until a check passes', async () => {
    workspaceRefusals = ['access'];
    await renderView();

    expect(
      screen.getByText('agent.workspaceAccess.access.title')
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('draft')).not.toBeInTheDocument();

    await click('agent.workspaceAccess.checkAgain');

    expect(
      screen.queryByText('agent.workspaceAccess.access.title')
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('draft')).toBeInTheDocument();
  });

  it('offers a new token when the workspace refuses the saved one', async () => {
    workspaceRefusals = ['token'];
    await renderView();

    await click('agent.accountMismatch.connectAgain');

    expect(
      screen.queryByText('agent.workspaceAccess.token.title')
    ).not.toBeInTheDocument();
  });

  it('asks for access as soon as the access is revoked', async () => {
    const store = await renderView();
    expect(screen.getByLabelText('draft')).toBeInTheDocument();

    await settle(() =>
      store.dispatch({
        type: AGENT_CREDENTIALS_SAVED,
        payload: { url: A, agentCredentials: undefined },
      })
    );

    expect(screen.queryByLabelText('draft')).not.toBeInTheDocument();
    expect(screen.getByText('agent.credentials.connect')).toBeInTheDocument();
  });
});

describe('AgentView account check', () => {
  it('reads who writes the prompts only after the account check finds the same user', async () => {
    const mismatch = deferred<null>();
    const answer = jest.mocked(invoke).getMockImplementation()!;
    jest
      .mocked(invoke)
      .mockImplementation(((channel: string, ...args: unknown[]) =>
        channel === 'agent/account-mismatch'
          ? mismatch.promise
          : (answer as (...a: unknown[]) => unknown)(
              channel,
              ...args
            )) as typeof invoke);
    renderWithStore(<AgentView defaultWorkspaceUrl={A} />, {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            userLoggedIn: true,
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    });
    await act(async () => undefined);
    const accountUserCalls = () =>
      jest
        .mocked(invoke)
        .mock.calls.filter(([channel]) => channel === 'agent/account-user');

    expect(accountUserCalls()).toHaveLength(0);

    await settle(() => mismatch.resolve(null));

    expect(accountUserCalls()).toHaveLength(1);
  });

  describe('when the user of the workspace view changes, with no tab change', () => {
    let viewUser: string | null;
    const title = () => screen.queryByText('agent.accountMismatch.title');
    const changeViewUser = (user: string | null) => {
      viewUser = user;
      return sendEvent({ type: 'view-user', workspaceUrl: A });
    };

    beforeEach(() => {
      const answer = jest.mocked(invoke).getMockImplementation() as (
        ...args: unknown[]
      ) => Promise<unknown>;
      jest.mocked(invoke).mockImplementation((async (...args: unknown[]) => {
        if (args[0] !== 'agent/account-mismatch') return answer(...args);
        return viewUser === 'u1' ? null : { agentUsername: 'ana' };
      }) as never);
    });

    it('asks for the login after a logout whose cookies go away later', async () => {
      viewUser = 'u1';
      const store = await renderView();
      await settle(() => {
        store.dispatch({
          type: WEBVIEW_USER_LOGGED_IN,
          payload: { url: A, userLoggedIn: false },
        });
      });
      await changeViewUser(null);

      expect(title()).toBeInTheDocument();
    });

    it('goes back to work when the same user logs in, and not for another user', async () => {
      viewUser = null;
      const store = await renderView();
      // The login state changes before the cookie names the user, and not again after it.
      await settle(() => {
        store.dispatch({
          type: WEBVIEW_USER_LOGGED_IN,
          payload: { url: A, userLoggedIn: true },
        });
      });
      await changeViewUser('u2');
      expect(title()).toBeInTheDocument();

      await changeViewUser('u1');
      expect(title()).not.toBeInTheDocument();
      expect(screen.getByLabelText('draft')).toBeInTheDocument();
    });
  });
});

describe('AgentView workspace switch', () => {
  it('hides the conversations of the last workspace while the next one loads', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    expect(screen.getByText('row a1')).toBeInTheDocument();

    await click(`workspace ${B}`);

    expect(screen.queryByText('row a1')).not.toBeInTheDocument();
  });

  it('drops a conversation list that arrives after the user left its workspace', async () => {
    await renderView();
    await click(`workspace ${B}`);
    await settle(() => lists[B].resolve([conversation('b1', B)]));

    await settle(() => lists[A].resolve([conversation('a1', A)]));

    expect(screen.getByText('row b1')).toBeInTheDocument();
  });

  it('does not open a conversation created after the user left its workspace', async () => {
    await renderView();
    await type('hello');
    await click('send');
    await click(`workspace ${B}`);

    await settle(() => creation.resolve(conversation('a-new', A)));

    expect(screen.queryByText('transcript a-new')).not.toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('agent/prompt', 'a-new', {
      text: 'hello',
      links: [],
      images: [],
      mentions: [],
    });
  });
});

describe('AgentView send while the agent works', () => {
  const callsOf = (channel: string) =>
    jest.mocked(invoke).mock.calls.filter(([name]) => name === channel);
  const working = (
    store: Awaited<ReturnType<typeof renderView>>,
    on: boolean
  ) =>
    act(async () => {
      store.dispatch({
        type: AGENT_ACTIVITY_CHANGED,
        payload: on ? { a1: { workspaceUrl: A, state: 'working' } } : {},
      });
    });

  const openWorkingConversation = async () => {
    const store = await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() => entryLists.a1.resolve([]));
    await working(store, true);
    return store;
  };

  it('queues the prompt, then starts it when the answer ends', async () => {
    const store = await openWorkingConversation();
    await type('next question');
    await click('send');
    expect(callsOf('agent/prompt')).toHaveLength(0);
    expect(screen.getByText('queued next question')).toBeTruthy();
    expect(screen.getByLabelText<HTMLTextAreaElement>('draft').value).toBe('');

    await working(store, false);
    expect(invoke).toHaveBeenCalledWith(
      'agent/prompt',
      'a1',
      expect.objectContaining({ text: 'next question' }),
      expect.any(String)
    );
    expect(screen.queryByText('queued next question')).toBeNull();
  });

  it('sends the composer text as the answer of a waiting question', async () => {
    const store = await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() =>
      entryLists.a1.resolve([
        {
          kind: 'permission',
          ref: 'permission:R1',
          text: 'Which room?',
          data: {
            status: 'waiting',
            toolCallId: 'toolu_1:0',
            options: [
              { optionId: 'choice:0', kind: 'allow_once', name: 'general' },
              { optionId: 'choice:1', kind: 'allow_once', name: 'random' },
              { optionId: 'typed', kind: 'allow_once', name: 'Other' },
            ],
          },
          createdAt: 0,
        },
      ])
    );
    await working(store, true);
    await type('  the lobby ');
    await click('send');

    expect(invoke).toHaveBeenCalledWith(
      'agent/respond-to-permission',
      'a1',
      'R1',
      'typed:the lobby'
    );
    expect(callsOf('agent/prompt')).toHaveLength(0);
    expect(screen.getByLabelText<HTMLTextAreaElement>('draft').value).toBe('');
  });

  // Each queued row in the mock has one 'edit <text>' button, in queue order.
  const queuedTexts = () =>
    screen
      .queryAllByRole('button', { name: /^edit / })
      .map(({ textContent }) => textContent?.replace(/^edit /, ''));

  it('keeps an edited queued prompt in its place, held, and Cancel gives the composer back', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await type('second');
    await click('send');
    await type('my note');
    await click('edit second');
    expect(screen.getByLabelText<HTMLTextAreaElement>('draft').value).toBe(
      'second'
    );
    expect(queuedTexts()).toEqual(['first', 'second']);
    expect(screen.getByText(/queued second/).textContent).toContain(
      '(editing)'
    );
    // A quit during the edit must not lose the unsent text, so it is still the saved one.
    expect(savedDrafts.a1?.text).toBe('my note');

    await working(store, false);
    expect(callsOf('agent/prompt')).toHaveLength(1);
    expect(callsOf('agent/prompt')[0][2]).toEqual(
      expect.objectContaining({ text: 'first' })
    );

    await click('cancel edit');
    expect(screen.getByLabelText<HTMLTextAreaElement>('draft').value).toBe(
      'my note'
    );
    expect(queuedTexts()).toEqual(['second']);
    expect(screen.getByText(/queued second/).textContent).not.toContain(
      '(editing)'
    );
  });

  it('puts the edited text back in the same place on Send during an answer', async () => {
    await openWorkingConversation();
    await type('first');
    await click('send');
    await type('second');
    await click('send');
    await type('third');
    await click('send');
    await click('edit second');
    await type('second changed');
    await click('send');
    expect(queuedTexts()).toEqual(['first', 'second changed', 'third']);
    expect(screen.getByLabelText<HTMLTextAreaElement>('draft').value).toBe('');
    expect(callsOf('agent/prompt')).toHaveLength(0);
  });

  it('holds the queue after Stop, and Resume queue starts the first queued prompt', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await type('second');
    await click('send');

    await click('stop');
    await working(store, false);
    expect(callsOf('agent/cancel')).toHaveLength(1);
    expect(callsOf('agent/cancel')[0][2]).toBeUndefined();
    expect(callsOf('agent/prompt')).toHaveLength(0);
    expect(queuedTexts()).toEqual(['first', 'second']);

    await click('resume queue');
    expect(callsOf('agent/prompt')).toHaveLength(1);
    expect(callsOf('agent/prompt')[0][2]).toEqual(
      expect.objectContaining({ text: 'first' })
    );
    expect(queuedTexts()).toEqual(['second']);
    expect(screen.queryByRole('button', { name: 'resume queue' })).toBeNull();
  });

  it('keeps a queue that Stop holds when an answer that the app started by itself ends', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await click('stop');
    await working(store, false);

    await working(store, true);
    await working(store, false);
    expect(callsOf('agent/prompt')).toHaveLength(0);
    expect(queuedTexts()).toEqual(['first']);
  });

  describe('gives the unsent text back when the edit of a queued prompt ends', () => {
    const value = () =>
      screen.getByLabelText<HTMLTextAreaElement>('draft').value;
    const editFirst = async () => {
      const store = await openWorkingConversation();
      await type('first');
      await click('send');
      await type('second');
      await click('send');
      await type('my note');
      await click('edit first');
      await type('first changed');
      return store;
    };

    it('on Send during an answer', async () => {
      await editFirst();
      await click('send');
      expect(queuedTexts()).toEqual(['first changed', 'second']);
      expect(value()).toBe('my note');
      expect(savedDrafts.a1?.text).toBe('my note');
    });

    it('on Send with no answer running, which sends the edited prompt', async () => {
      const store = await editFirst();
      await click('stop');
      await working(store, false);
      expect(callsOf('agent/prompt')).toHaveLength(0);
      await click('send');
      expect(
        callsOf('agent/prompt').map(
          ([, , input]) => (input as { text: string }).text
        )
      ).toEqual(['first changed']);
      expect(queuedTexts()).toEqual(['second']);
      expect(value()).toBe('my note');

      // The rest of the queue goes on.
      await working(store, true);
      await working(store, false);
      expect(callsOf('agent/prompt')).toHaveLength(2);
    });

    it('on a change to another conversation, and the queued prompt stays as it was', async () => {
      await editFirst();
      await click('new');
      expect(savedDrafts.a1?.text).toBe('my note');
      await click('row a1');
      expect(value()).toBe('my note');
      expect(queuedTexts()).toEqual(['first', 'second']);
    });

    it('when the other agent window removes the prompt, whose text stays too', async () => {
      await editFirst();
      await sendEvent({ type: 'queue', conversationId: 'a1', prompts: [] });
      expect(value()).toBe('my note\nfirst changed');
    });
  });

  it('sends no queued prompt after a stop in the other agent window', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await sendEvent({ type: 'hold-queue', conversationId: 'a1' });
    await working(store, false);
    expect(callsOf('agent/prompt')).toHaveLength(0);
    expect(queuedTexts()).toEqual(['first']);
    expect(screen.getByRole('button', { name: 'resume queue' })).toBeTruthy();
  });

  it('keeps the edited prompt when the other agent window changes the draft, and Cancel shows that draft', async () => {
    await openWorkingConversation();
    await type('first');
    await click('send');
    await type('my note');
    await click('edit first');
    await sendEvent({
      type: 'draft',
      key: 'a1',
      draft: { text: 'newer note', links: [], quote: null, mentions: [] },
    });
    const value = () =>
      screen.getByLabelText<HTMLTextAreaElement>('draft').value;
    expect(value()).toBe('first');
    await click('cancel edit');
    expect(value()).toBe('newer note');
  });

  it('starts the first queued prompt on the next Send after Stop, and queues the typed one', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await click('stop');
    await working(store, false);

    await type('new plan');
    await click('send');
    expect(callsOf('agent/prompt')).toHaveLength(1);
    expect(callsOf('agent/prompt')[0][2]).toEqual(
      expect.objectContaining({ text: 'first' })
    );
    expect(queuedTexts()).toEqual(['new plan']);
  });

  it('Send now stops the answer, starts that prompt next, and the others stay queued', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await type('second');
    await click('send');

    await click('send now second');
    expect(callsOf('agent/cancel')).toEqual([
      [expect.anything(), expect.anything(), 'second'],
    ]);
    expect(callsOf('agent/prompt')).toHaveLength(0);
    await working(store, false);
    expect(callsOf('agent/prompt').map(([, , input]) => input)).toEqual([
      expect.objectContaining({ text: 'second' }),
    ]);
    expect(queuedTexts()).toEqual(['first']);
    expect(screen.queryByRole('button', { name: 'resume queue' })).toBeNull();

    await working(store, true);
    await working(store, false);
    expect(callsOf('agent/prompt')[1][2]).toEqual(
      expect.objectContaining({ text: 'first' })
    );
  });

  it('Send now in a paused queue starts that prompt, and the others wait', async () => {
    const store = await openWorkingConversation();
    await type('first');
    await click('send');
    await type('second');
    await click('send');
    await click('stop');
    await working(store, false);

    await click('send now second');
    expect(callsOf('agent/cancel')).toHaveLength(1);
    expect(callsOf('agent/prompt').map(([, , input]) => input)).toEqual([
      expect.objectContaining({ text: 'second' }),
    ]);
    expect(queuedTexts()).toEqual(['first']);

    await working(store, true);
    await working(store, false);
    expect(callsOf('agent/prompt')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'resume queue' })).toBeTruthy();
  });

  it('sends at once, as before, when the switch is off', async () => {
    const store = await openWorkingConversation();
    await act(async () => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { queueWhileWorking: false },
      });
    });
    await type('next question');
    await click('send');
    expect(callsOf('agent/prompt')).toHaveLength(1);
    expect(screen.queryByText('queued next question')).toBeNull();
  });
});

describe('AgentView send', () => {
  it('empties the draft of a new conversation once it is sent', async () => {
    await renderView();
    await type('hello');
    await click('send');
    await settle(() => creation.resolve(conversation('a-new', A)));

    await click('new');

    expect(screen.getByLabelText('draft')).toHaveValue('');
  });

  it('starts one conversation when Enter is pressed twice before it exists', async () => {
    await renderView();
    await type('hello');
    await click('send');
    await click('send');
    await settle(() => creation.resolve(conversation('a-new', A)));

    const callsOf = (channel: string) =>
      jest.mocked(invoke).mock.calls.filter(([name]) => name === channel);
    expect(callsOf('agent/create-conversation')).toHaveLength(1);
    expect(callsOf('agent/prompt')).toHaveLength(1);
  });

  it('keeps an edit made while the new conversation is created', async () => {
    await renderView();
    await type('hello');
    await click('send');
    await type('hello world');
    await settle(() => creation.resolve(conversation('a-new', A)));

    await click('new');

    expect(screen.getByLabelText('draft')).toHaveValue('hello world');
  });
});

describe('AgentView send that fails', () => {
  const draft = () => screen.getByLabelText<HTMLTextAreaElement>('draft');
  const prompts = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(([channel]) => channel === 'agent/prompt');
  const openA1 = async (rows: AgentEntry[] = []) => {
    await renderView();
    await settle(() =>
      lists[A].resolve([conversation('a1', A), conversation('a2', A)])
    );
    await click('row a1');
    await settle(() => entryLists.a1.resolve(rows));
  };

  it.each([
    ['is refused', () => Promise.resolve({ ok: false, error: 'Too busy.' })],
    ['throws', () => Promise.reject(new Error('Too busy.'))],
  ])('gives back all that a prompt carried when it %s', async (_, answer) => {
    await openA1([
      {
        ...entry('ask @ana.b'),
        data: {
          links: [`${A}/channel/general?msg=1`],
          images: ['data:image/png;base64,AQID'],
          mentions: [{ kind: 'user', id: 'a', username: 'ana.b' }],
        },
      },
    ]);
    await click('edit');
    promptAnswer = answer;

    await click('send');

    expect(screen.getByRole('status')).toHaveTextContent('Too busy.');
    expect(draft()).toHaveValue('ask @ana.b');
    await click('send');
    expect(prompts()).toHaveLength(2);
    expect(prompts()[1]).toEqual(prompts()[0]);
  });

  it('keeps the composer empty when the transcript has the prompt', async () => {
    await openA1([entry('hello')]);
    await type('hello');
    promptAnswer = () => {
      entryLists.a1 = deferred();
      entryLists.a1.resolve([
        entry('hello'),
        { ...entry('hello'), ref: 'user:2' },
      ]);
      return Promise.resolve({ ok: false, error: 'No access.' });
    };

    await click('send');

    expect(screen.getByRole('status')).toHaveTextContent('No access.');
    expect(draft()).toHaveValue('');
  });

  it('does not replace what the user typed meanwhile', async () => {
    const answer = deferred<{ ok: boolean; error?: string }>();
    promptAnswer = () => answer.promise;
    await openA1();
    await type('hello');
    await click('send');
    await type('next');

    await settle(() => answer.resolve({ ok: false, error: 'Too busy.' }));

    expect(draft()).toHaveValue('next');
  });

  it('shows no error in another conversation, and keeps the text in its own', async () => {
    const answer = deferred<{ ok: boolean; error?: string }>();
    promptAnswer = () => answer.promise;
    await openA1();
    await type('hello');
    await click('send');
    await click('row a2');

    await settle(() => answer.resolve({ ok: false, error: 'Too busy.' }));

    expect(screen.queryByText('Too busy.')).not.toBeInTheDocument();
    expect(draft()).toHaveValue('');
    await click('row a1');
    expect(draft()).toHaveValue('hello');
  });
});

describe('AgentView transcript', () => {
  it('does not render the transcript again on a key press', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() => entryLists.a1.resolve([entry('hello')]));
    await type('a');
    mockLogRenders = 0;

    await type('ab');

    expect(screen.getByLabelText('draft')).toHaveValue('ab');
    expect(mockLogRenders).toBe(0);
  });
});

describe('AgentView in its own window while the main window moves', () => {
  const renderWindow = async () => {
    const server = (url: string) => ({
      url,
      title: url,
      agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
    });
    const { rerender, store } = renderWithStore(
      <AgentView defaultWorkspaceUrl={A} />,
      { preloadedState: { servers: [server(A), server(B)] } }
    );
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await settle(() => lists[B].resolve([conversation('b1', B)]));
    return {
      store,
      showInMainWindow: (url: string | null) =>
        settle(() => rerender(<AgentView defaultWorkspaceUrl={url} />)),
    };
  };

  it('follows the main window until the user starts to work', async () => {
    const { showInMainWindow } = await renderWindow();
    await showInMainWindow(B);
    expect(screen.getByText('row b1')).toBeInTheDocument();
  });

  it('keeps an open conversation until its workspace is removed', async () => {
    const { store, showInMainWindow } = await renderWindow();
    await click('row a1');

    await showInMainWindow(B);
    expect(screen.getByText('transcript a1')).toBeInTheDocument();
    await showInMainWindow(null);
    expect(screen.getByText('transcript a1')).toBeInTheDocument();

    await showInMainWindow(B);
    await settle(() =>
      store.dispatch({ type: SIDE_BAR_REMOVE_SERVER_CLICKED, payload: A })
    );
    expect(screen.queryByText('transcript a1')).not.toBeInTheDocument();
    expect(screen.getByText('row b1')).toBeInTheDocument();
  });

  it('keeps the workspace of a draft until the user picks another one', async () => {
    const { showInMainWindow } = await renderWindow();
    await type('for a');

    await showInMainWindow(B);
    expect(screen.getByLabelText('draft')).toHaveValue('for a');

    await click(`workspace ${B}`);
    expect(screen.getByLabelText('draft')).toHaveValue('');
  });
});

describe('AgentView Claude Code guide', () => {
  const status = (
    provider: AgentProviderStatus['provider'],
    state: AgentProviderStatus['state']
  ): AgentProviderStatus => ({
    provider,
    state,
    version: null,
    authLabel: null,
    message: null,
  });

  beforeEach(() => {
    setupProblem = 'claude';
  });

  it('leaves the view to another agent that is ready', async () => {
    providerStatuses = [
      status('claude', 'not-installed'),
      status('codex', 'ready'),
    ];
    await renderView();
    expect(screen.queryByText('setup guide')).not.toBeInTheDocument();
    expect(screen.getByLabelText('draft')).toBeInTheDocument();
  });

  it.each(['claude', 'codex'] as const)(
    'shows while no agent is ready and the default is %s',
    async (defaultProvider) => {
      providerStatuses = [
        status('claude', 'not-installed'),
        status('codex', 'not-installed'),
      ];
      const store = await renderView();
      await settle(() =>
        store.dispatch({
          type: AGENT_SETTINGS_CHANGED,
          payload: { defaultProvider },
        })
      );
      expect(screen.getByText('setup guide')).toBeInTheDocument();
    }
  );
});

describe('AgentView drafts', () => {
  it('shows the draft of a new conversation only to the user who wrote it', async () => {
    const store = await renderView();
    await type('a secret');
    const saveToken = (userId: string) =>
      settle(() =>
        store.dispatch({
          type: AGENT_CREDENTIALS_SAVED,
          payload: {
            url: A,
            agentCredentials: { userId, token: 'y', oauth: OAUTH },
          },
        })
      );

    await saveToken('u2');
    expect(screen.getByLabelText('draft')).toHaveValue('');

    await saveToken('u1');
    expect(screen.getByLabelText('draft')).toHaveValue('a secret');
  });

  it('hides a draft from another user of the workspace who logs in, and keeps it for its own', async () => {
    const answer = jest.mocked(invoke).getMockImplementation() as (
      ...args: unknown[]
    ) => Promise<unknown>;
    let viewUser = 'u1';
    let check = Promise.resolve();
    jest.mocked(invoke).mockImplementation((async (...args: unknown[]) => {
      if (args[0] === 'agent/account-mismatch') {
        await check;
        return viewUser === 'u1' ? null : { agentUsername: 'ana' };
      }
      if (args[0] === 'agent/get-draft' && viewUser !== 'u1') {
        throw new Error('This draft belongs to another user.');
      }
      return answer(...args);
    }) as never);
    const store = await renderView();
    const logIn = (user: string, userLoggedIn = true) =>
      settle(() => {
        viewUser = user;
        store.dispatch({
          type: WEBVIEW_USER_LOGGED_IN,
          payload: { url: A, userLoggedIn },
        });
      });
    await logIn('u1');
    await type('a secret');

    await logIn('nobody', false);
    expect(screen.queryByLabelText('draft')).not.toBeInTheDocument();
    // While the check of the new login runs, the composer shows.
    const pending = deferred<void>();
    check = pending.promise;
    await logIn('u2');
    expect(screen.getByLabelText('draft')).toHaveValue('');
    await settle(() => pending.resolve());

    await logIn('nobody', false);
    await logIn('u1');
    expect(screen.getByLabelText('draft')).toHaveValue('a secret');
  });

  it('shows the draft that the other agent window saves', async () => {
    await renderView();

    await sendEvent({
      type: 'draft',
      key: `new:${A}:u1`,
      draft: {
        text: 'from the other window',
        links: [],
        quote: null,
        mentions: [],
      },
    });

    expect(screen.getByLabelText('draft')).toHaveValue('from the other window');
  });

  it('brings back each draft in its own composer, sends none, and drops the sent one', async () => {
    const callsOf = (name: string) =>
      jest.mocked(invoke).mock.calls.filter(([channel]) => channel === name);
    const value = () =>
      screen.getByLabelText<HTMLTextAreaElement>('draft').value;

    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await type('not started');
    await click('row a1');
    await type('in a1');
    fireEvent.blur(screen.getByLabelText('draft'));
    expect(callsOf('agent/flush-drafts')).toHaveLength(1);

    cleanup();
    await renderView();
    expect(value()).toBe('not started');
    await click('row a1');
    expect(value()).toBe('in a1');
    expect(callsOf('agent/prompt')).toHaveLength(0);

    await click('send');
    expect(callsOf('agent/prompt')).toHaveLength(1);
    expect(savedDrafts).toEqual({
      a1: null,
      [`new:${A}:u1`]: expect.objectContaining({ text: 'not started' }),
    });
  });
});

describe('AgentView agent', () => {
  it('starts a new conversation with the default agent, access and message tools', async () => {
    const store = await renderView();
    act(() => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { sendToolEnabled: true },
      });
    });
    await type('hello');
    await click('send');

    expect(invoke).toHaveBeenCalledWith(
      'agent/create-conversation',
      A,
      'hello',
      'claude',
      'approval-required',
      { draft: false, send: true, actions: [] }
    );
  });

  it('keeps the workspace actions the user allows for new conversations, and not the message tools', async () => {
    const store = await renderView();

    await click('allow adding people');
    await click('allow drafts');

    expect(store.getState().agentSettings).toMatchObject({
      actionGroupsEnabled: ['membership'],
      draftToolEnabled: false,
    });
  });

  it('starts with the first ready agent when the default one cannot start', async () => {
    providerStatuses = [
      {
        provider: 'claude',
        state: 'not-installed',
        version: null,
        authLabel: null,
        message: 'Install it.',
      },
      {
        provider: 'codex',
        state: 'disabled',
        version: null,
        authLabel: null,
        message: null,
      },
      {
        provider: 'grok',
        state: 'ready',
        version: '1.0.0',
        authLabel: null,
        message: null,
      },
    ];
    await renderView();
    await type('hello');
    await click('send');

    expect(invoke).toHaveBeenCalledWith(
      'agent/create-conversation',
      A,
      'hello',
      'grok',
      'approval-required',
      { draft: false, send: false, actions: [] }
    );
    expect(invoke).toHaveBeenCalledWith('agent/get-config', 'grok');
  });
});

describe('AgentView conversation switch', () => {
  it('shows no rows of the last conversation while the next one loads', async () => {
    await renderView();
    await settle(() =>
      lists[A].resolve([conversation('a1', A), conversation('a2', A)])
    );
    await click('row a1');
    await settle(() => entryLists.a1.resolve([entry('from a1')]));
    expect(screen.getByLabelText('rows').textContent).toBe('from a1');

    await click('row a2');

    expect(screen.getByLabelText('rows').textContent).toBe('');
  });

  it('drops the late answer of the last conversation', async () => {
    await renderView();
    await settle(() =>
      lists[A].resolve([conversation('a1', A), conversation('a2', A)])
    );
    await click('row a1');
    await click('row a2');
    await settle(() => entryLists.a2.resolve([entry('from a2')]));
    await settle(() => entryLists.a1.resolve([entry('late a1')]));

    expect(screen.getByLabelText('rows').textContent).toBe('from a2');
  });
});

describe('AgentView hand-off', () => {
  it('adds a hand-off made before the credentials are saved once they are', async () => {
    hasCredentials = false;
    const store = await renderView(false);
    const calls = jest
      .mocked(handle)
      .mock.calls.filter(([channel]) => channel === 'agent/hand-off');
    const handOff = calls[calls.length - 1][1] as unknown as (
      handOff: AgentHandOff
    ) => void;

    await settle(() =>
      handOff({
        workspaceUrl: A,
        links: ['https://a.example.com/doc'],
        quote: 'the quote',
      })
    );
    await settle(() =>
      store.dispatch({
        type: AGENT_CREDENTIALS_SAVED,
        payload: {
          url: A,
          agentCredentials: { userId: 'u1', token: 'y', oauth: OAUTH },
        },
      })
    );

    expect(savedDrafts[`new:${A}:u1`]).toMatchObject({
      links: ['https://a.example.com/doc'],
      quote: 'the quote',
    });
  });

  const deliverHandOff = async (handOff: AgentHandOff) => {
    const calls = jest
      .mocked(handle)
      .mock.calls.filter(([channel]) => channel === 'agent/hand-off');
    const handler = calls[calls.length - 1][1] as unknown as (
      handOff: AgentHandOff
    ) => void;
    await settle(() => handler(handOff));
  };

  it('puts the prompt of a hand-off in an empty composer', async () => {
    await renderView();

    await deliverHandOff({ workspaceUrl: A, links: [], prompt: 'Review it' });

    expect(screen.getByLabelText('draft')).toHaveValue('Review it');
  });

  it('gives the keyboard to the composer once the closed panel shows', async () => {
    const view = (isVisible: boolean) => (
      <div hidden={!isVisible}>
        <AgentView defaultWorkspaceUrl={A} isVisible={isVisible} />
      </div>
    );
    const { rerender } = renderWithStore(view(false), {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    });
    await act(async () => undefined);
    await deliverHandOff({ workspaceUrl: A, links: [], prompt: 'Review it' });
    expect(document.activeElement).toBe(document.body);

    rerender(view(true));

    expect(screen.getByLabelText('draft')).toHaveFocus();
  });

  it('keeps the text in the composer and puts the prompt after it', async () => {
    await renderView();
    await type('my notes');

    await deliverHandOff({ workspaceUrl: A, links: [], prompt: 'Review it' });

    expect(screen.getByLabelText('draft')).toHaveValue('my notes\nReview it');
  });

  it('puts the prompt in the composer once when the same hand-off comes twice', async () => {
    await renderView();
    const handOff = { workspaceUrl: A, links: [], prompt: 'Review it' };

    await deliverHandOff(handOff);
    await deliverHandOff(handOff);

    expect(screen.getByLabelText('draft')).toHaveValue('Review it');
  });

  it('closes the list of the side panel, which covers the composer', async () => {
    renderWithStore(<AgentView defaultWorkspaceUrl={A} isNarrow />, {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    });
    await act(async () => undefined);
    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.conversations'))
    );
    expect(screen.getByText('new')).toBeInTheDocument();

    await deliverHandOff({ workspaceUrl: A, links: [], prompt: 'Review it' });

    expect(screen.queryByText('new')).not.toBeInTheDocument();
    expect(screen.getByLabelText('draft')).toHaveValue('Review it');
  });

  it('puts a fresh hand-off in a new conversation, not in the open one', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await type('notes of a1');

    await deliverHandOff({
      workspaceUrl: A,
      links: [],
      prompt: 'Do the task',
      fresh: true,
    });

    expect(screen.getByLabelText('draft')).toHaveValue('Do the task');
    expect(savedDrafts[`new:${A}:u1`]).toMatchObject({ text: 'Do the task' });
  });

  it('keeps the quote in the draft when a hand-off has no quote', async () => {
    await renderView();
    await deliverHandOff({ workspaceUrl: A, links: [], quote: 'the quote' });

    await deliverHandOff({ workspaceUrl: A, links: [], prompt: 'Review it' });

    expect(savedDrafts[`new:${A}:u1`]).toMatchObject({ quote: 'the quote' });
  });

  it('opens the conversation of a hand-off for another workspace while the panel follows the workspace', async () => {
    const view = (workspaceUrl: string) => (
      <AgentView defaultWorkspaceUrl={workspaceUrl} followsWorkspace />
    );
    const { rerender } = renderWithStore(view(A), {
      preloadedState: {
        servers: [
          {
            url: A,
            title: 'A',
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
          {
            url: B,
            title: 'B',
            agentCredentials: { userId: 'u1', token: 'x', oauth: OAUTH },
          },
        ],
      },
    });
    await act(async () => undefined);

    await deliverHandOff({ workspaceUrl: B, links: [], conversationId: 'b1' });
    // The workspace tab opens through the main process, so the panel moves after the hand-off.
    await settle(() => rerender(view(B)));
    await settle(() => lists[B].resolve([conversation('b1', B)]));

    expect(screen.getByText('transcript b1')).toBeInTheDocument();

    // The user goes back to the first workspace and opens the wide view there.
    await settle(() => rerender(view(A)));
    await settle(() => rerender(<AgentView defaultWorkspaceUrl={A} />));

    const listed = jest
      .mocked(invoke)
      .mock.calls.filter(([channel]) => channel === 'agent/list-conversations');
    expect(listed[listed.length - 1][1]).toBe(A);
  });
});

describe('AgentView start notice for cut answers', () => {
  const cutActivity = {
    a1: {
      workspaceUrl: A,
      state: 'cut' as const,
      cut: { cause: 'quit' as const, at: 0 },
    },
    a2: {
      workspaceUrl: A,
      state: 'cut' as const,
      cut: { cause: 'quit' as const, at: 0 },
    },
  };

  const renderWithCuts = async (resumeTurns?: boolean) => {
    const store = await renderView();
    await act(async () => {
      store.dispatch({ type: AGENT_ACTIVITY_CHANGED, payload: cutActivity });
      if (resumeTurns === false) {
        store.dispatch({
          type: AGENT_SETTINGS_CHANGED,
          payload: { resumeTurns: false },
        });
      }
    });
    await settle(() =>
      lists[A].resolve([
        conversation('a1', A),
        conversation('a2', A),
        conversation('a3', A),
      ])
    );
  };

  const prompts = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(([channel]) => channel === 'agent/prompt');

  it('resumes every cut answer with one turn per conversation', async () => {
    await renderWithCuts();
    expect(screen.getByText('agent.cutNotice.title')).toBeInTheDocument();

    await click('agent.cutNotice.resumeAll');

    expect(prompts().map(([, id]) => id)).toEqual(['a1', 'a2']);
    expect(prompts()[0][2]).toMatchObject({
      text: 'agent.note.continuePrompt',
    });
  });

  it('opens one cut conversation with only its own notice', async () => {
    await renderWithCuts();
    await settle(() =>
      fireEvent.click(screen.getAllByText('agent.cutNotice.open')[1])
    );
    expect(screen.getByText('transcript a2')).toBeInTheDocument();
    expect(screen.queryByText('agent.cutNotice.title')).not.toBeInTheDocument();
    expect(prompts()).toEqual([]);
  });

  it('dismisses every cut answer from the start notice, as each own Dismiss does', async () => {
    await renderWithCuts();

    await click('agent.note.dismiss');

    expect(
      jest
        .mocked(invoke)
        .mock.calls.filter(([channel]) => channel === 'agent/dismiss-cut')
        .map(([, id]) => id)
    ).toEqual(['a1', 'a2']);
    expect(prompts()).toEqual([]);
  });

  it('shows no notice while the resume switch is off', async () => {
    await renderWithCuts(false);
    expect(screen.queryByText('agent.cutNotice.title')).not.toBeInTheDocument();
  });
});

describe('AgentView failed answer', () => {
  const failedPrompt: AgentEntry = {
    ...entry('What happened in #general?'),
    data: {
      links: [`${A}/channel/general?msg=m1`],
      images: ['data:image/png;base64,AA=='],
      view: { link: `${A}/channel/general`, label: '#general' },
    },
  };
  const failure: AgentEntry = {
    kind: 'error',
    ref: 'error:1',
    text: 'The agent stopped.',
    data: { errorKind: 'other' },
    createdAt: 1,
  };

  const openFailed = async (retryFailedAnswers?: boolean) => {
    const store = await renderView();
    await act(async () => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { retryFailedAnswers },
      });
    });
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() => entryLists.a1.resolve([failedPrompt, failure]));
  };

  const prompts = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(([channel]) => channel === 'agent/prompt');

  it('sends the same prompt with all that went with it, once for a double click', async () => {
    await openFailed();

    await settle(() => {
      fireEvent.click(screen.getByText('retry'));
      fireEvent.click(screen.getByText('retry'));
    });
    // A click that comes after the call ended, before the new prompt shows.
    await click('retry');

    expect(prompts()).toEqual([
      [
        'agent/prompt',
        'a1',
        {
          text: 'What happened in #general?',
          links: [`${A}/channel/general?msg=m1`],
          images: ['data:image/png;base64,AA=='],
          mentions: [],
          view: { link: `${A}/channel/general`, label: '#general' },
        },
      ],
    ]);
  });

  it('can send again when the app refused the prompt', async () => {
    promptAnswer = () => Promise.resolve({ ok: false, error: 'refused' });
    await openFailed();

    await click('retry');
    expect(screen.getByText('refused')).toBeInTheDocument();
    await click('retry');

    expect(prompts()).toHaveLength(2);
  });

  it('opens the model picker of the composer', async () => {
    await openFailed();
    await click('choose model');
    expect(mockOpenModelPicker).toHaveBeenCalledTimes(1);
  });

  it('offers no retry while the switch is off', async () => {
    await openFailed(false);
    expect(screen.getByText('transcript a1')).toBeInTheDocument();
    expect(screen.queryByText('retry')).toBeNull();
  });
});

describe('AgentView context meter', () => {
  const openConversation = async (isNarrow = false) => {
    const store = await renderView(true, isNarrow);
    // The side panel opens on a conversation; its list button shows the list.
    if (isNarrow)
      await settle(() =>
        fireEvent.click(screen.getByLabelText('agent.conversations'))
      );
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() => entryLists.a1.resolve([]));
    return store;
  };

  it('shows the share of the context from the last usage report', async () => {
    await openConversation();
    await sendEvent({
      type: 'context',
      conversationId: 'a1',
      used: 10_000,
      size: 200_000,
    });
    await sendEvent({
      type: 'context',
      conversationId: 'a1',
      used: 50_000,
      size: 200_000,
    });

    const meter = screen.getByLabelText('agent.contextMeter');
    expect(meter.textContent).toBe('25%');

    fireEvent.click(meter);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'agent.conversationMenu.clearContext',
      })
    );
    expect(invoke).toHaveBeenCalledWith('agent/clear-context', 'a1');
    await sendEvent({
      type: 'context',
      conversationId: 'a1',
      used: 0,
      size: 0,
    });
    expect(screen.queryByLabelText('agent.contextMeter')).toBeNull();
  });

  it('shows the meter beside Send in the side panel, so the title keeps its room', async () => {
    await openConversation(true);
    await sendEvent({
      type: 'context',
      conversationId: 'a1',
      used: 50_000,
      size: 200_000,
    });

    const meter = screen.getByLabelText('agent.contextMeter');
    expect(meter.closest('.rcx-vertical-bar__header')).toBeNull();
    expect(screen.getByTestId('composer-toolbar')).toContainElement(meter);
    expect(meter.textContent).toBe('25%');
  });

  it('shows no meter before the agent reports its usage', async () => {
    await openConversation();
    await sendEvent({
      type: 'context',
      conversationId: 'other',
      used: 50_000,
      size: 200_000,
    });

    expect(screen.queryByLabelText('agent.contextMeter')).toBeNull();
  });

  it('shows no meter when the switch is off', async () => {
    const store = await openConversation();
    await act(async () => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { contextMeter: false },
      });
    });
    await sendEvent({
      type: 'context',
      conversationId: 'a1',
      used: 50_000,
      size: 200_000,
    });

    expect(screen.queryByLabelText('agent.contextMeter')).toBeNull();
  });
});

describe('AgentView plan list', () => {
  const openConversation = async () => {
    const store = await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await settle(() => entryLists.a1.resolve([]));
    return store;
  };

  const plan = (
    statuses: AgentPlanStep['status'][],
    conversationId = 'a1'
  ): AgentPanelEvent => ({
    type: 'plan',
    conversationId,
    steps: ['Read', 'Sum up', 'Send'].map((text, index) => ({
      text,
      status: statuses[index],
    })),
  });

  const stepStatuses = () =>
    Array.from(
      screen
        .getByRole('region', { name: 'agent.plan.title' })
        .querySelectorAll('li')
    ).map((item) => item.getAttribute('aria-label'));

  it('shows each step of the plan with its status', async () => {
    await openConversation();
    await sendEvent(plan(['in_progress', 'pending', 'pending']));

    expect(stepStatuses()).toEqual([
      'Read (agent.plan.status.in_progress)',
      'Sum up (agent.plan.status.pending)',
      'Send (agent.plan.status.pending)',
    ]);
  });

  it('marks the steps that a later plan update completes', async () => {
    await openConversation();
    await sendEvent(plan(['in_progress', 'pending', 'pending']));
    await sendEvent(plan(['completed', 'completed', 'completed']));
    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.plan.expand'))
    );

    expect(stepStatuses()).toEqual([
      'Read (agent.plan.status.completed)',
      'Sum up (agent.plan.status.completed)',
      'Send (agent.plan.status.completed)',
    ]);
  });

  const stepItem = (status: AgentPlanStep['status']) =>
    screen
      .getByRole('region', { name: 'agent.plan.title' })
      .querySelector(`li[data-status="${status}"]`) as HTMLElement;

  it('marks the running step with its own icon and stronger text', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'in_progress', 'pending']));

    const running = stepItem('in_progress');
    const pending = stepItem('pending');
    expect(running.querySelector('.rcx-icon--name-circle-half')).not.toBeNull();
    expect(pending.querySelector('.rcx-icon--name-circle-half')).toBeNull();
    expect(Number(getComputedStyle(running).fontWeight)).toBeGreaterThan(
      Number(getComputedStyle(pending).fontWeight)
    );
  });

  it('shows done steps with a check and no strike-through', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'in_progress', 'pending']));

    const doneStep = stepItem('completed');
    expect(
      doneStep.querySelector('.rcx-icon--name-circle-check')
    ).not.toBeNull();
    doneStep.querySelectorAll('*').forEach((node) => {
      expect(getComputedStyle(node).textDecoration).not.toContain(
        'line-through'
      );
    });
  });

  const header = () => {
    const region = screen.getByRole('region', { name: 'agent.plan.title' });
    return {
      progress: region.querySelector('[data-qa="agent-plan-progress"]')
        ?.textContent,
      current:
        region.querySelector('[data-qa="agent-plan-current"]')?.textContent ??
        null,
    };
  };

  it('names the running step in the header of the open plan', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'in_progress', 'pending']));

    expect(header()).toEqual({
      progress: 'agent.plan.step',
      current: 'Sum up',
    });
  });

  it('names the first pending step when no step runs', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'pending', 'pending']));

    expect(header()).toEqual({
      progress: 'agent.plan.step',
      current: 'Sum up',
    });
    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.plan.collapse'))
    );
    expect(header()).toEqual({
      progress: 'agent.plan.step',
      current: 'Sum up',
    });
  });

  it('names no step when all steps are done', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'completed', 'completed']));

    expect(header()).toEqual({ progress: 'agent.plan.allDone', current: null });
  });

  it('folds a finished plan to one All done line that the user can open', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'in_progress', 'pending']));
    await sendEvent(plan(['completed', 'completed', 'completed']));

    const region = screen.getByRole('region', { name: 'agent.plan.title' });
    expect(region.querySelectorAll('li')).toHaveLength(0);
    expect(
      region.querySelector('[data-qa="agent-plan-progress"]')?.textContent
    ).toBe('agent.plan.allDone');

    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.plan.expand'))
    );
    expect(region.querySelectorAll('li')).toHaveLength(3);
  });

  it('hides the steps when the user collapses the plan', async () => {
    await openConversation();
    await sendEvent(plan(['completed', 'in_progress', 'pending']));
    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.plan.collapse'))
    );

    const region = screen.getByRole('region', { name: 'agent.plan.title' });
    expect(region.querySelectorAll('li')).toHaveLength(0);
    expect(region.textContent).toContain('Sum up');
  });

  it('shows no plan of another conversation', async () => {
    await openConversation();
    await sendEvent(plan(['pending', 'pending', 'pending'], 'other'));

    expect(
      screen.queryByRole('region', { name: 'agent.plan.title' })
    ).toBeNull();
  });

  it('shows no plan when the switch is off', async () => {
    const store = await openConversation();
    await act(async () => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { planList: false },
      });
    });
    await sendEvent(plan(['pending', 'pending', 'pending']));

    expect(
      screen.queryByRole('region', { name: 'agent.plan.title' })
    ).toBeNull();
  });
});

describe('AgentView find in conversation', () => {
  const findState = () => screen.getByLabelText('find').textContent;

  it('starts a find with the words of the list search, and none for a plain click', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('found a1');
    expect(findState()).toBe('true true budget');

    await click('row a1');
    expect(findState()).toBe('true true undefined');
  });

  it('gives the shortcut back while the list of the side panel covers the conversation', async () => {
    await renderView(true, true);
    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.conversations'))
    );
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    expect(findState()).toBe('true true undefined');

    await settle(() =>
      fireEvent.click(screen.getByLabelText('agent.conversations'))
    );
    expect(findState()).toBe('true false undefined');
  });

  it('has no find when the switch is off', async () => {
    const store = await renderView();
    await act(async () => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { findInConversation: false },
      });
    });
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    expect(findState()).toContain('false');
  });
});

describe('AgentView shown conversation', () => {
  it('tells the app again when the user opens the open conversation from the list over it', async () => {
    await renderView(true, true);
    const openList = () =>
      settle(() =>
        fireEvent.click(screen.getByLabelText('agent.conversations'))
      );
    await openList();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    await openList();
    jest.mocked(invoke).mockClear();

    await click('row a1');
    expect(invoke).toHaveBeenCalledWith('agent/view-conversation', 'a1');
  });
});

describe('AgentView Ctrl+Tab', () => {
  // The menu shortcut of the next workspace gets the key only when the page does not prevent it.
  const pressTab = async (
    init = {},
    target = screen.getByLabelText('draft')
  ) => {
    let reachesMenu = true;
    await settle(() => {
      reachesMenu = fireEvent.keyDown(target, {
        key: 'Tab',
        ctrlKey: true,
        ...init,
      });
    });
    return { reachesMenu };
  };
  const releaseCtrl = () =>
    settle(() => fireEvent.keyUp(window, { key: 'Control' }));
  const shown = () => screen.queryByText(/^transcript /)?.textContent;
  const viewed = () =>
    jest
      .mocked(invoke)
      .mock.calls.filter(([channel]) => channel === 'agent/view-conversation')
      .map(([, id]) => id);

  /** Opens a, b and c in that order, so c shows; d was never opened. */
  const openThree = async (change: Partial<AgentConversation> = {}) => {
    const store = await renderView();
    await settle(() =>
      lists[A].resolve(
        ['a', 'b', 'c', 'd'].map((id) => ({
          ...conversation(id, A),
          ...(id === 'b' ? change : {}),
        }))
      )
    );
    await click('row a');
    await click('row b');
    await click('row c');
    return store;
  };

  it('goes to the conversation used before, and back', async () => {
    await openThree();
    expect(await pressTab()).toEqual({ reachesMenu: false });
    await releaseCtrl();
    expect(shown()).toBe('transcript b');

    await pressTab();
    await releaseCtrl();
    expect(shown()).toBe('transcript c');
  });

  it('goes further back while Ctrl stays down, and Shift goes the other way', async () => {
    await openThree();
    await pressTab();
    await pressTab();
    expect(shown()).toBe('transcript a');
    await pressTab();
    expect(shown()).toBe('transcript d');
    await pressTab();
    expect(shown()).toBe('transcript c');
    await pressTab({ shiftKey: true });
    await pressTab({ shiftKey: true });
    expect(shown()).toBe('transcript a');
    await releaseCtrl();

    await pressTab();
    expect(shown()).toBe('transcript c');
  });

  it('keeps the unread mark of a conversation that it only passes', async () => {
    await openThree();
    jest.mocked(invoke).mockClear();
    await pressTab();
    await pressTab();
    expect(viewed()).toEqual([]);
    await releaseCtrl();
    expect(viewed()).toEqual(['a']);
  });

  it('settles on the shown conversation when the window loses the focus', async () => {
    await openThree();
    await pressTab();
    await settle(() => fireEvent.blur(window));
    await pressTab();
    expect(shown()).toBe('transcript c');
  });

  it('opens the last used conversation from a new one', async () => {
    await openThree();
    await click('new');
    await pressTab();
    expect(shown()).toBe('transcript c');
  });

  it('skips an archived conversation', async () => {
    await openThree({ archivedAt: 5 });
    await pressTab();
    expect(shown()).toBe('transcript a');
  });

  it('skips a deleted conversation', async () => {
    await openThree();
    lists[A] = deferred();
    await sendEvent({ type: 'deleted', conversationId: 'b' });
    await settle(() =>
      lists[A].resolve(['a', 'c', 'd'].map((id) => conversation(id, A)))
    );
    await pressTab();
    expect(shown()).toBe('transcript a');
  });

  it('keeps each draft with its conversation, and the focus in the composer', async () => {
    await openThree();
    await type('for c');
    await pressTab({}, screen.getByText('edit'));
    const draft = screen.getByLabelText<HTMLTextAreaElement>('draft');
    expect(draft.value).toBe('');
    expect(draft).toHaveFocus();
    await releaseCtrl();
    await pressTab();
    expect(draft.value).toBe('for c');
  });

  it('stays on the only conversation, and in the workspace', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a', A)]));
    await click('row a');
    expect(await pressTab()).toEqual({ reachesMenu: false });
    expect(shown()).toBe('transcript a');
  });

  it('leaves the key alone outside the agent, and with other modifiers', async () => {
    await openThree();
    const inMenu = { reachesMenu: true };
    expect(await pressTab({}, document.body)).toEqual(inMenu);
    expect(await pressTab({ ctrlKey: false })).toEqual(inMenu);
    expect(await pressTab({ ctrlKey: false, metaKey: true })).toEqual(inMenu);
    expect(await pressTab({ altKey: true })).toEqual(inMenu);
    expect(shown()).toBe('transcript c');
  });

  it('leaves the key to the next workspace when the switch is off', async () => {
    const store = await openThree();
    await act(async () => {
      store.dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { recentConversationKeys: false },
      });
    });
    expect(await pressTab()).toEqual({ reachesMenu: true });
    expect(shown()).toBe('transcript c');
  });
});

describe('AgentView kept-out mark of the open conversation', () => {
  const MARK = 'agent.conversationMenu.keptOut';

  it('shows the mark while the conversation is kept out, and drops it at once when the user lets it in', async () => {
    await renderView();
    await settle(() =>
      lists[A].resolve([{ ...conversation('a1', A), keptOut: true as const }])
    );
    await click('row a1');
    expect(screen.getByLabelText(MARK)).toBeInTheDocument();

    lists[A] = deferred();
    await sendEvent({ type: 'updated', conversationId: 'a1' });
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    expect(screen.queryByLabelText(MARK)).toBeNull();
  });

  it('shows no mark on a conversation that is not kept out', async () => {
    await renderView();
    await settle(() => lists[A].resolve([conversation('a1', A)]));
    await click('row a1');
    expect(screen.queryByLabelText(MARK)).toBeNull();
  });
});
