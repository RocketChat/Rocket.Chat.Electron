import { fireEvent, render, screen } from '@testing-library/react';

import { ScheduledMessages } from './ScheduledMessages';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));

const message = {
  conversationId: 'C1',
  proposalId: 'P1',
  room: 'general',
  text: 'Hello team',
  sendAt: new Date('2026-12-21T10:00:00').getTime(),
  notSent: false,
};

describe('ScheduledMessages', () => {
  it('lists each message, opens its conversation and cancels it', () => {
    const onSelect = jest.fn();
    const onCancel = jest.fn();
    const missed = { ...message, proposalId: 'P2', notSent: true };
    render(
      <ScheduledMessages
        messages={[message, missed]}
        onSelect={onSelect}
        onCancel={onCancel}
      />
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByText('agent.scheduled.notSent')).toHaveLength(1);
    fireEvent.click(screen.getAllByText('general')[0]);
    expect(onSelect).toHaveBeenCalledWith('C1');
    fireEvent.click(
      screen.getAllByRole('button', { name: 'agent.scheduled.cancel' })[1]
    );
    expect(onCancel).toHaveBeenCalledWith(missed);
  });

  it('shows nothing with no message', () => {
    const { container } = render(
      <ScheduledMessages
        messages={[]}
        onSelect={jest.fn()}
        onCancel={jest.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
