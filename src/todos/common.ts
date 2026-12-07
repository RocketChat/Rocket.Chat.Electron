// The To-do list: messages and threads the user wants to come back to, such as
// a question to answer. It lives in the agent view for now, and does not depend on
// the agent, so it can become a feature of its own.

export type Todo = {
  id: string;
  workspaceUrl: string;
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
  createdBy: 'user' | 'agent';
  createdAt: number;
  doneAt?: number;
};

export type NewTodo = Omit<Todo, 'id' | 'createdAt' | 'doneAt'>;

export type TodoChanges = { note?: string; done?: boolean };

export const MAX_EXCERPT_LENGTH = 280;
