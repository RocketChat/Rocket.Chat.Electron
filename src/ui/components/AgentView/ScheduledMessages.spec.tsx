import { fireEvent, render, screen, within } from '@testing-library/react';

import { ScheduledMessages } from './ScheduledMessages';
import { scheduledTime } from './scheduledTime';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { time?: string }) =>
      key === 'agent.proposal.scheduled' ? `${key} ${values?.time}` : key,
    i18n: { language: 'en' },
  }),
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
        onChangeTime={jest.fn()}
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

  it('changes the time of a message that waits, and keeps it on request', () => {
    const onCancel = jest.fn();
    const onChangeTime = jest.fn();
    const waiting = {
      ...message,
      sendAt: new Date('2999-01-01T10:00').getTime(),
    };
    render(
      <ScheduledMessages
        messages={[waiting, { ...message, proposalId: 'P2', notSent: true }]}
        onSelect={jest.fn()}
        onCancel={onCancel}
        onChangeTime={onChangeTime}
      />
    );

    // Only one: a missed message gets its new time on its card.
    const change = screen.getByRole('button', {
      name: 'agent.proposal.changeTime',
    });
    const time = scheduledTime(waiting.sendAt, 'en', undefined);
    expect(screen.getByText(time)).toBeInTheDocument();
    fireEvent.click(change);
    const field = screen.getByLabelText('agent.proposal.sendAt');
    expect(field).toHaveValue('2999-01-01T10:00');
    // The row says that its time is the scheduled one, and the picker writes its time the same way.
    expect(
      screen.getByText(`agent.proposal.scheduled ${time}`)
    ).toBeInTheDocument();
    expect(screen.getByText(time)).toBeInTheDocument();

    fireEvent.change(field, { target: { value: '2999-01-02T10:00' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.proposal.leaveTime' })
    );
    expect(screen.getByText(time)).toBeInTheDocument();
    expect(field).not.toBeInTheDocument();
    expect(change).toHaveFocus();
    expect(onChangeTime).not.toHaveBeenCalled();

    fireEvent.click(change);
    fireEvent.change(screen.getByLabelText('agent.proposal.sendAt'), {
      target: { value: '2999-01-02T10:00' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.proposal.saveTime' })
    );
    expect(onChangeTime.mock.calls).toEqual([
      [waiting, new Date('2999-01-02T10:00').getTime()],
    ]);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('offers no cancel beside the open time picker, and offers it again after', () => {
    const onCancel = jest.fn();
    render(
      <ScheduledMessages
        messages={[message, { ...message, proposalId: 'P2', room: 'random' }]}
        onSelect={jest.fn()}
        onCancel={onCancel}
        onChangeTime={jest.fn()}
      />
    );
    const [first, second] = screen.getAllByRole('listitem');
    const change = within(first).getByRole('button', {
      name: 'agent.proposal.changeTime',
    });
    const cancelIn = (row: HTMLElement) =>
      within(row).queryByRole('button', { name: 'agent.scheduled.cancel' });

    fireEvent.click(change);
    expect(cancelIn(first)).not.toBeInTheDocument();
    expect(cancelIn(second)).toBeInTheDocument();

    fireEvent.click(change);
    fireEvent.click(cancelIn(first) as HTMLElement);
    expect(onCancel.mock.calls).toEqual([[message]]);
  });

  it('shows nothing with no message', () => {
    const { container } = render(
      <ScheduledMessages
        messages={[]}
        onSelect={jest.fn()}
        onCancel={jest.fn()}
        onChangeTime={jest.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
