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
      name: 'agent.queue.stopAndSendNow',
    });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(onSendNow).toHaveBeenCalledWith('q2');
  });

  it('says Send now stops the running answer, and uses a glyph that differs from composer Send', () => {
    const list = (isWorking: boolean) => (
      <QueuedPrompts
        queued={queued}
        onEdit={jest.fn()}
        onRemove={jest.fn()}
        onSendNow={jest.fn()}
        isWorking={isWorking}
        canQueue
      />
    );
    const { rerender } = render(list(true));
    const working = screen.getByRole('button', {
      name: 'agent.queue.stopAndSendNow',
    });
    expect(working.getAttribute('title')).toBe('agent.queue.stopAndSendNow');
    expect(working.innerHTML).not.toContain('\u2329');
    expect(working.innerHTML).toContain('\ue107');
    expect(
      screen.queryByRole('button', { name: 'agent.queue.sendNow' })
    ).toBeNull();
    rerender(list(false));
    const idle = screen.getByRole('button', { name: 'agent.queue.sendNow' });
    expect(idle.getAttribute('title')).toBe('agent.queue.sendNow');
    expect(idle.innerHTML).toContain('\ue107');
  });

  it('hides the place, move and Send now until hover or focus, and keeps them in the Tab order', () => {
    render(
      <QueuedPrompts
        queued={[
          ...queued,
          { id: 'q2', input: { text: 'second' } as never },
          { id: 'q3', input: { text: 'third' } as never },
        ]}
        onEdit={jest.fn()}
        onMove={jest.fn()}
        onRemove={jest.fn()}
        onSendNow={jest.fn()}
        isWorking
        canQueue
      />
    );
    const row = screen.getAllByRole('listitem')[1];
    const byName = (name: string) =>
      row.querySelector<HTMLElement>(`button[aria-label="${name}"]`)!;
    for (const name of [
      'agent.queue.moveUp',
      'agent.queue.moveDown',
      'agent.queue.stopAndSendNow',
    ]) {
      const button = byName(name);
      const group = button.closest<HTMLElement>('[data-queue-hover]');
      expect(group).not.toBeNull();
      expect(getComputedStyle(group!).clipPath).toBe('inset(50%)');
      expect(button.tabIndex).toBe(0);
    }
    for (const name of ['agent.queue.edit', 'agent.queue.remove']) {
      expect(byName(name).closest('[data-queue-hover]')).toBeNull();
    }
    const place = () => screen.getAllByText('agent.queue.position')[1];
    expect(getComputedStyle(place()).clipPath).toBe('inset(50%)');
    fireEvent.click(row.querySelector('[aria-expanded]')!);
    expect(place().hasAttribute('data-queue-hover')).toBe(false);
    byName('agent.queue.stopAndSendNow').focus();
    expect(
      getComputedStyle(row.querySelector<HTMLElement>('[data-queue-hover]')!)
        .clipPath
    ).not.toBe('inset(50%)');
  });
});
