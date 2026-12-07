import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { NewTodo, Todo, TodoChanges } from '../common';
import { MAX_EXCERPT_LENGTH } from '../common';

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
`;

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
});

const clip = (text: string | undefined, length: number) => {
  const trimmed = text?.trim();
  return trimmed ? trimmed.slice(0, length) : null;
};

export type TodoStore = ReturnType<typeof openTodoStore>;

/** Keeps the To-do list on this device. */
export const openTodoStore = (filePath: string, now = () => Date.now()) => {
  // SQLite creates the file but not its folder, which does not exist on the first run.
  if (filePath !== ':memory:')
    mkdirSync(path.dirname(filePath), { recursive: true });
  // shortcut: plain text on disk, as the agent conversations; encrypt both together.
  const db = new DatabaseSync(filePath);
  if (filePath !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);

  const byId = db.prepare('SELECT * FROM todos WHERE id = ?');
  const openForMessage = db.prepare(
    'SELECT * FROM todos WHERE workspace_url = ? AND message_id = ? AND done_at IS NULL'
  );
  const insert = db.prepare(
    `INSERT INTO todos (id, workspace_url, message_id, permalink, room_name, author, excerpt, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Marking an item done again keeps the first time it was done.
  const doneAtAfter = (current: Todo, done: boolean | undefined) =>
    current.doneAt ?? (done ? now() : null);

  const get = (id: string) => {
    const row = byId.get(id) as Row | undefined;
    return row ? toTodo(row) : undefined;
  };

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

    /** Adds an item; a message that is already on the list returns its open item. */
    add: (todo: NewTodo): Todo => {
      if (todo.messageId) {
        const existing = openForMessage.get(
          todo.workspaceUrl,
          todo.messageId
        ) as Row | undefined;
        if (existing) return toTodo(existing);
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
        now()
      );
      return get(id) as Todo;
    },

    /** Undefined when the item does not exist. */
    update: (id: string, { note, done }: TodoChanges): Todo | undefined => {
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
      db.prepare('UPDATE todos SET note = ?, done_at = ? WHERE id = ?').run(
        note === undefined ? current.note ?? null : clip(note, 2000),
        done === false ? null : doneAtAfter(current, done),
        id
      );
      return get(id);
    },

    remove: (id: string) => {
      db.prepare('DELETE FROM todos WHERE id = ?').run(id);
    },

    close: () => db.close(),
  };
};
