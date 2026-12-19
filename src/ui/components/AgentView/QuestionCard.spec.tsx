import { fireEvent } from '@testing-library/react';

import type { AgentEntry } from '../../../agent/common';
import { render, screen } from '../../test-utils';
import { QuestionCard, takesTypedAnswer } from './QuestionCard';
import {
  waitingQuestionOf,
  withoutDockedQuestion,
  withoutRevisitedQuestions,
} from './transcript';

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

const withData = (extra: object, options?: unknown[]): AgentEntry => ({
  ...question,
  data: {
    ...(question.data as object),
    ...(options && { options }),
    ...extra,
  },
});

const baseOptions = (question.data as { options: unknown[] }).options;
const navigation = (optionId: string, name: string) => ({
  optionId,
  kind: 'reject_once',
  name,
  _meta: { navigation: true },
});

describe('QuestionCard', () => {
  it('shows the question once, each option with its key cap, mark and description', () => {
    renderCard();

    expect(screen.getAllByText('Pick one color')).toHaveLength(1);
    const red = screen.getByRole('button', { name: /Red/ });
    expect(red).toHaveTextContent('1RedWarm');
    expect(red.querySelector('kbd')).toHaveTextContent('1');
    expect(red).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /Green/ })).toHaveTextContent(
      '2Green'
    );
    // The typed answer goes through the composer: no option button, no second field.
    expect(screen.queryByRole('button', { name: /Other/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('agent.question.typed')).toBeInTheDocument();
  });

  it('marks the picked option and answers with it', () => {
    const onRespond = renderCard();

    fireEvent.click(screen.getByRole('button', { name: /Green/ }));
    expect(onRespond).toHaveBeenCalledWith('R1', 'choice:1');
    expect(screen.getByRole('button', { name: /Green/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(screen.getByRole('button', { name: /Red/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
  });

  it('answers with the number key of an option, but not while the user types', () => {
    const onRespond = renderCard();
    const field = document.createElement('textarea');
    document.body.append(field);

    fireEvent.keyDown(field, { key: '1' });
    expect(onRespond).not.toHaveBeenCalled();

    fireEvent.keyDown(document.body, { key: '2' });
    expect(onRespond).toHaveBeenCalledWith('R1', 'choice:1');
    expect(screen.getByRole('button', { name: /Green/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    fireEvent.keyDown(document.body, { key: '3' });
    expect(onRespond).toHaveBeenCalledTimes(1);
    field.remove();
  });

  it('skips with a labeled button', () => {
    const onRespond = renderCard();

    fireEvent.click(
      screen.getByRole('button', { name: 'agent.question.skip' })
    );
    expect(onRespond).toHaveBeenCalledWith('R1', 'skip');
  });

  it('folds to the question line, and keys pick nothing while folded', () => {
    const onRespond = renderCard();

    const fold = screen.getByRole('button', {
      name: 'agent.question.collapse',
    });
    expect(fold).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(fold);
    expect(screen.queryByRole('button', { name: /Red/ })).toBeNull();
    expect(screen.getByText('Pick one color')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: '1' });
    expect(onRespond).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'agent.question.expand' })
    );
    expect(screen.getByRole('button', { name: /Red/ })).toBeInTheDocument();
  });

  it('shows its place among the questions, with Previous and Next', () => {
    const onRespond = renderCard(
      withData({ step: { index: 1, total: 2, selected: 'choice:0' } }, [
        ...baseOptions,
        navigation('previous', 'Previous'),
        navigation('next', 'Next'),
      ])
    );

    expect(screen.getByText('agent.question.step')).toBeInTheDocument();
    // The earlier answer of a question the user came back to shows picked.
    expect(screen.getByRole('button', { name: /Red/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    // Navigation is not a Skip.
    expect(
      screen.getAllByRole('button', { name: 'agent.question.skip' })
    ).toHaveLength(1);

    fireEvent.click(
      screen.getByRole('button', { name: 'agent.question.previous' })
    );
    expect(onRespond).toHaveBeenCalledWith('R1', 'previous');
    fireEvent.click(
      screen.getByRole('button', { name: 'agent.question.next' })
    );
    expect(onRespond).toHaveBeenCalledWith('R1', 'next');
  });

  it('shows no place, Previous or Next on a single question', () => {
    renderCard();

    expect(screen.queryByText('agent.question.step')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'agent.question.previous' })
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'agent.question.next' })
    ).toBeNull();
  });

  it('offers no typed answer when the agent takes none', () => {
    renderCard(
      withData(
        {},
        baseOptions.filter(
          (option) => (option as { optionId: string }).optionId !== 'typed'
        )
      )
    );

    expect(screen.queryByText('agent.question.typed')).toBeNull();
    expect(takesTypedAnswer(question)).toBe(true);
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

  it('keeps only the last answer of a question, and drops a card left with Previous', () => {
    const answer = (ref: string, toolCallId: string, chosen: string) => ({
      ...question,
      ref,
      data: {
        status: chosen === 'previous' ? 'reject_once' : 'allow_once',
        chosen,
        toolCallId,
        options: [
          ...baseOptions,
          navigation('previous', 'Previous'),
          navigation('next', 'Next'),
        ],
      },
    });
    const first = answer('permission:A', 'toolu_1:0', 'choice:0');
    const left = answer('permission:B', 'toolu_1:1', 'previous');
    const again = answer('permission:C', 'toolu_1:0', 'choice:1');
    const second = answer('permission:D', 'toolu_1:1', 'choice:0');

    expect(
      withoutRevisitedQuestions([user, first, left, again, second])
    ).toEqual([user, again, second]);
    // Next on a revisited question keeps its earlier answer, which stays in the transcript.
    const kept = answer('permission:E', 'toolu_2:0', 'choice:0');
    const back = answer('permission:F', 'toolu_2:1', 'previous');
    const next = answer('permission:G', 'toolu_2:0', 'next');
    const done = answer('permission:H', 'toolu_2:1', 'choice:1');
    expect(withoutRevisitedQuestions([kept, back, next, done])).toEqual([
      kept,
      done,
    ]);
  });
});
