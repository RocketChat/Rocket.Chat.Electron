import { AgentView } from '.';
import type {
  AgentConversation,
  AgentProviderStatus,
} from '../../../agent/common';
import { AGENT_CREDENTIALS_SAVED } from '../../../agent/common';
import { handle, invoke } from '../../../ipc/renderer';
import { act, fireEvent, renderWithStore, screen } from '../../test-utils';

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
    onSelect: (id: string) => void;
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
      <button onClick={onNew}>new</button>
    </div>
  ),
}));

jest.mock('./Composer', () => ({
  Composer: ({
    text,
    onTextChange,
    onSend,
  }: {
    text: string;
    onTextChange: (text: string) => void;
    onSend: () => void;
  }) => (
    <>
      <textarea
        aria-label='draft'
        value={text}
        onChange={(event) => onTextChange(event.target.value)}
      />
      <button onClick={onSend}>send</button>
    </>
  ),
}));

jest.mock('./TranscriptLog', () => ({
  TranscriptLog: ({ conversationId }: { conversationId: string }) => (
    <div>{`transcript ${conversationId}`}</div>
  ),
}));

const A = 'https://a.example.com';
const B = 'https://b.example.com';

const conversation = (id: string, workspaceUrl: string): AgentConversation => ({
  id,
  workspaceUrl,
  title: id,
  agent: 'claude',
  runtimeMode: 'approval-required',
  model: null,
  pinnedAt: null,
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
let creation: ReturnType<typeof deferred<AgentConversation>>;
let providerStatuses: AgentProviderStatus[];

beforeEach(() => {
  localStorage.clear();
  lists = { [A]: deferred(), [B]: deferred() };
  creation = deferred();
  providerStatuses = [];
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
        return Promise.resolve(true);
      case 'agent/prompt':
        return Promise.resolve({ ok: true });
      case 'agent/provider-status':
        return Promise.resolve(providerStatuses);
      case 'agent/get-entries':
      case 'agent/get-config':
        return Promise.resolve([]);
      default:
        return Promise.resolve(null);
    }
  }) as typeof invoke);
});

const renderView = async () => {
  const { store } = renderWithStore(<AgentView defaultWorkspaceUrl={A} />, {
    preloadedState: {
      servers: [
        { url: A, title: 'A', agentCredentials: { userId: 'u1', token: 'x' } },
        { url: B, title: 'B', agentCredentials: { userId: 'u1', token: 'x' } },
      ],
    },
  });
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

describe('AgentView send', () => {
  it('empties the draft of a new conversation once it is sent', async () => {
    await renderView();
    await type('hello');
    await click('send');
    await settle(() => creation.resolve(conversation('a-new', A)));

    await click('new');

    expect(screen.getByLabelText('draft')).toHaveValue('');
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

describe('AgentView drafts', () => {
  it('shows the draft of a new conversation only to the user who wrote it', async () => {
    const store = await renderView();
    await type('a secret');
    const saveToken = (userId: string) =>
      settle(() =>
        store.dispatch({
          type: AGENT_CREDENTIALS_SAVED,
          payload: { url: A, agentCredentials: { userId, token: 'y' } },
        })
      );

    await saveToken('u2');
    expect(screen.getByLabelText('draft')).toHaveValue('');

    await saveToken('u1');
    expect(screen.getByLabelText('draft')).toHaveValue('a secret');
  });

  it('shows the draft that the other agent window saves', async () => {
    await renderView();

    await settle(() => {
      localStorage.setItem(
        'agent-drafts',
        JSON.stringify({ [`new:${A}:u1`]: { text: 'from the other window' } })
      );
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'agent-drafts' })
      );
    });

    expect(screen.getByLabelText('draft')).toHaveValue('from the other window');
  });
});

describe('AgentView agent', () => {
  it('starts a new conversation with the default agent and access', async () => {
    await renderView();
    await type('hello');
    await click('send');

    expect(invoke).toHaveBeenCalledWith(
      'agent/create-conversation',
      A,
      'hello',
      'claude',
      'approval-required'
    );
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
      'approval-required'
    );
    expect(invoke).toHaveBeenCalledWith('agent/get-config', 'grok');
  });
});
