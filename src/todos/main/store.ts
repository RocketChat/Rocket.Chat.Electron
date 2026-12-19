import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { openDatabase } from '../../utils/openDatabase';
import type {
  NamedList,
  NewTodo,
  Todo,
  TodoChanges,
  TodoNudge,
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
CREATE UNIQUE INDEX IF NOT EXISTS todos_open_message
  ON todos (workspace_url, message_id) WHERE done_at IS NULL AND message_id IS NOT NULL;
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
};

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
};

const toTodo = (row: Row): Todo => ({
  id: row.id,
  workspaceUrl: row.workspace_url,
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
});

// The text can come from a workspace page, so its type is checked here.
const clip = (text: unknown, length: number) =>
  (typeof text === 'string' && text.trim().slice(0, length)) || null;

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

  const byId = db.prepare('SELECT * FROM todos WHERE id = ?');
  const openForMessage = db.prepare(
    'SELECT * FROM todos WHERE workspace_url = ? AND message_id = ? AND done_at IS NULL'
  );
  const openWithoutMessage = db.prepare(
    `SELECT * FROM todos WHERE workspace_url = ? AND message_id IS NULL
     AND permalink IS ? AND note IS ? AND done_at IS NULL`
  );
  const insert = db.prepare(
    `INSERT INTO todos (id, workspace_url, message_id, permalink, room_name, author, excerpt, note, created_by, created_at, list_id, suggested)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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

  const get = (id: string) => {
    const row = byId.get(id) as Row | undefined;
    return row ? toTodo(row) : undefined;
  };

  /**
   * An item that is already on the list goes where it was added again: a list, or the Inbox.
   * A suggestion that is added again, not as a suggestion, is accepted.
   */
  const found = (
    row: Row,
    listId: string | null | undefined,
    suggested: boolean | undefined
  ) => {
    if (listId !== undefined && listId !== row.list_id)
      db.prepare('UPDATE todos SET list_id = ? WHERE id = ?').run(
        listId,
        row.id
      );
    if (row.suggested && !suggested)
      db.prepare('UPDATE todos SET suggested = NULL WHERE id = ?').run(row.id);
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

  const lists = (): NamedList[] =>
    db
      .prepare('SELECT id, name FROM lists ORDER BY name COLLATE NOCASE')
      .all()
      .flatMap((row) => toList(row) ?? []);

  return {
    /** Open items first, newest first; done items after, last done first. */
    list: ({
      workspaceUrl,
      open,
      limit = 500,
    }: { workspaceUrl?: string; open?: boolean; limit?: number } = {}) => {
      const where: string[] = [];
      const params: (string | number)[] = [];
      if (workspaceUrl) {
        where.push('workspace_url = ?');
        params.push(workspaceUrl);
      }
      if (open !== undefined)
        where.push(open ? 'done_at IS NULL' : 'done_at IS NOT NULL');
      const rows = db
        .prepare(
          `SELECT * FROM todos ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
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
    add: (todo: NewTodo): Todo => {
      // Null is the Inbox; a list that does not exist is no choice of a list.
      const listId =
        todo.listId === null ? null : knownListId(todo.listId) ?? undefined;
      if (todo.messageId) {
        const existing = openForMessage.get(
          todo.workspaceUrl,
          todo.messageId
        ) as Row | undefined;
        if (existing) return found(existing, listId, todo.suggested);
      } else {
        const existing = openWithoutMessage.get(
          todo.workspaceUrl,
          todo.permalink ?? null,
          clip(todo.note, 2000)
        ) as Row | undefined;
        if (existing) return found(existing, listId, todo.suggested);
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
        todo.suggested ? 1 : null
      );
      return get(id) as Todo;
    },

    /**
     * Undefined when the item does not exist. Setting an open item aside, taking it
     * back, marking it done and opening a done item each leave it in one state, with
     * no mark on it. A done item is not set aside: it is opened first.
     */
    update: (
      id: string,
      { note, done, listId, laterUntil, waitingFor, accepted }: TodoChanges
    ): Todo | undefined => {
      const current = get(id);
      if (!current) return undefined;
      // Reopening a message that is on the list again would make two open items.
      if (done === false && current.doneAt && current.messageId) {
        const other = openForMessage.get(
          current.workspaceUrl,
          current.messageId
        ) as Row | undefined;
        if (other) return toTodo(other);
      }
      let later = current.laterUntil ?? null;
      let waiting = current.waitingFor ?? null;
      let parkedAt = current.parkedAt ?? null;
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
         waiting_for = ?, parked_at = ?, nudge = ?, suggested = ? WHERE id = ?`
      ).run(
        note === undefined ? current.note ?? null : clip(note, 2000),
        done === false ? null : doneAtAfter(current, done),
        listId === undefined ? current.listId ?? null : knownListId(listId),
        later,
        waiting,
        parkedAt,
        isStateChange ? null : current.nudge ?? null,
        current.suggested && !accepted ? 1 : null,
        id
      );
      return get(id);
    },

    nudge,

    /** Brings back to Now the open items whose time came, and returns them. */
    takeDue: (): Todo[] =>
      (
        db
          .prepare(
            'SELECT id FROM todos WHERE done_at IS NULL AND later_until <= ?'
          )
          .all(now()) as { id: string }[]
      ).flatMap(({ id }) => nudge(id, 'due') ?? []),

    lists,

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

    /** Removes the list; its items stay, in the Inbox. */
    removeList: (id: string) => {
      db.prepare('UPDATE todos SET list_id = NULL WHERE list_id = ?').run(id);
      db.prepare('DELETE FROM lists WHERE id = ?').run(id);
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
