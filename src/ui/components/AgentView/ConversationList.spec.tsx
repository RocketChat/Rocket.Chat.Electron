import { createEvent, fireEvent, render, screen } from '@testing-library/react';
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

let mockActivity: Record<string, { workspaceUrl: string; state: string }> = {};
jest.mock('react-redux', () => ({
  useSelector: (select: (state: unknown) => unknown) =>
    select({ agentActivity: mockActivity }),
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
