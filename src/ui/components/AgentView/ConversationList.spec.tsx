import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

import { ConversationList } from './ConversationList';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('react-redux', () => ({
  useSelector: (select: (state: unknown) => unknown) =>
    select({ agentActivity: {} }),
}));

jest.mock('../../../ipc/renderer', () => ({
  invoke: jest.fn(() => Promise.resolve([])),
}));

let mockIsTodoListEnabled = true;
jest.mock('../../../todos/ui/useTodos', () => ({
  useTodos: () => [],
  useIsTodoListEnabled: () => mockIsTodoListEnabled,
}));

const renderList = (fill: boolean, todoList?: ReactNode) =>
  render(
    <ConversationList
      todoList={todoList}
      tab={todoList ? 'todos' : undefined}
      workspaces={[]}
      workspaceUrl='https://chat.example.com/'
      conversations={[]}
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
