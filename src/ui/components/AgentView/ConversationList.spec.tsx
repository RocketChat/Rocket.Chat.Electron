import {
  createEvent,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';

import type { AgentConversation } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { ConversationList } from './ConversationList';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

let mockAgentSettings: { archiveConversations?: boolean } = {};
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
