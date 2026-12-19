import { fireEvent } from '@testing-library/react';

import type { AgentEntry } from '../../../agent/common';
import { render, screen } from '../../test-utils';
import { QuestionCard } from './QuestionCard';
import { waitingQuestionOf, withoutDockedQuestion } from './transcript';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
  Trans: () => null,
}));

const question: AgentEntry = {
  kind: 'permission',
  ref: 'permission:R1',
  text: 'Pick one color',
  data: {
    status: 'waiting',
    toolCallId: 'toolu_1:0',
    options: [
      {
        optionId: 'choice:0',
        kind: 'allow_once',
        name: 'Red',
        _meta: { description: 'Warm' },
      },
      { optionId: 'choice:1', kind: 'allow_once', name: 'Green' },
      { optionId: 'typed', kind: 'allow_once', name: 'Other' },
      { optionId: 'skip', kind: 'reject_once', name: 'Skip' },
    ],
  },
  createdAt: 0,
};

const renderCard = (entry = question) => {
  const onRespond = jest.fn();
  render(
    <QuestionCard entry={entry} isResponding={false} onRespond={onRespond} />
  );
  return onRespond;
};

describe('QuestionCard', () => {
  it('shows the question once, each option with its number and description', () => {
    renderCard();

    expect(screen.getAllByText('Pick one color')).toHaveLength(1);
    const red = screen.getByRole('button', { name: /Red/ });
    expect(red).toHaveTextContent('1RedWarm');
    expect(screen.getByRole('button', { name: /Green/ })).toHaveTextContent(
      '2Green'
    );
    // The typed answer is a field, not an option button.
    expect(screen.queryByRole('button', { name: /Other/ })).toBeNull();
  });

  it('answers with the number key of an option, but not while the user types', () => {
    const onRespond = renderCard();

    fireEvent.keyDown(screen.getByRole('textbox'), { key: '1' });
    expect(onRespond).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: '2' });
    expect(onRespond).toHaveBeenCalledWith('R1', 'choice:1');

    fireEvent.keyDown(document.body, { key: '3' });
    expect(onRespond).toHaveBeenCalledTimes(1);
  });

  it('dismisses with a quiet icon button apart from the options', () => {
    const onRespond = renderCard();

    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
    const dismiss = screen.getByRole('button', {
      name: 'agent.question.dismiss',
    });
    expect(dismiss).toHaveClass('rcx-button--icon');
    fireEvent.click(dismiss);
    expect(onRespond).toHaveBeenCalledWith('R1', 'skip');
  });

  it('sends a typed answer from the card', () => {
    const onRespond = renderCard();

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: ' the lobby ' },
    });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onRespond).toHaveBeenCalledWith('R1', 'typed:the lobby');
  });

  it('offers no typed answer when the agent takes none', () => {
    renderCard({
      ...question,
      data: {
        ...(question.data as object),
        options: (
          question.data as { options: { optionId: string }[] }
        ).options.filter(({ optionId }) => optionId !== 'typed'),
      },
    });

    expect(screen.queryByRole('textbox')).toBeNull();
  });
});

describe('docking the waiting question', () => {
  const tool: AgentEntry = {
    kind: 'tool',
    ref: 'tool:toolu_1',
    text: 'Pick one color',
    data: { status: 'in_progress' },
    createdAt: 0,
  };
  const user: AgentEntry = {
    kind: 'user',
    ref: null,
    text: 'ask me',
    data: null,
    createdAt: 0,
  };

  it('takes the question and its progress line out of the transcript', () => {
    const entries = [user, tool, question];

    expect(waitingQuestionOf(entries)).toBe(question);
    expect(withoutDockedQuestion(entries, question)).toEqual([user]);
  });

  it('leaves an answered question and a permission request in the transcript', () => {
    const answered = {
      ...question,
      data: { ...(question.data as object), status: 'allow_once' },
    };
    const permission: AgentEntry = {
      kind: 'permission',
      ref: 'permission:R2',
      text: 'execute',
      data: {
        status: 'waiting',
        options: [{ optionId: 'once', kind: 'allow_once', name: 'Allow' }],
      },
      createdAt: 0,
    };

    expect(waitingQuestionOf([user, answered, permission])).toBeUndefined();
  });
});
