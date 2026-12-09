import { render, screen } from '@testing-library/react';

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

jest.mock('../../../todos/ui/useTodos', () => ({
  useTodos: () => [],
  useIsTodoListEnabled: () => true,
}));

const renderList = (fill: boolean) =>
  render(
    <ConversationList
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
