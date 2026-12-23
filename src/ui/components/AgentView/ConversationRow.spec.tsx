import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';

import type { AgentConversation } from '../../../agent/common';
import { ConversationRow } from './ConversationRow';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('react-redux', () => ({ useSelector: jest.fn() }));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

const conversation = {
  id: 'c1',
  title: 'Summarize what was said here.',
  agent: 'claude',
  model: null,
  pinnedAt: null,
  archivedAt: null,
  instructions: null,
  place: {
    link: 'https://chat.example.com/channel/react-native',
    label: 'react-native',
  },
  preview: 'Two questions are open.',
  updatedAt: Date.now(),
} as unknown as AgentConversation;

const renderRow = (props: Partial<ComponentProps<typeof ConversationRow>>) => {
  const onSelect = jest.fn();
  const onMenu = jest.fn();
  render(
    <ConversationRow
      conversation={conversation}
      status={undefined}
      activity={undefined}
      isSelected={false}
      onSelect={onSelect}
      onMenu={onMenu}
      {...props}
    />
  );
  return { onSelect, onMenu };
};

describe('ConversationRow', () => {
  it('tells conversations with the same title apart by the room and the last answer', () => {
    renderRow({});
    expect(
      screen.getByText('react-native: Two questions are open.')
    ).toBeInTheDocument();
  });

  it('shows what the conversation waits for in place of the last answer', () => {
    renderRow({ activity: 'waiting' });
    expect(screen.getByText('agent.activity.waiting')).toBeInTheDocument();
    expect(screen.queryByText(/Two questions/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Summarize what was said here., agent.activity.waiting',
      })
    ).toBeInTheDocument();
  });

  it('marks a conversation whose answer the app cut, until the mark goes', () => {
    renderRow({ activity: 'cut' });
    expect(
      screen.getByRole('button', {
        name: 'Summarize what was said here., agent.activity.cut',
      })
    ).toBeInTheDocument();
  });

  it('marks a conversation that a scheduled task started, and no other', () => {
    renderRow({ conversation: { ...conversation, scheduledTaskId: 't1' } });
    expect(screen.getByLabelText('agent.scheduledMark')).toBeInTheDocument();
  });

  it('shows no schedule mark on a conversation that the user started', () => {
    renderRow({});
    expect(screen.queryByLabelText('agent.scheduledMark')).toBeNull();
  });

  it('says and shows that a conversation is kept out, but not on the entry of its task', () => {
    const keptOut = {
      conversation: { ...conversation, keptOut: true as const },
    };
    renderRow(keptOut);
    expect(
      screen.getByRole('button', {
        name: 'Summarize what was said here., agent.conversationMenu.keptOut',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText('agent.conversationMenu.keptOut')
    ).toBeInTheDocument();
    cleanup();

    renderRow({ ...keptOut, runs: { count: 2, isOpen: false } });
    expect(
      screen.queryByLabelText(/agent.conversationMenu.keptOut/)
    ).not.toBeInTheDocument();
  });

  it('opens its menu from the button and from a right-click, without opening the conversation', () => {
    const { onSelect, onMenu } = renderRow({});
    fireEvent.click(
      screen.getByRole('button', { name: /^agent.conversationMenu.open/ })
    );
    fireEvent.contextMenu(screen.getByText(conversation.title));
    expect(onMenu.mock.calls).toEqual([['c1'], ['c1']]);
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText(conversation.title));
    expect(onSelect).toHaveBeenCalledWith('c1');
  });
});
