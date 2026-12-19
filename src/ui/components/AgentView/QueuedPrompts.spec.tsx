import { fireEvent, render, screen } from '@testing-library/react';

import { QueuedPrompts } from './QueuedPrompts';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const queued = [{ id: 'q1', input: { text: 'first' } as never }];

describe('QueuedPrompts', () => {
  it('shows Paused with Resume queue while a stop holds the queue', () => {
    const onResume = jest.fn();
    render(
      <QueuedPrompts
        queued={queued}
        isPaused
        onResume={onResume}
        onEdit={jest.fn()}
        onRemove={jest.fn()}
        isWorking={false}
        canQueue
      />
    );
    expect(screen.getByText('agent.queue.paused')).toBeTruthy();
    expect(screen.getByText('agent.queue.pausedHint')).toBeTruthy();
    expect(screen.queryByText('agent.queue.startsAfter')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'agent.queue.resume' }));
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it('shows no pause controls when the queue runs', () => {
    render(
      <QueuedPrompts
        queued={queued}
        onEdit={jest.fn()}
        onRemove={jest.fn()}
        isWorking
        canQueue
      />
    );
    expect(screen.queryByText('agent.queue.paused')).toBeNull();
    expect(screen.getByText(/agent.queue.startsAfter/)).toBeTruthy();
  });

  it('offers Send now on each queued row but the one in the composer', () => {
    const onSendNow = jest.fn();
    render(
      <QueuedPrompts
        queued={[...queued, { id: 'q2', input: { text: 'second' } as never }]}
        editingId='q1'
        onEdit={jest.fn()}
        onRemove={jest.fn()}
        onSendNow={onSendNow}
        isWorking
        canQueue
      />
    );
    const buttons = screen.getAllByRole('button', {
      name: 'agent.queue.sendNow',
    });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onSendNow).toHaveBeenCalledWith('q2');
  });
});
