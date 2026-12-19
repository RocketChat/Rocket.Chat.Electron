import { randomUUID } from 'node:crypto';

import type { AgentSource } from '../common';
import { MAX_ABOUT_USER_LENGTH } from '../common';
import type { LocalTools } from './gate';

/** The skill that writes "How I work" with the user; they can replace it with their own of the same name. */
export const ABOUT_USER_PROMPT = '/how-i-work';

/** The entry that asks which rooms the agent reads; a conversation has one. */
export const ABOUT_USER_ROOMS_REF = 'about-user-rooms';

const TOOL_NAME = 'propose_how_i_work';

/**
 * The rooms that the agent says it used, kept only when the app saw it read them, in this turn
 * or in an earlier one: a text written again still builds on those reads.
 */
export const usedSources = (
  roomIds: string[],
  read: AgentSource[],
  earlier: AgentSource[]
) => {
  const all = [...read, ...earlier];
  return all.filter(
    ({ rid }, index) =>
      rid !== undefined &&
      roomIds.includes(rid) &&
      all.findIndex((other) => other.rid === rid) === index
  );
};

/** A list of texts; an agent can also send it as JSON. */
const listOf = (value: unknown): string[] | null => {
  try {
    const list = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(list)
      ? list.filter((item): item is string => typeof item === 'string')
      : null;
  } catch {
    return null;
  }
};

/**
 * Shows the user a text for "How I work". It only proposes: the text goes into every later
 * conversation, so one that a workspace message slipped in must not get there unread.
 */
export const createAboutUserTools = (
  /** `roomIds` are the rooms that the agent says it used. */
  record: (id: string, text: string, roomIds: string[]) => void
): LocalTools => ({
  tools: [
    {
      name: TOOL_NAME,
      description: `Show the user a text for their "How I work" setting, which each new conversation starts with. The user reads it, edits it and saves it. It saves nothing and takes the place of the whole text, so give the full text. Use it only when the user asks to write or change how they work.`,
      inputSchema: {
        type: 'object',
        properties: {
          text: {
            type: 'string',
            description: `The full text in plain words, at most ${MAX_ABOUT_USER_LENGTH} characters.`,
          },
          roomIds: {
            type: 'array',
            items: { type: 'string' },
            description:
              'The ids of the rooms whose messages you read and used for this text, also from earlier messages of this conversation. The user sees them as the sources. Leave out a room whose messages you did not see.',
          },
        },
        required: ['text', 'roomIds'],
      },
    },
  ],
  call: async (_name, args) => {
    const value = typeof args.text === 'string' ? args.text.trim() : '';
    if (!value) throw new Error('The text is empty.');
    if (value.length > MAX_ABOUT_USER_LENGTH) {
      throw new Error(
        `The text has ${value.length} characters. Shorten it to ${MAX_ABOUT_USER_LENGTH} or fewer.`
      );
    }
    const roomIds = listOf(args.roomIds);
    // Without this, the card would show no sources and nobody would know why.
    if (!roomIds) {
      throw new Error(
        'Give roomIds: a list with the ids of the rooms you used, or an empty list.'
      );
    }
    record(randomUUID(), value, roomIds);
    return {
      content: [
        {
          type: 'text',
          text: 'Shown to the user, who edits it and saves it. Nothing is saved yet. Do not repeat the text in your answer.',
        },
      ],
    };
  },
});
