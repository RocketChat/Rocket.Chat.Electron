import {
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';

import type { AgentConversation, AgentSettings } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { ConversationList } from './ConversationList';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

let mockAgentSettings: Partial<AgentSettings> = {};
let mockActivity: Record<string, { workspaceUrl: string; state: string }> = {};
jest.mock('react-redux', () => ({
  useSelector: (select: (state: unknown) => unknown) =>
    select({ agentActivity: mockActivity, agentSettings: mockAgentSettings }),
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(() => Promise.resolve([])),
}));

let mockIsTodoListEnabled = true;
jest.mock('../../../todos/ui/useTodos', () => ({
  useTodos: () => [],
  useIsTodoListEnabled: () => mockIsTodoListEnabled,
}));

const renderList = (
  fill: boolean,
  todoList?: ReactNode,
  conversations: AgentConversation[] = [],
  rename: Partial<ComponentProps<typeof ConversationList>> = {}
) =>
  render(
    <ConversationList
      todoList={todoList}
      tab={todoList ? 'todos' : undefined}
      workspaces={[]}
      workspaceUrl='https://chat.example.com/'
      conversations={conversations}
      selectedId={null}
      onSelect={jest.fn()}
      onMenu={jest.fn()}
      renamingId={null}
      onRename={jest.fn()}
      onCancelRename={jest.fn()}
      onNew={jest.fn()}
      statuses={{}}
      fill={fill}
      setupStep={<p>log in as the token user</p>}
      {...rename}
    />
  );

describe('ConversationList setup step', () => {
  it('says in the side panel why the list is empty, as the list covers the conversation', () => {
    renderList(true);

    expect(screen.getByText('log in as the token user')).toBeInTheDocument();
    expect(screen.queryByText('agent.noConversations')).not.toBeInTheDocument();
  });

  it('keeps the plain empty list beside the conversation, which shows the step', () => {
    renderList(false);

    expect(screen.getByText('agent.noConversations')).toBeInTheDocument();
    expect(
      screen.queryByText('log in as the token user')
    ).not.toBeInTheDocument();
  });
});

describe('ConversationList with the To-do list', () => {
  afterEach(() => {
    mockIsTodoListEnabled = true;
  });

  it('shows the To-do tab and the To-do list while the list is on', () => {
    renderList(false, <p>the To-do items</p>);

    expect(screen.getByText('todos.title')).toBeInTheDocument();
    expect(screen.getByText('the To-do items')).toBeInTheDocument();
  });

  it('shows only the conversations while the user has the To-do list off', () => {
    mockIsTodoListEnabled = false;
    renderList(false, <p>the To-do items</p>);

    expect(screen.queryByText('todos.title')).not.toBeInTheDocument();
    expect(screen.queryByText('the To-do items')).not.toBeInTheDocument();
    expect(
      screen.getByPlaceholderText('agent.search.placeholder')
    ).toBeInTheDocument();
  });
});

describe('ConversationList order', () => {
  afterEach(() => {
    mockActivity = {};
  });

  const titles = () =>
    screen
      .getAllByRole('listitem')
      .map((item) => /pinned|waits|plain/.exec(item.textContent ?? '')?.[0]);
  const conversations = ['pinned', 'plain', 'waits'].map((title, index) => ({
    id: title,
    title,
    workspaceUrl: 'https://chat.example.com/',
    agent: 'claude',
    pinnedAt: index === 0 ? 1 : null,
    updatedAt: 10 - index,
  })) as unknown as AgentConversation[];

  it('shows a conversation that waits for the user before the pinned ones', () => {
    mockActivity = {
      waits: { workspaceUrl: 'https://chat.example.com/', state: 'waiting' },
    };
    renderList(false, undefined, conversations);
    expect(titles()).toEqual(['waits', 'pinned', 'plain']);
  });

  it('keeps the given order when none waits', () => {
    mockActivity = {
      waits: { workspaceUrl: 'https://chat.example.com/', state: 'working' },
    };
    renderList(false, undefined, conversations);
    expect(titles()).toEqual(['pinned', 'plain', 'waits']);
  });
});

describe('ConversationList rename', () => {
  it('leaves Enter and Escape to an input method that composes', () => {
    const onRename = jest.fn();
    const onCancelRename = jest.fn();
    const conversation = {
      id: 'c1',
      title: 'old',
      agent: 'claude',
    } as unknown as AgentConversation;
    renderList(false, undefined, [conversation], {
      renamingId: 'c1',
      onRename,
      onCancelRename,
    });
    const field = screen.getByDisplayValue('old');
    const press = (key: string, isComposing: boolean) =>
      fireEvent(field, createEvent.keyDown(field, { key, isComposing }));

    press('Enter', true);
    press('Escape', true);
    expect(onRename).not.toHaveBeenCalled();
    expect(onCancelRename).not.toHaveBeenCalled();

    press('Enter', false);
    expect(onRename).toHaveBeenCalledWith('c1', 'old');
  });
});

describe('ConversationList search', () => {
  it('gives the words of the search only for a conversation whose messages have them', async () => {
    const conversation = (id: string) =>
      ({
        id,
        title: `${id} budget`,
        agent: 'claude',
        updatedAt: 1,
      }) as AgentConversation;
    jest
      .mocked(invoke)
      .mockResolvedValue([{ conversationId: 'text', snippet: 'the budget' }]);
    const onSelect = jest.fn();
    renderList(true, undefined, [conversation('text'), conversation('title')], {
      onSelect,
    });
    fireEvent.change(screen.getByLabelText('agent.search.placeholder'), {
      target: { value: 'budget' },
    });
    await screen.findByText(/^the/);

    fireEvent.click(screen.getByText('text budget'));
    fireEvent.click(screen.getByText('title budget'));
    expect(onSelect.mock.calls).toEqual([['text', 'budget'], ['title']]);
  });
});

describe('ConversationList archive', () => {
  afterEach(() => {
    mockAgentSettings = {};
  });

  const conversations = ['kept', 'put away'].map((title, index) => ({
    id: title,
    title,
    agent: 'claude',
    pinnedAt: null,
    archivedAt: index ? 5 : null,
    updatedAt: 1,
  })) as unknown as AgentConversation[];
  const titles = () =>
    screen
      .queryAllByRole('listitem')
      .map((item) => /kept|put away/.exec(item.textContent ?? '')?.[0]);
  const search = (value: string) =>
    fireEvent.change(screen.getByLabelText('agent.search.placeholder'), {
      target: { value },
    });

  it('keeps an archived conversation out of the list and shows it in the Archived view', () => {
    renderList(true, undefined, conversations);
    expect(titles()).toEqual(['kept']);

    fireEvent.click(screen.getByText('agent.archived.open'));
    expect(titles()).toEqual(['put away']);

    fireEvent.click(screen.getByText('agent.archived.back'));
    expect(titles()).toEqual(['kept']);
  });

  it('finds an archived conversation from the list and marks it', () => {
    renderList(true, undefined, conversations);
    search('e');
    const [kept] = screen.getAllByRole('listitem');
    expect(titles()).toEqual(['kept']);
    expect(within(kept).queryByLabelText('agent.archived.title')).toBeNull();

    search('put');
    expect(titles()).toEqual(['put away']);
    expect(
      within(screen.getByRole('listitem')).getByLabelText(
        'agent.archived.title'
      )
    ).toBeInTheDocument();
  });

  it('goes back to the list when the last archived conversation is restored', () => {
    const list = (shown: AgentConversation[]) => (
      <ConversationList
        workspaces={[]}
        workspaceUrl='https://chat.example.com/'
        conversations={shown}
        selectedId={null}
        onSelect={jest.fn()}
        onMenu={jest.fn()}
        renamingId={null}
        onRename={jest.fn()}
        onCancelRename={jest.fn()}
        onNew={jest.fn()}
        statuses={{}}
      />
    );
    const { rerender } = render(list(conversations));
    fireEvent.click(screen.getByText('agent.archived.open'));
    rerender(
      list(conversations.map((item) => ({ ...item, archivedAt: null })))
    );

    expect(titles()).toEqual(['kept', 'put away']);
    expect(screen.queryByText(/agent\.archived/)).not.toBeInTheDocument();
  });

  it('says that every conversation is archived, not that there is none', () => {
    renderList(false, undefined, [conversations[1]]);
    expect(screen.getByText('agent.archived.all')).toBeInTheDocument();
    expect(screen.queryByText('agent.noConversations')).toBeNull();
  });

  it('shows every conversation in the list while its switch is off', () => {
    mockAgentSettings = { archiveConversations: false };
    renderList(true, undefined, conversations);

    expect(titles()).toEqual(['kept', 'put away']);
    expect(screen.queryByText(/agent\.archived/)).not.toBeInTheDocument();
    search('put');
    expect(screen.queryByLabelText('agent.archived.title')).toBeNull();
  });
});

describe('ConversationList needs you', () => {
  afterEach(() => {
    mockAgentSettings = {};
    mockActivity = {};
  });

  const conversations = ['idle', 'first asks', 'second asks', 'stored'].map(
    (title, index) => ({
      id: title,
      title,
      agent: 'claude',
      pinnedAt: null,
      archivedAt: index === 3 ? 5 : null,
      updatedAt: 1,
    })
  ) as unknown as AgentConversation[];
  const waitingOn = (...ids: string[]) =>
    Object.fromEntries(
      ids.map((id) => [
        id,
        { workspaceUrl: 'https://chat.example.com/', state: 'waiting' },
      ])
    );
  const titles = () =>
    screen
      .queryAllByRole('listitem')
      .map(
        (item) =>
          /first asks|second asks|idle|stored/.exec(item.textContent ?? '')?.[0]
      );
  const filter = () =>
    screen.getByRole('button', { name: /agent\.needsYou\.open/ });
  const queryFilter = () =>
    screen.queryByRole('button', { name: /agent\.needsYou\.open/ });
  const list = () => (
    <ConversationList
      workspaces={[]}
      workspaceUrl='https://chat.example.com/'
      conversations={conversations}
      selectedId={null}
      onSelect={jest.fn()}
      onMenu={jest.fn()}
      renamingId={null}
      onRename={jest.fn()}
      onCancelRename={jest.fn()}
      onNew={jest.fn()}
      statuses={{}}
      fill
    />
  );

  it('shows a Needs you filter with the count of the conversations that wait for the user', () => {
    mockActivity = waitingOn('first asks', 'second asks');
    render(list());

    expect(filter()).toHaveTextContent('2');
  });

  it('keeps the count on the line of the Needs you text', () => {
    mockActivity = waitingOn('first asks', 'second asks');
    render(list());

    // A badge is a block, so only a flex row keeps it from the cut second line of the button.
    const row = screen.getByText('agent.needsYou.open', { exact: false });
    expect(row).toContainElement(screen.getByText('2'));
    expect(getComputedStyle(row).display).toBe('flex');
  });

  it('shows only the conversations that wait while the filter is on', () => {
    mockActivity = waitingOn('first asks', 'second asks');
    render(list());

    fireEvent.click(filter());
    expect(titles()).toEqual(['first asks', 'second asks']);
    expect(filter()).toHaveAttribute('aria-pressed', 'true');
  });

  it('counts one fewer after one answer, and the filter keeps showing the rest', () => {
    mockActivity = waitingOn('first asks', 'second asks');
    const { rerender } = render(list());
    fireEvent.click(filter());

    mockActivity = waitingOn('first asks');
    rerender(list());
    expect(filter()).toHaveTextContent('1');
    expect(titles()).toEqual(['first asks']);
  });

  it('removes the filter at none and gives the full list back, also while the filter was on', () => {
    mockActivity = waitingOn('first asks', 'second asks');
    const { rerender } = render(list());
    fireEvent.click(filter());

    mockActivity = {};
    rerender(list());
    expect(queryFilter()).toBeNull();
    expect(titles()).toEqual(['idle', 'first asks', 'second asks']);

    mockActivity = waitingOn('idle');
    rerender(list());
    expect(filter()).toHaveAttribute('aria-pressed', 'false');
    expect(titles()).toEqual(['idle', 'first asks', 'second asks']);
  });

  it('keeps the search and the Archived view working beside the filter', () => {
    mockActivity = waitingOn('first asks', 'second asks');
    render(list());
    fireEvent.click(filter());

    const search = (value: string) =>
      fireEvent.change(screen.getByLabelText('agent.search.placeholder'), {
        target: { value },
      });
    search('idle');
    expect(titles()).toEqual([]);
    search('');
    expect(titles()).toEqual(['first asks', 'second asks']);

    fireEvent.click(screen.getByText('agent.archived.open'));
    expect(titles()).toEqual(['stored']);
    expect(filter()).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows every conversation in the list, with no filter, while its switch is off', () => {
    mockAgentSettings = { needsYouFilter: false };
    mockActivity = waitingOn('first asks', 'second asks');
    render(list());

    expect(queryFilter()).toBeNull();
    expect(titles()).toEqual(['first asks', 'second asks', 'idle']);
  });
});

describe('ConversationList with the runs of a scheduled task', () => {
  afterEach(() => {
    mockAgentSettings = {};
    mockActivity = {};
  });

  const conversation = (
    id: string,
    updatedAt: number,
    changes: Partial<AgentConversation> = {}
  ) =>
    ({
      id,
      title: id,
      agent: 'claude',
      pinnedAt: null,
      archivedAt: null,
      updatedAt,
      ...changes,
    }) as unknown as AgentConversation;
  const run = (
    id: string,
    updatedAt: number,
    changes: Partial<AgentConversation> = {}
  ) => conversation(id, updatedAt, { scheduledTaskId: 'task', ...changes });
  const conversations = [
    conversation('mine', 9),
    run('run 3', 8),
    conversation('other', 7),
    run('run 2', 6),
    run('run 1', 5),
  ];
  // The name of the task differs from the title of each run, which the user can change.
  const withTask = {
    scheduledTaskList: [
      { id: 'task', prompt: 'Daily report\nwith details' },
    ] as AgentSettings['scheduledTaskList'],
  };
  /** The rows in the order of the screen, by their spoken name. */
  const rows = () =>
    screen
      .queryAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? '')
      .filter((label) => /^(mine|other|run|Daily)/.test(label));
  const entry = () => screen.getByRole('button', { name: /agent\.taskRuns/ });
  const working = (state: string) => ({
    workspaceUrl: 'https://chat.example.com/',
    state,
  });

  it('shows the runs as one entry, which opens them newest first and closes them', () => {
    mockAgentSettings = withTask;
    const onSelect = jest.fn();
    // The list puts a waiting run first; the entry keeps the order of time.
    mockActivity = { 'run 1': working('waiting') };
    renderList(true, undefined, conversations, { onSelect });
    expect(rows()).toEqual([
      'Daily report, agent.taskRuns, agent.activity.waiting',
      'mine',
      'other',
    ]);
    expect(entry()).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(entry());
    expect(entry()).toHaveAttribute('aria-expanded', 'true');
    expect(onSelect).not.toHaveBeenCalled();
    const runs = within(screen.getByRole('list', { name: 'Daily report' }));
    expect(
      runs
        .getAllByRole('listitem')
        .map((item) => /run \d/.exec(item.textContent ?? '')?.[0])
    ).toEqual(['run 3', 'run 2', 'run 1']);
    fireEvent.click(runs.getByText('run 2'));
    expect(onSelect).toHaveBeenCalledWith('run 2');

    fireEvent.click(entry());
    expect(rows()).toHaveLength(3);
  });

  it.each([
    [['working', 'unread'], 'agent.activity.unread'],
    [['unread', 'waiting'], 'agent.activity.waiting'],
    [['unread', 'cut'], 'agent.activity.cut'],
  ])('marks the closed entry for runs that are %j', (states, label) => {
    mockActivity = Object.fromEntries(
      states.map((state, index) => [`run ${index + 1}`, working(state)])
    );
    renderList(true, undefined, conversations);

    expect(entry()).toHaveAccessibleName(`run 3, agent.taskRuns, ${label}`);
  });

  it('finds each run with the search', () => {
    renderList(true, undefined, conversations);
    fireEvent.change(screen.getByLabelText('agent.search.placeholder'), {
      target: { value: 'run' },
    });

    expect(rows()).toEqual(['run 3', 'run 2', 'run 1']);
  });

  it('keeps a pinned run and an archived run out of the entry', () => {
    renderList(true, undefined, [
      run('run 5', 1, { pinnedAt: 3 }),
      ...conversations,
      run('run 0', 1, { archivedAt: 4 }),
    ]);
    expect(rows()).toEqual(['run 5', 'mine', 'run 3, agent.taskRuns', 'other']);
    fireEvent.click(entry());
    expect(
      within(screen.getByRole('list', { name: 'run 3' })).getAllByRole(
        'listitem'
      )
    ).toHaveLength(3);

    fireEvent.click(screen.getByText('agent.archived.open'));
    expect(rows()).toEqual(['run 0']);
  });

  it('keeps the runs of a deleted task together, and two tasks apart', () => {
    mockAgentSettings = withTask;
    renderList(true, undefined, [
      ...conversations,
      run('run old 2', 2, { scheduledTaskId: 'deleted' }),
      run('run old 1', 1, { scheduledTaskId: 'deleted' }),
    ]);

    expect(rows()).toEqual([
      'mine',
      'Daily report, agent.taskRuns',
      'other',
      'run old 2, agent.taskRuns',
    ]);
  });

  it('shows a single run as its own row', () => {
    renderList(true, undefined, conversations.slice(0, 3));

    expect(rows()).toEqual(['mine', 'run 3', 'other']);
  });

  it('comes back open around the run that the user reads', () => {
    renderList(true, undefined, conversations, { selectedId: 'run 2' });

    expect(entry()).toHaveAttribute('aria-expanded', 'true');
    expect(entry()).not.toHaveAttribute('aria-current');
    fireEvent.click(entry());
    expect(entry()).toHaveAttribute('aria-current', 'true');
  });

  it('opens the entry for the rename of a run', () => {
    renderList(true, undefined, conversations, { renamingId: 'run 1' });

    expect(screen.getByLabelText('agent.conversationMenu.rename')).toHaveValue(
      'run 1'
    );
  });

  it('shows one row for each run while its switch is off', () => {
    mockAgentSettings = { ...withTask, groupTaskRuns: false };
    renderList(true, undefined, conversations);

    expect(rows()).toEqual(['mine', 'run 3', 'other', 'run 2', 'run 1']);
  });
});
