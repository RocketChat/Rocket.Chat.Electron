import { fireEvent, render, screen } from '@testing-library/react';

import type { AgentActivity, AgentConversation } from '../../../agent/common';
import { CutNotice, cutAnswers, cutTime } from './CutNotice';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number; time?: string }) =>
      [key, options?.count, options?.time]
        .filter((part) => part !== undefined)
        .join('|'),
    i18n: { language: 'en' },
  }),
}));

const QUIT_AT = Date.UTC(2026, 11, 19, 14, 5);
const CRASH_AT = Date.UTC(2026, 11, 18, 9, 30);

const conversation = (id: string, title: string, preview: string | null) =>
  ({
    id,
    title,
    preview,
    workspaceUrl: 'https://chat.example.com',
  }) as AgentConversation;

const conversations = [
  conversation('a', 'Catch me up on #general', 'Three threads are open.'),
  conversation('b', 'Plan the release for…', null),
  conversation('c', 'Done answer', 'All good.'),
];

const activity: AgentActivity = {
  a: {
    workspaceUrl: 'https://chat.example.com',
    state: 'cut',
    cut: { cause: 'quit', at: QUIT_AT },
    prompt: 'What happened in #general today?',
  },
  b: {
    workspaceUrl: 'https://chat.example.com',
    state: 'cut',
    cut: { cause: 'crash', at: CRASH_AT },
    // A title made from the prompt does not repeat it.
    prompt: 'Plan the release for Monday',
  },
  c: { workspaceUrl: 'https://chat.example.com', state: 'unread' },
};

describe('cutAnswers', () => {
  it('lists only the cut conversations, in list order', () => {
    expect(
      cutAnswers(conversations, activity, true).map(
        ({ conversation: { id } }) => id
      )
    ).toEqual(['a', 'b']);
  });

  it('lists none while the resume switch is off', () => {
    expect(cutAnswers(conversations, activity, false)).toEqual([]);
  });
});

describe('CutNotice', () => {
  const renderNotice = () => {
    const handlers = {
      onOpen: jest.fn(),
      onResumeAll: jest.fn(),
      onDismiss: jest.fn(),
    };
    render(
      <CutNotice
        cuts={cutAnswers(conversations, activity, true)}
        {...handlers}
      />
    );
    return handlers;
  };

  it('says the cause and time once, and names each row by its title and prompt', () => {
    renderNotice();
    expect(screen.getByText('agent.cutNotice.title|2')).toBeInTheDocument();
    // The latest cut gives the one summary line; no row repeats a cause.
    expect(
      screen.getAllByText(`agent.cutNotice.quit|${cutTime(QUIT_AT, 'en')}`)
    ).toHaveLength(1);
    expect(
      screen.queryByText(/agent\.cutNotice\.crash/)
    ).not.toBeInTheDocument();
    const rows = Array.from(
      document.querySelectorAll('[data-qa="agent-cut-row"]'),
      (row) => row.textContent
    );
    expect(rows).toEqual([
      'Catch me up on #general · What happened in #general today?',
      'Plan the release for…',
    ]);
    expect(
      screen.queryByText('Three threads are open.', { exact: false })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Done answer')).not.toBeInTheDocument();
  });

  it('opens one conversation, resumes all, or hides', () => {
    const { onOpen, onResumeAll, onDismiss } = renderNotice();
    fireEvent.click(screen.getAllByText('agent.cutNotice.open')[1]);
    expect(onOpen).toHaveBeenCalledWith('b');
    fireEvent.click(screen.getByText('agent.cutNotice.resumeAll'));
    expect(onResumeAll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('agent.note.dismiss'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('shows nothing when no answer was cut', () => {
    const { container } = render(
      <CutNotice
        cuts={[]}
        onOpen={jest.fn()}
        onResumeAll={jest.fn()}
        onDismiss={jest.fn()}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
