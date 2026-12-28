import type { LocalTools } from './gate';
import type { AgentStore } from './store';

const TOOL_NAME = 'search_past_conversations';
export const MAX_PAST_CONVERSATIONS = 8;
const SNIPPET_CHARS = 300;
const MAX_QUERY_CHARS = 100;

/** Lets the agent find what the user said or read in the user's other agent conversations on this device. */
export const createPastConversationTools = ({
  store,
  workspaceUrl,
  userId,
  currentConversationId,
  isEnabled,
}: {
  store: Pick<AgentStore, 'listUserConversations' | 'searchUserConversations'>;
  workspaceUrl: string;
  /** Asked at each call, so a logout or another user in the workspace stops the search. */
  userId: () => Promise<string>;
  currentConversationId: string;
  /** Read at each call, so the switch stops the tool at once. */
  isEnabled: () => boolean;
}): LocalTools => ({
  // A session that starts with the switch off has no such tool, as before the feature.
  tools: !isEnabled()
    ? []
    : [
        {
          name: TOOL_NAME,
          description: `Search the user's earlier agent conversations in this app (their titles, the user's prompts and your answers) for a word or phrase, in any case. It gives at most ${MAX_PAST_CONVERSATIONS} conversations, the newest first, each with its title, the date of its last change and the text around the first match. Use it when the user refers to something that was said or found in an earlier conversation.`,
          inputSchema: {
            type: 'object',
            properties: {
              query: {
                type: 'string',
                description: 'A word or a short phrase to find.',
              },
            },
            required: ['query'],
          },
        },
      ],
  call: async (_name, args) => {
    if (!isEnabled())
      throw new Error('The user turned the search of past conversations off.');
    const query =
      typeof args.query === 'string'
        ? args.query.trim().slice(0, MAX_QUERY_CHARS)
        : '';
    if (!query) throw new Error('Give a word or a phrase to search for.');
    const user = await userId();
    const snippets = new Map(
      store
        .searchUserConversations(workspaceUrl, user, query, SNIPPET_CHARS)
        .map(({ conversationId, snippet }) => [conversationId, snippet])
    );
    const term = query.toLowerCase();
    const matches = store
      .listUserConversations(workspaceUrl, user)
      .filter(
        ({ id, title, keptOut }) =>
          id !== currentConversationId &&
          // The mark counts also while its switch is off.
          !keptOut &&
          (snippets.has(id) || title.toLowerCase().includes(term))
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const conversations = matches
      .slice(0, MAX_PAST_CONVERSATIONS)
      .map(({ id, title, updatedAt }) => ({
        conversationId: id,
        title,
        date: new Date(updatedAt).toISOString(),
        snippet: snippets.get(id) ?? title,
      }));
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            conversations,
            ...(matches.length > conversations.length && {
              moreMatches: matches.length - conversations.length,
            }),
          }),
        },
      ],
    };
  },
});
