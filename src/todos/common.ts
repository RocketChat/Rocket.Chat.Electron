// The To-do list: messages and threads the user wants to come back to, such as
// a question to answer. It lives in the agent view for now, and does not depend on
// the agent, so it can become a feature of its own.

export type Todo = {
  id: string;
  workspaceUrl: string;
  /** The user the item belongs to; undefined only for an item saved before items had one. */
  userId?: string;
  /** Undefined for an item the user or an agent wrote, not taken from a message. */
  messageId?: string;
  /** The message link (`<room path>?msg=<id>`); it opens the message and its thread. */
  permalink?: string;
  roomName?: string;
  /** The username of the message author. */
  author?: string;
  /** The start of the message, or the text the user selected in it. */
  excerpt?: string;
  /** What to do about it. */
  note?: string;
  /** An agent wrote the note, and the user did not type it or edit it since. */
  noteByAgent?: true;
  createdBy: 'user' | 'agent';
  createdAt: number;
  doneAt?: number;
  /** The list the item is in; undefined for the Inbox. */
  listId?: string;
  /** Set aside until this time; the app then moves the item back to Now. */
  laterUntil?: number;
  /** Set aside until something happens; the text says what, and can be empty. */
  waitingFor?: string;
  /** An agent wrote the `waitingFor` text. */
  waitingForByAgent?: true;
  /** When the item last changed its state; only thread replies after it count. */
  parkedAt?: number;
  /** Why the item asks for attention: its time came, its thread got a reply, or the user replied. */
  nudge?: TodoNudge;
  /** An item that an agent found and that the user has not accepted yet; it shows apart, with Accept and Dismiss. */
  suggested?: boolean;
};

export type TodoNudge = 'due' | 'reply' | 'answered';

/** A named group of items, such as a project; it holds items of every workspace. */
export type NamedList = { id: string; name: string };

/** A user of a workspace: only this user sees the items they own there. */
export type TodoOwner = { workspaceUrl: string; userId: string };

export type NewTodo = Pick<
  Todo,
  | 'workspaceUrl'
  | 'messageId'
  | 'permalink'
  | 'roomName'
  | 'author'
  | 'excerpt'
  | 'note'
  | 'createdBy'
  | 'suggested'
> & {
  /** A list, or null for the Inbox. Left out, an item that is already on the list stays where it is. */
  listId?: string | null;
};

/** A null value takes the item out of its list, or back to Now. */
export type TodoChanges = {
  note?: string;
  done?: boolean;
  listId?: string | null;
  laterUntil?: number | null;
  waitingFor?: string | null;
  /** True turns a suggestion into a normal item. */
  accepted?: boolean;
};

export type TodoState = 'now' | 'later' | 'waiting' | 'done';

/** Where the item shows: only an item in Now asks for the user's attention. */
export const stateOf = (todo: Todo): TodoState => {
  if (todo.doneAt) return 'done';
  if (todo.waitingFor !== undefined) return 'waiting';
  return todo.laterUntil ? 'later' : 'now';
};

/** An item that the counts show: in Now, and the user's own, not a suggestion. */
export const asksForAttention = (todo: Todo) =>
  stateOf(todo) === 'now' && !todo.suggested;

export const MAX_EXCERPT_LENGTH = 280;

export const MAX_LIST_NAME_LENGTH = 60;

/** The agent tools read this name as "no list", so no list can have it. */
export const isInboxName = (name: string) =>
  name.trim().toLowerCase() === 'inbox';
