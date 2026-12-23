import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { openDatabase } from '../../utils/openDatabase';
import type {
  NamedList,
  NewTodo,
  Todo,
  TodoChanges,
  TodoNudge,
  TodoOwner,
} from '../common';
import {
  isInboxName,
  MAX_EXCERPT_LENGTH,
  MAX_LIST_NAME_LENGTH,
} from '../common';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY,
  workspace_url TEXT NOT NULL,
  message_id TEXT,
  permalink TEXT,
  room_name TEXT,
  author TEXT,
  excerpt TEXT,
  note TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE INDEX IF NOT EXISTS todos_by_workspace ON todos (workspace_url, created_at);
CREATE TABLE IF NOT EXISTS lists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at INTEGER NOT NULL
);
`;

// The columns that came after the first version of the file; a file of any age gets the ones it lacks.
const LATER_COLUMNS = {
  list_id: 'TEXT',
  later_until: 'INTEGER',
  waiting_for: 'TEXT',
  parked_at: 'INTEGER',
  nudge: 'TEXT',
  suggested: 'INTEGER',
  user_id: 'TEXT',
  note_by: 'TEXT',
  waiting_by: 'TEXT',
};

// The first index let a message be open only once for all the users of a workspace.
const INDEXES = `
DROP INDEX IF EXISTS todos_open_message;
CREATE UNIQUE INDEX IF NOT EXISTS todos_open_message_of_user
  ON todos (workspace_url, user_id, message_id) WHERE done_at IS NULL AND message_id IS NOT NULL;
