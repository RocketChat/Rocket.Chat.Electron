import { fireEvent } from '@testing-library/react';

import type { AgentWatch } from '../../agent/common';
import { render, screen } from '../../ui/test-utils';
import { AgentWatches } from './AgentWatches';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const key = 'settings.options.agentWatches';

const watch = (id: string, more: Partial<AgentWatch> = {}): AgentWatch => ({
  id,
  workspaceUrl: 'https://chat.example.com/',
  conversationId: 'c1',
  roomId: 'R1',
  roomName: `room ${id}`,
  keyword: 'release',
  since: 0,
  ...more,
});

describe('AgentWatches', () => {
  it('says on the row of an active watch that the agent cannot read its room, and not on a paused one', () => {
    render(
      <AgentWatches
        watches={[watch('a'), watch('p', { paused: true })]}
        unreadable={['a', 'p', 'deleted']}
        onChange={jest.fn()}
      />
    );

    const text = screen.getAllByText(`${key}.unreadable`);
    expect(text).toHaveLength(1);
    expect(text[0]).toBeVisible();
    expect(text[0].parentElement).toHaveTextContent('room a');
  });

  it('resumes a paused watch only while its workspace has room for one more', () => {
    const onChange = jest.fn();
    const active = Array.from({ length: 8 }, (_, i) => watch(`w${i}`));
    const { rerender } = render(
      <AgentWatches
        watches={[...active, watch('p', { paused: true })]}
        onChange={onChange}
      />
    );

    const resume = screen.getByRole('button', { name: `${key}.resume` });
    expect(resume).toBeDisabled();
    // The reason is text on the row: a disabled button takes no focus and shows no tooltip to a keyboard.
    expect(resume).toHaveAccessibleDescription(`${key}.full`);
    expect(screen.getByText(`${key}.full`)).toBeVisible();

    rerender(
      <AgentWatches
        watches={[
          ...active.slice(1),
          watch('other', { workspaceUrl: 'https://other.example.com/' }),
          watch('p', { paused: true }),
        ]}
        onChange={onChange}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: `${key}.resume` }));

    expect(onChange).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: 'p', paused: false }),
      ])
    );
  });
});
