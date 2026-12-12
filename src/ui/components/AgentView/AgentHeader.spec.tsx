import { render, screen } from '@testing-library/react';

import { AgentHeader } from './AgentHeader';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let mockIsTodoListEnabled = true;
jest.mock('../../../todos/ui/useTodos', () => ({
  useIsTodoListEnabled: () => mockIsTodoListEnabled,
}));

const renderPanelList = () =>
  render(
    <AgentHeader
      title={undefined}
      tabs={<p>the list tabs</p>}
      isPanelList
      isPanelConversation={false}
      onOpenList={jest.fn()}
      onNew={jest.fn()}
      actions={null}
    />
  );

describe('AgentHeader of the side panel list', () => {
  afterEach(() => {
    mockIsTodoListEnabled = true;
  });

  it('shows the list tabs in place of the title while the To-do list is on', () => {
    renderPanelList();

    expect(screen.getByText('the list tabs')).toBeInTheDocument();
    expect(screen.queryByText('agent.conversations')).not.toBeInTheDocument();
  });

  it('shows the title again while the user has the To-do list off', () => {
    mockIsTodoListEnabled = false;
    renderPanelList();

    expect(screen.getByText('agent.conversations')).toBeInTheDocument();
    expect(screen.queryByText('the list tabs')).not.toBeInTheDocument();
  });
});
