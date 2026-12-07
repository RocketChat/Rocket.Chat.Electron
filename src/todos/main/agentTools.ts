import { parseWorkspaceLink } from '../../servers/messageLinks';
import type { Todo } from '../common';
import { todoService } from './index';

// Tools that let an agent keep the user's To-do list of one workspace. They change
// only this list on this device, never the workspace. The shapes are MCP tools.

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

const text = (value: unknown, isError = false): ToolResult => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value),
    },
  ],
  ...(isError && { isError: true }),
});

const DEFAULT_LISTED = 20;
const MAX_LISTED = 50;
// Enough of an item's text to tell it apart in the index.
const SUMMARY_LENGTH = 100;

const TOOLS = [
  {
    name: 'list_todos',
    description:
      "An index of the user's To-do list in this workspace: messages and threads they want to reply to or act on, and tasks. Open items by default; open items come first, newest first. Each entry is short: its `id`, room, author and the start of its text. Read one item in full with get_todo, and its message with open_url.",
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['open', 'done', 'all'],
          description: 'Which items to return. Default open.',
        },
        query: {
          type: 'string',
          description:
            'Only items whose room, author, text or note contain these words.',
        },
        limit: {
          type: 'number',
          description: `How many items to return, 1 to ${MAX_LISTED}. Default ${DEFAULT_LISTED}.`,
        },
        offset: {
          type: 'number',
          description:
            'How many matching items to skip, to read the next page.',
        },
      },
    },
  },
  {
    name: 'get_todo',
    description:
      'One To-do item in full: its whole note, the text of its message, and its `permalink`.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
    },
  },
  {
    name: 'add_todo',
    description:
      'Put a message or a task on the To-do list, for example a question the user must answer. Give the message link as `permalink`, a `note` that says what to do, or both. A message that is already on the list is not added again.',
    inputSchema: {
      type: 'object',
      properties: {
        permalink: {
          type: 'string',
          description:
            'A message link of this workspace, with ?msg=<message id>.',
        },
        note: { type: 'string', description: 'What to do about it.' },
        excerpt: {
          type: 'string',
          description: 'A short quote of the message, to recognize it.',
        },
        author: {
          type: 'string',
          description: 'The username of the message author.',
        },
        roomName: { type: 'string', description: 'The room name.' },
      },
    },
  },
  {
    name: 'update_todo',
    description: 'Change the note of a To-do item.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['id', 'note'],
    },
  },
  {
    name: 'complete_todo',
    description:
      'Mark a To-do item done, or open it again with `done: false`. Mark an item done only when the user says so, or when you read the conversation and the user already replied.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        done: { type: 'boolean', description: 'Default true.' },
      },
      required: ['id'],
    },
  },
];

const view = ({
  id,
  permalink,
  roomName,
  author,
  excerpt,
  note,
  createdBy,
  createdAt,
  doneAt,
}: Todo) => ({
  id,
  permalink,
  roomName,
  author,
  excerpt,
  note,
  addedBy: createdBy,
  addedAt: new Date(createdAt).toISOString(),
  ...(doneAt && { doneAt: new Date(doneAt).toISOString() }),
});

const shorten = (value?: string) =>
  value && value.length > SUMMARY_LENGTH
    ? `${value.slice(0, SUMMARY_LENGTH)}…`
    : value;

/** One line of the index: what tells the item apart, not its whole text. */
const entry = (todo: Todo) => {
  const { permalink: _permalink, excerpt, note, ...rest } = view(todo);
  return { ...rest, text: shorten(excerpt), note: shorten(note) };
};

const optionalText = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value : undefined;

/** The To-do tools of one workspace; an agent can neither see nor change another workspace's items. */
export const todoToolsFor = (workspaceUrl: string) => {
  const ownItem = (id: unknown) => {
    const item = typeof id === 'string' ? todoService.get(id) : undefined;
    return item?.workspaceUrl === workspaceUrl ? item : undefined;
  };

  const call = async (
    name: string,
    args: Record<string, unknown>
  ): Promise<ToolResult> => {
    switch (name) {
      case 'list_todos': {
        const status = args.status ?? 'open';
        const words =
          typeof args.query === 'string'
            ? args.query.toLowerCase().split(/\s+/).filter(Boolean)
            : [];
        // shortcut: filters the workspace's whole list in memory; fine for hundreds of items.
        const matches = todoService
          .list({
            workspaceUrl,
            open: status === 'all' ? undefined : status !== 'done',
            // SQLite reads -1 as no limit, so search and the total cover every item.
            limit: -1,
          })
          .filter((todo) => {
            const haystack = [
              todo.roomName,
              todo.author,
              todo.excerpt,
              todo.note,
            ]
              .join(' ')
              .toLowerCase();
            return words.every((word) => haystack.includes(word));
          });
        const offset = Math.max(0, Math.floor(Number(args.offset) || 0));
        const limit = Math.min(
          MAX_LISTED,
          Math.max(1, Math.floor(Number(args.limit) || DEFAULT_LISTED))
        );
        const items = matches.slice(offset, offset + limit).map(entry);
        return text({
          total: matches.length,
          items,
          ...(offset + items.length < matches.length && {
            next: `Call again with offset ${offset + items.length} for more.`,
          }),
        });
      }
      case 'get_todo': {
        const item = ownItem(args.id);
        return item
          ? text(view(item))
          : text('No To-do item has this `id`.', true);
      }
      case 'add_todo': {
        const note = optionalText(args.note);
        let permalink: string | undefined;
        let messageId: string | undefined;
        if (optionalText(args.permalink)) {
          const link = parseWorkspaceLink(String(args.permalink), workspaceUrl);
          if ('error' in link) {
            return text(
              `\`permalink\` must link to a room, thread or message of this workspace: ${link.error}`,
              true
            );
          }
          permalink = new URL(String(args.permalink)).href;
          messageId = link.messageId;
        }
        if (!permalink && !note) {
          return text('Give a `permalink`, a `note`, or both.', true);
        }
        return text(
          view(
            todoService.add({
              workspaceUrl,
              permalink,
              messageId,
              note,
              excerpt: optionalText(args.excerpt),
              author: optionalText(args.author),
              roomName: optionalText(args.roomName),
              createdBy: 'agent',
            })
          )
        );
      }
      case 'update_todo':
      case 'complete_todo': {
        const item = ownItem(args.id);
        if (!item) return text('No To-do item has this `id`.', true);
        const updated = todoService.update(
          item.id,
          name === 'update_todo'
            ? { note: typeof args.note === 'string' ? args.note : undefined }
            : { done: args.done !== false }
        );
        return updated
          ? text(view(updated))
          : text('No To-do item has this `id`.', true);
      }
      default:
        return text(`Unknown tool ${name}.`, true);
    }
  };

  return { tools: TOOLS, call };
};
