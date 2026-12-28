import type { RequestPermissionRequest } from '@agentclientprotocol/sdk/unstable';

import { askFormQuestions } from './questions';

const titled = (...labels: string[]) =>
  labels.map((label) => ({ const: label, title: label }));

const described = {
  const: 'general',
  title: 'general',
  description: 'Everyone',
};

// The form that the Claude adapter makes from AskUserQuestion with two questions.
const twoQuestions = {
  mode: 'form' as const,
  sessionId: 'S',
  toolCallId: 'toolu_1',
  message: 'Please answer the following questions.',
  requestedSchema: {
    type: 'object' as const,
    properties: {
      question_0: {
        type: 'string' as const,
        description: 'Which room?',
        oneOf: titled('general', 'random'),
      },
      question_0_custom: { type: 'string' as const, title: 'Other' },
      question_1: {
        type: 'array' as const,
        description: 'Which days?',
        items: { anyOf: titled('Mon', 'Tue') },
      },
      question_1_custom: { type: 'string' as const, title: 'Other' },
    },
  },
};

const answering = (...optionIds: (string | null)[]) => {
  const asked: RequestPermissionRequest[] = [];
  const ask = jest.fn(async (params: RequestPermissionRequest) => {
    asked.push(params);
    const optionId = optionIds[asked.length - 1];
    return {
      outcome:
        optionId === null
          ? { outcome: 'cancelled' as const }
          : { outcome: 'selected' as const, optionId: optionId! },
    };
  });
  return { ask, asked };
};

const { signal } = new AbortController();

describe('askFormQuestions', () => {
  it('asks each question on its own card and returns the picks', async () => {
    const { ask, asked } = answering('choice:1', 'choice:0');

    await expect(askFormQuestions(twoQuestions, ask, signal)).resolves.toEqual({
      action: 'accept',
      content: { question_0: 'random', question_1: ['Mon'] },
    });
    expect(asked.map(({ toolCall }) => toolCall)).toEqual([
      { toolCallId: 'toolu_1:0', title: 'Which room?' },
      { toolCallId: 'toolu_1:1', title: 'Which days?' },
    ]);
    expect(asked[0].options).toEqual([
      { optionId: 'choice:0', name: 'general', kind: 'allow_once' },
      { optionId: 'choice:1', name: 'random', kind: 'allow_once' },
      { optionId: 'typed', name: 'Other', kind: 'allow_once' },
      { optionId: 'skip', name: 'Skip', kind: 'reject_once' },
    ]);
  });

  it('takes only an option id of the form choice:<digits>', async () => {
    const { ask } = answering('choice:', 'choice:1e0');

    await expect(askFormQuestions(twoQuestions, ask, signal)).resolves.toEqual({
      action: 'decline',
    });
  });

  it("carries an option's description to its card", async () => {
    const { ask, asked } = answering('choice:0', 'skip');
    const withDescription = {
      ...twoQuestions,
      requestedSchema: {
        ...twoQuestions.requestedSchema,
        properties: {
          ...twoQuestions.requestedSchema.properties,
          question_0: {
            type: 'string' as const,
            oneOf: [described, ...titled('random')],
          },
        },
      },
    };

    await askFormQuestions(withDescription, ask, signal);

    expect(asked[0].options[0]).toEqual({
      optionId: 'choice:0',
      name: 'general',
      kind: 'allow_once',
      _meta: { description: 'Everyone' },
    });
    expect(asked[0].options[1]).not.toHaveProperty('_meta');
  });

  it('returns a typed answer in the Other field of its question', async () => {
    await expect(
      askFormQuestions(
        twoQuestions,
        answering('typed:  the lobby ', 'skip').ask,
        signal
      )
    ).resolves.toEqual({
      action: 'accept',
      content: { question_0_custom: 'the lobby' },
    });
  });

  it('offers no typed answer to a question without an Other field', async () => {
    const { ask, asked } = answering('typed:the lobby');
    const noOther = {
      ...twoQuestions,
      requestedSchema: {
        type: 'object' as const,
        properties: {
          question_0: twoQuestions.requestedSchema.properties.question_0,
        },
      },
    };

    await expect(askFormQuestions(noOther, ask, signal)).resolves.toEqual({
      action: 'decline',
    });
    expect(asked[0].options.map(({ optionId }) => optionId)).toEqual([
      'choice:0',
      'choice:1',
      'skip',
    ]);
  });

  it('leaves a skipped question out, and declines when the user skips all', async () => {
    await expect(
      askFormQuestions(twoQuestions, answering('skip', 'choice:1').ask, signal)
    ).resolves.toEqual({ action: 'accept', content: { question_1: ['Tue'] } });
    await expect(
      askFormQuestions(twoQuestions, answering('skip', 'skip').ask, signal)
    ).resolves.toEqual({ action: 'decline' });
  });

  it('cancels the form when the turn withdraws a card', async () => {
    const { ask } = answering(null);

    await expect(askFormQuestions(twoQuestions, ask, signal)).resolves.toEqual({
      action: 'cancel',
    });
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('declines a form that a click cannot answer, without a card', async () => {
    const { ask } = answering();
    const textOnly = {
      ...twoQuestions,
      requestedSchema: {
        type: 'object' as const,
        properties: { name: { type: 'string' as const } },
      },
    };
    const requiredText = {
      ...twoQuestions,
      requestedSchema: { ...twoQuestions.requestedSchema, required: ['name'] },
    };

    await expect(askFormQuestions(textOnly, ask, signal)).resolves.toEqual({
      action: 'decline',
    });
    await expect(askFormQuestions(requiredText, ask, signal)).resolves.toEqual({
      action: 'decline',
    });
    expect(ask).not.toHaveBeenCalled();
  });

  it('goes back with Previous, shows the earlier answer and keeps it with Next', async () => {
    const { ask, asked } = answering(
      'choice:1',
      'previous',
      'choice:0',
      'previous',
      'next',
      'typed:the lobby'
    );

    await expect(askFormQuestions(twoQuestions, ask, signal)).resolves.toEqual({
      action: 'accept',
      content: { question_0: 'general', question_1_custom: 'the lobby' },
    });
    expect(asked.map(({ _meta }) => _meta?.step)).toEqual([
      { index: 0, total: 2 },
      { index: 1, total: 2 },
      { index: 0, total: 2, selected: 'choice:1' },
      { index: 1, total: 2 },
      { index: 0, total: 2, selected: 'choice:0' },
      { index: 1, total: 2 },
    ]);
    const ids = (params: RequestPermissionRequest) =>
      params.options.map(({ optionId }) => optionId);
    // The first question has no Previous; only a question with an answer has Next.
    expect(ids(asked[0])).not.toContain('previous');
    expect(ids(asked[1])).toEqual(expect.arrayContaining(['skip', 'previous']));
    expect(ids(asked[1])).not.toContain('next');
    expect(ids(asked[2])).toContain('next');
  });

  it('gives a single question no step and no navigation', async () => {
    const { ask, asked } = answering('choice:0');
    const one = {
      ...twoQuestions,
      requestedSchema: {
        type: 'object' as const,
        properties: {
          question_0: twoQuestions.requestedSchema.properties.question_0,
        },
      },
    };

    await expect(askFormQuestions(one, ask, signal)).resolves.toEqual({
      action: 'accept',
      content: { question_0: 'general' },
    });
    expect(asked[0]._meta).toBeUndefined();
    expect(asked[0].options.map(({ optionId }) => optionId)).toEqual([
      'choice:0',
      'choice:1',
      'skip',
    ]);
  });
});