`;

const NUDGES: readonly string[] = ['due', 'reply', 'answered'];

type Row = {
  id: string;
  workspace_url: string;
  message_id: string | null;
  permalink: string | null;
  room_name: string | null;
  author: string | null;
  excerpt: string | null;
  note: string | null;
  created_by: string;
  created_at: number;
  done_at: number | null;
  list_id: string | null;
  later_until: number | null;
  waiting_for: string | null;
  parked_at: number | null;
  nudge: string | null;
  suggested: number | null;
  user_id: string | null;
  note_by: string | null;
  waiting_by: string | null;
};

const toTodo = (row: Row): Todo => ({
  id: row.id,
  workspaceUrl: row.workspace_url,
  userId: row.user_id ?? undefined,
  messageId: row.message_id ?? undefined,
  permalink: row.permalink ?? undefined,
  roomName: row.room_name ?? undefined,
  author: row.author ?? undefined,
  excerpt: row.excerpt ?? undefined,
  note: row.note ?? undefined,
  createdBy: row.created_by === 'agent' ? 'agent' : 'user',
  createdAt: row.created_at,
  doneAt: row.done_at ?? undefined,
  listId: row.list_id ?? undefined,
  laterUntil: row.later_until ?? undefined,
  waitingFor: row.waiting_for ?? undefined,
  parkedAt: row.parked_at ?? undefined,
  nudge:
    row.nudge && NUDGES.includes(row.nudge)
      ? (row.nudge as TodoNudge)
      : undefined,
  ...(row.suggested && { suggested: true }),
  // An item from before the texts had a writer counts as written by who added it.
  ...(row.note !== null &&
    (row.note_by ?? row.created_by) === 'agent' && { noteByAgent: true }),
  ...(row.waiting_for !== null &&
    (row.waiting_by ?? row.created_by) === 'agent' && {
      waitingForByAgent: true,
    }),
});

// The text can come from a workspace page, so its type is checked here.
const clip = (text: unknown, length: number) =>
  (typeof text === 'string' && text.trim().slice(0, length)) || null;

const ownedBy = (owners: TodoOwner[]) => ({
  sql:
    owners.map(() => '(workspace_url = ? AND user_id = ?)').join(' OR ') || '0',
  params: owners.flatMap(({ workspaceUrl, userId }) => [workspaceUrl, userId]),
});

export type TodoStore = ReturnType<typeof openTodoStore>;

const createTodoStore = (db: DatabaseSync, now: () => number) => {
  db.exec(SCHEMA);
  const columns = db.prepare('PRAGMA table_info(todos)').all() as {
    name: string;
  }[];
  for (const [column, type] of Object.entries(LATER_COLUMNS)) {
    if (!columns.some(({ name }) => name === column))
      db.exec(`ALTER TABLE todos ADD COLUMN ${column} ${type}`);
  }
  db.exec(INDEXES);

  const byId = db.prepare('SELECT * FROM todos WHERE id = ?');
  const openForMessage = db.prepare(
    'SELECT * FROM todos WHERE workspace_url = ? AND user_id IS ? AND message_id = ? AND done_at IS NULL'
  );
  const openWithoutMessage = db.prepare(
    `SELECT * FROM todos WHERE workspace_url = ? AND user_id IS ? AND message_id IS NULL
     AND permalink IS ? AND note IS ? AND done_at IS NULL`
  );
  const insert = db.prepare(
    `INSERT INTO todos (id, workspace_url, message_id, permalink, room_name, author, excerpt, note, created_by, created_at, list_id, suggested, user_id, note_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const listById = db.prepare('SELECT id, name FROM lists WHERE id = ?');

  const toList = (row: unknown): NamedList | undefined => {
    const list = row as NamedList | undefined;
    return list && { id: list.id, name: list.name };
  };
  // An item can only be in a list that exists.
  const knownListId = (id: string | null | undefined) =>
    id && listById.get(id) ? id : null;

  // Marking an item done again keeps the first time it was done.
  const doneAtAfter = (current: Todo, done: boolean | undefined) =>
    current.doneAt ?? (done ? now() : null);

  /** Who wrote a text after a change: a text that stays the same keeps its writer. */
  const writer = (
    text: string | null,
    before: string | undefined,
    wasByAgent: boolean | undefined,
    by: Todo['createdBy']
  ) => {
    if (text !== (before ?? null)) return by;
    return wasByAgent ? 'agent' : 'user';
  };

  const get = (id: string) => {
    const row = byId.get(id) as Row | undefined;
    return row ? toTodo(row) : undefined;
  };

  /**
   * An item that is already on the list goes where it was added again: a list, or the Inbox.
   * A suggestion that is added again, not as a suggestion, is accepted. A task that the
   * user types again, in the words of the agent, is the user's text from then on.
   */
  const found = (
    row: Row,
    listId: string | null | undefined,
    { suggested, createdBy, messageId }: NewTodo
  ) => {
    if (listId !== undefined && listId !== row.list_id)
      db.prepare('UPDATE todos SET list_id = ? WHERE id = ?').run(
        listId,
        row.id
      );
    if (row.suggested && !suggested)
      db.prepare('UPDATE todos SET suggested = NULL WHERE id = ?').run(row.id);
    if (createdBy === 'user' && !messageId)
      db.prepare("UPDATE todos SET note_by = 'user' WHERE id = ?").run(row.id);
    return get(row.id) as Todo;
  };

  /**
   * Marks why an open item asks for attention, or clears the mark. A reminder
   * and a new reply also bring the item back to Now.
   */
  const nudge = (id: string, kind: TodoNudge | null) => {
    db.prepare(
      kind === 'due' || kind === 'reply'
        ? `UPDATE todos SET nudge = ?, later_until = NULL, waiting_for = NULL
           WHERE id = ? AND done_at IS NULL`
        : 'UPDATE todos SET nudge = ? WHERE id = ? AND done_at IS NULL'
    ).run(kind, id);
    return get(id);
  };

  const lists = (where = '1', params: string[] = []): NamedList[] =>
    db
      .prepare(
        `SELECT id, name FROM lists WHERE ${where} ORDER BY name COLLATE NOCASE`
      )
      .all(...params)
      .flatMap((row) => toList(row) ?? []);

  return {
    /** Gives the items saved before items had a user to this user of their workspace. */
    claim: ({ workspaceUrl, userId }: TodoOwner) => {
      db.prepare(
        'UPDATE todos SET user_id = ? WHERE workspace_url = ? AND user_id IS NULL'
      ).run(userId, workspaceUrl);
    },

    /** The items of these users: open items first, newest first; done items after, last done first. */
    list: (
      owners: TodoOwner[],
      { open, limit = 500 }: { open?: boolean; limit?: number } = {}
    ) => {
      const { sql, params } = ownedBy(owners);
      const inState = open ? 'AND done_at IS NULL' : 'AND done_at IS NOT NULL';
      const rows = db
        .prepare(
          `SELECT * FROM todos WHERE (${sql}) ${open === undefined ? '' : inState}
           ORDER BY done_at IS NOT NULL, COALESCE(done_at, created_at) DESC LIMIT ?`
        )
        .all(...params, limit) as Row[];
      return rows.map(toTodo);
    },

    get,

    /**
     * Adds an item unless an open item already covers it: the same message, or
     * else the same room link and note. Done items never block a new add.
     */
    add: (todo: NewTodo & TodoOwner): Todo => {
      // Null is the Inbox; a list that does not exist is no choice of a list.
      const listId =
        todo.listId === null ? null : knownListId(todo.listId) ?? undefined;
      if (todo.messageId) {
        const existing = openForMessage.get(
          todo.workspaceUrl,
          todo.userId,
          todo.messageId
        ) as Row | undefined;
        if (existing) return found(existing, listId, todo);
      } else {
        const existing = openWithoutMessage.get(
          todo.workspaceUrl,
          todo.userId,
          todo.permalink ?? null,
          clip(todo.note, 2000)
        ) as Row | undefined;
        if (existing) return found(existing, listId, todo);
      }
      const id = randomUUID();
      insert.run(
        id,
        todo.workspaceUrl,
        todo.messageId ?? null,
        todo.permalink ?? null,
        clip(todo.roomName, 200),
        clip(todo.author, 200),
        clip(todo.excerpt, MAX_EXCERPT_LENGTH),
        clip(todo.note, 2000),
        todo.createdBy,
        now(),
        listId ?? null,
        todo.suggested ? 1 : null,
        todo.userId,
        todo.createdBy
      );
      return get(id) as Todo;
    },

    /**
     * Undefined when the item does not exist. Setting an open item aside, taking it
     * back, marking it done and opening a done item each leave it in one state, with
     * no mark on it. A done item is not set aside: it is opened first. A text that
     * changes belongs to `by`.
     */
    update: (
      id: string,
      { note, done, listId, laterUntil, waitingFor, accepted }: TodoChanges,
      by: Todo['createdBy']
    ): Todo | undefined => {
      const current = get(id);
      if (!current) return undefined;
      // Reopening a message that is on the list again would make two open items.
      if (done === false && current.doneAt && current.messageId) {
        const other = openForMessage.get(
          current.workspaceUrl,
          current.userId ?? null,
          current.messageId
        ) as Row | undefined;
        if (other) return toTodo(other);
      }
      let later = current.laterUntil ?? null;
      let waiting = current.waitingFor ?? null;
      let parkedAt = current.parkedAt ?? null;
      const nextNote =
        note === undefined ? current.note ?? null : clip(note, 2000);
      // A caller can ask for the done state the item already has: that moves nothing.
      const doneChanges = done !== undefined && done !== !!current.doneAt;
      // Only an item that is open, and stays open, can be set aside or taken back.
      const canMove = !current.doneAt && !doneChanges;
      const isStateChange =
        doneChanges ||
        (canMove && (laterUntil !== undefined || waitingFor !== undefined));
      if (isStateChange) {
        later = null;
        waiting = null;
        // A reply from before the change, such as the one before a reopen, says nothing new.
        parkedAt = now();
      }
      if (canMove && typeof waitingFor === 'string') {
        waiting = waitingFor.trim().slice(0, 200);
      } else if (canMove && typeof laterUntil === 'number') {
        later = laterUntil;
      }
      db.prepare(
        `UPDATE todos SET note = ?, done_at = ?, list_id = ?, later_until = ?,
         waiting_for = ?, parked_at = ?, nudge = ?, suggested = ?, note_by = ?,
         waiting_by = ? WHERE id = ?`
      ).run(
        nextNote,
        done === false ? null : doneAtAfter(current, done),
        listId === undefined ? current.listId ?? null : knownListId(listId),
        later,
        waiting,
        parkedAt,
        isStateChange ? null : current.nudge ?? null,
        current.suggested && !accepted ? 1 : null,
        writer(nextNote, current.note, current.noteByAgent, by),
        writer(waiting, current.waitingFor, current.waitingForByAgent, by),
        id
      );
      return get(id);
    },

    nudge,

    /** Brings back to Now the open items whose time came, and returns them. */
    takeDue: (owners: TodoOwner[]): Todo[] => {
      const { sql, params } = ownedBy(owners);
      const due = db
        .prepare(
          `SELECT id FROM todos WHERE (${sql}) AND done_at IS NULL AND later_until <= ?`
        )
        .all(...params, now()) as { id: string }[];
      return due.flatMap(({ id }) => nudge(id, 'due') ?? []);
    },

    /**
     * The lists that hold an item of these users, and the empty ones.
     * shortcut: a list has no user of its own, so two users who type the same name share
     * the list, and an empty list shows to both; give lists a user if that is a problem.
     */
    lists: (owners: TodoOwner[]) => {
      const { sql, params } = ownedBy(owners);
      return lists(
        `id NOT IN (SELECT list_id FROM todos WHERE list_id IS NOT NULL)
         OR id IN (SELECT list_id FROM todos WHERE list_id IS NOT NULL AND (${sql}))`,
        params
      );
    },

    /**
     * Makes a list, or renames the list with this ID. A new list with a name that a
     * list already has gives that list; a rename to it gives nothing. An empty name
     * and the name of the Inbox give nothing.
     */
    saveList: (id: string | null, name: string): NamedList | undefined => {
      const clean = clip(name, MAX_LIST_NAME_LENGTH);
      if (!clean || isInboxName(clean)) return undefined;
      // SQLite takes only the letters A to Z as the same in both cases.
      const taken = lists().find(
        (list) => list.name.toLowerCase() === clean.toLowerCase()
      );
      if (taken && taken.id !== id) return id ? undefined : taken;
      if (id) {
        db.prepare('UPDATE lists SET name = ? WHERE id = ?').run(clean, id);
        return toList(listById.get(id));
      }
      const newId = randomUUID();
      db.prepare(
        'INSERT INTO lists (id, name, created_at) VALUES (?, ?, ?)'
      ).run(newId, clean, now());
      return { id: newId, name: clean };
    },

    /** Takes the items of these users out of the list, to the Inbox; the list goes when no other user has items in it. */
    removeList: (owners: TodoOwner[], id: string) => {
      const { sql, params } = ownedBy(owners);
      db.prepare(
        `UPDATE todos SET list_id = NULL WHERE list_id = ? AND (${sql})`
      ).run(id, ...params);
      db.prepare(
        'DELETE FROM lists WHERE id = ? AND NOT EXISTS (SELECT 1 FROM todos WHERE list_id = lists.id)'
      ).run(id);
    },

    remove: (id: string) => {
      db.prepare('DELETE FROM todos WHERE id = ?').run(id);
    },

    close: () => db.close(),
  };
};

/** Keeps the To-do list on this device. */
export const openTodoStore = (filePath: string, now = () => Date.now()) =>
  // shortcut: plain text on disk, as the agent conversations; encrypt both together.
  openDatabase(filePath, (db) => createTodoStore(db, now));
