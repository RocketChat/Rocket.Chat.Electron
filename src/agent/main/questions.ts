import type {
  CreateElicitationRequest,
  CreateElicitationResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
} from '@agentclientprotocol/sdk/unstable';

import { TYPED_ANSWER } from '../common';

type Choice = { value: string; label: string; description?: string };

const SKIP = 'skip';
const PREVIOUS = 'previous';
const NEXT = 'next';

/** A control that moves between the questions of one form; the card shows it apart from the options. */
const navOption = (optionId: string, name: string) => ({
  optionId,
  name,
  kind: 'reject_once' as const,
  _meta: { navigation: true },
});
const TYPED_PREFIX = `${TYPED_ANSWER}:`;

const choicesOf = (property: unknown): Choice[] => {
  const {
    oneOf,
    anyOf,
    enum: values,
    items,
  } = (property ?? {}) as {
    oneOf?: unknown;
    anyOf?: unknown;
    enum?: unknown;
    items?: unknown;
  };
  // A multi-select lists its options in `items`; one click picks one of them.
  if (items) return choicesOf(items);
  const titled = (oneOf ?? anyOf) as
    | { const?: unknown; title?: unknown; description?: unknown }[]
    | undefined;
  if (Array.isArray(titled)) {
    return titled
      .filter(({ const: value }) => typeof value === 'string')
      .map(({ const: value, title, description }) => ({
        value: value as string,
        label: typeof title === 'string' && title ? title : (value as string),
        ...(typeof description === 'string' && description && { description }),
      }));
  }
  return Array.isArray(values)
    ? values
        .filter((value): value is string => typeof value === 'string')
        .map((value) => ({ value, label: value }))
    : [];
};

/**
 * Asks the questions of an agent's form, each on a card with one button per option, through
 * the permission cards of the transcript. A question whose form has a `<key>_custom` text
 * field also takes a typed answer. Other fields without options stay empty. Skip leaves a
 * question unanswered. Previous goes back to the question before, which shows its answer and
 * a Next that keeps it.
 */
export const askFormQuestions = async (
  request: CreateElicitationRequest,
  ask: (
    params: RequestPermissionRequest,
    signal: AbortSignal
  ) => Promise<RequestPermissionResponse>,
  signal: AbortSignal
): Promise<CreateElicitationResponse> => {
  const { sessionId, toolCallId } = request as {
    sessionId?: unknown;
    toolCallId?: unknown;
  };
  // A question outside a session has no transcript to show its card in.
  if (request.mode !== 'form' || typeof sessionId !== 'string') {
    return { action: 'decline' };
  }
  const { properties = {}, required } = (request.requestedSchema ?? {}) as {
    properties?: Record<string, unknown>;
    required?: string[] | null;
  };
  const questions = Object.entries(properties)
    .map(([key, property]) => ({
      key,
      property: property as {
        title?: string | null;
        description?: string | null;
      },
      choices: choicesOf(property),
    }))
    .filter(({ choices }) => choices.length > 0);
  // A required field that a button cannot answer would make the agent refuse the form.
  const answerable = new Set(questions.map(({ key }) => key));
  if (questions.length === 0 || required?.some((key) => !answerable.has(key))) {
    return { action: 'decline' };
  }
  const content: Record<string, string | string[]> = {};
  // The option each question was answered with, so a card the user goes back to shows it.
  const picked: Record<string, string> = {};
  const total = questions.length;
  let index = 0;
  while (index < total) {
    const { key, property, choices } = questions[index];
    // Claude Code pairs each question with this field, its "Other" box.
    const typedKey = `${key}_custom`;
    const takesTyped =
      (properties[typedKey] as { type?: unknown } | undefined)?.type ===
      'string';
    const title =
      total === 1
        ? request.message
        : property.description ?? property.title ?? request.message;
    const selected = picked[key];
    // One card at a time, in the order the agent asks.
    // eslint-disable-next-line no-await-in-loop
    const { outcome } = await ask(
      {
        sessionId,
        toolCall: {
          toolCallId: `${typeof toolCallId === 'string' ? toolCallId : 'question'}:${index}`,
          title,
        },
        options: [
          ...choices.map(({ label, description }, choice) => ({
            optionId: `choice:${choice}`,
            name: label,
            kind: 'allow_once' as const,
            ...(description && { _meta: { description } }),
          })),
          ...(takesTyped
            ? [
                {
                  optionId: TYPED_ANSWER,
                  name: 'Other',
                  kind: 'allow_once' as const,
                },
              ]
            : []),
          ...(required?.includes(key)
            ? []
            : [{ optionId: SKIP, name: 'Skip', kind: 'reject_once' as const }]),
          ...(index > 0 ? [navOption(PREVIOUS, 'Previous')] : []),
          ...(selected ? [navOption(NEXT, 'Next')] : []),
        ],
        ...(total > 1 && {
          _meta: { step: { index, total, ...(selected && { selected }) } },
        }),
      },
      signal
    );
    if (outcome.outcome === 'cancelled') return { action: 'cancel' };
    const { optionId } = outcome;
    if (optionId === PREVIOUS && index > 0) {
      index -= 1;
      continue;
    }
    // Next keeps the answer the question already has.
    if (optionId === NEXT && selected) {
      index += 1;
      continue;
    }
    delete content[key];
    delete content[typedKey];
    delete picked[key];
    const typed = optionId.startsWith(TYPED_PREFIX)
      ? optionId.slice(TYPED_PREFIX.length).trim()
      : '';
    const pick = /^choice:(\d+)$/.exec(optionId)?.[1];
    const choice = pick === undefined ? undefined : choices[Number(pick)];
    // A typed answer stands alone: Claude Code reads it as the answer when no option is picked.
    if (takesTyped && typed) {
      content[typedKey] = typed;
      picked[key] = TYPED_ANSWER;
    } else if (optionId !== SKIP && choice) {
      const isMultiSelect = (property as { type?: string }).type === 'array';
      content[key] = isMultiSelect ? [choice.value] : choice.value;
      picked[key] = optionId;
    }
    index += 1;
  }
  return Object.keys(content).length > 0
    ? { action: 'accept', content }
    : { action: 'decline' };
};
