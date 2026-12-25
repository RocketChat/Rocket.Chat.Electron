import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { openDatabase } from '../../utils/openDatabase';
import { AGENT_ACTION_GROUPS, newDraftWorkspace, previewOf } from '../common';
import type {
  AgentActionGroup,
  AgentDraft,
  AgentMessageTools,
  AgentPromptView,
  AgentProposal,
  AgentProvider,
  AgentQueuedPrompt,
  AgentRuntimeMode,
} from '../common';

export type Conversation = {
  id: string;
  workspaceUrl: string;
  title: string;
  agent: AgentProvider;
  runtimeMode: AgentRuntimeMode;
  messageTools: AgentMessageTools;
  /** The workspace user whose token the agent reads with; only that user sees the conversation. */
  userId: string | null;
  acpSessionId: string | null;
  /** The model of the last prompt, as the agent names it. */
  model: string | null;
  /** When the user pinned the conversation to the top of the list, or null. */
  pinnedAt: number | null;
  /** When the user moved the conversation out of the list, or null. */
  archivedAt: number | null;
  /** What the user told the agent to do in each turn of this conversation, or null. */
  instructions: string | null;
  /** The instructions are the room's default, which the user did not change here; absent otherwise. */
  instructionsFromRoom?: true;
  /** The room or thread open in the workspace view at the first prompt. */
  place: AgentPromptView | null;
  /** The start of the last answer, as plain text on one line. */
  preview: string | null;
  /** The scheduled task that started the conversation; absent for one that the user started. */
  scheduledTaskId?: string;
  /** The user keeps the conversation out of what the agent finds in past conversations; absent otherwise. */
  keptOut?: true;
  createdAt: number;
  updatedAt: number;
};

/** One row of a conversation transcript, in the order it happened. */
export type EntryKind =
  | 'user'
  | 'agent'
  | 'thought'
  | 'tool'
  | 'permission'
  | 'proposal'
  | 'action'
  | 'aboutUser'
  | 'aboutUserRooms'
  | 'savedNote'
  | 'skill'
  | 'sources'
  | 'note'
  | 'error';

export type Entry = {
  id: number;
  conversationId: string;
  kind: EntryKind;
  ref: string | null;
  text: string;
  data: unknown;
  createdAt: number;
};

export type AgentStore = ReturnType<typeof openAgentStore>;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS conversations (
    id TEXT PRIMARY KEY,
    workspace_url TEXT NOT NULL,
    title TEXT NOT NULL,
    agent TEXT NOT NULL,
    acp_session_id TEXT,
    model TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS conversations_recent
    ON conversations (workspace_url, updated_at DESC);
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    ref TEXT,
    text TEXT NOT NULL DEFAULT '',
    data TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS entries_order ON entries (conversation_id, id);
  CREATE UNIQUE INDEX IF NOT EXISTS entries_ref
    ON entries (conversation_id, ref) WHERE ref IS NOT NULL;
  CREATE TABLE IF NOT EXISTS seen_urls (
    conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    PRIMARY KEY (conversation_id, url)
  );
  CREATE TABLE IF NOT EXISTS seen_people (
    conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
    username TEXT NOT NULL,
    name TEXT,
    PRIMARY KEY (conversation_id, username)
  );
  CREATE TABLE IF NOT EXISTS queued_prompts (
    conversation_id TEXT PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
    prompts TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS drafts (
    key TEXT PRIMARY KEY,
    conversation_id TEXT REFERENCES conversations (id) ON DELETE CASCADE,
    draft TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_cards (
    workspace_url TEXT NOT NULL,
    username TEXT NOT NULL,
    card TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (workspace_url, username)
  );
`;

type ConversationRow = {
  id: string;
  workspace_url: string;
  title: string;
  agent: AgentProvider;
  runtime_mode: AgentRuntimeMode;
  draft_tool: number;
  send_tool: number;
  action_tools: string;
  user_id: string | null;
  acp_session_id: string | null;
  model: string | null;
  pinned_at: number | null;
  archived_at: number | null;
  instructions: string | null;
  instructions_from_room: number;
  scheduled_task_id: string | null;
  kept_out: number;
  place: string | null;
  preview: string | null;
  created_at: number;
  updated_at: number;
};

type EntryRow = {
  id: number;
  conversation_id: string;
  kind: EntryKind;
  ref: string | null;
  text: string;
  data: string | null;
  created_at: number;
};

// The place of a conversation comes from its first prompt, so no column has to follow it.
const SELECT_CONVERSATIONS = `SELECT c.*, (
  SELECT json_extract(e.data, '$.view') FROM entries e
  WHERE e.conversation_id = c.id AND e.kind = 'user' ORDER BY e.id LIMIT 1
) AS place, (
  SELECT substr(e.text, 1, 600) FROM entries e
  WHERE e.conversation_id = c.id AND e.kind = 'agent' AND trim(e.text) <> '' ORDER BY e.id DESC LIMIT 1
) AS preview FROM conversations c`;

// Only known groups count, so a group that a later version removes is dropped.
const actionsOf = (value: string): AgentActionGroup[] =>
  AGENT_ACTION_GROUPS.filter((group) => value.split(',').includes(group));

const toConversation = (row: ConversationRow): Conversation => ({
  id: row.id,
  workspaceUrl: row.workspace_url,
  title: row.title,
  agent: row.agent,
  runtimeMode: row.runtime_mode,
  messageTools: {
    draft: row.draft_tool === 1,
    send: row.send_tool === 1,
    actions: actionsOf(row.action_tools),
  },
  userId: row.user_id,
  acpSessionId: row.acp_session_id,
  model: row.model,
  pinnedAt: row.pinned_at,
  archivedAt: row.archived_at,
  instructions: row.instructions,
  ...(row.instructions_from_room === 1 && {
    instructionsFromRoom: true as const,
  }),
  place: row.place === null ? null : JSON.parse(row.place),
  preview: row.preview === null ? null : previewOf(row.preview),
  ...(row.scheduled_task_id && { scheduledTaskId: row.scheduled_task_id }),
  ...(row.kept_out === 1 && { keptOut: true as const }),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const toEntry = (row: EntryRow): Entry => ({
  id: row.id,
  conversationId: row.conversation_id,
  kind: row.kind,
  ref: row.ref,
  text: row.text,
  data: row.data === null ? null : JSON.parse(row.data),
  createdAt: row.created_at,
});

const SNIPPET_LENGTH = 60;

/** About `length` characters of the text on one line, with the first match of the term near the start. */
export const snippetAround = (
  text: string,
  term: string,
  length = SNIPPET_LENGTH
) => {
  const line = text.replace(/\s+/g, ' ').trim();
  const at = Math.max(0, line.toLowerCase().indexOf(term.toLowerCase()));
  const start = Math.max(0, Math.min(at - 20, line.length - length));
  const end = start + length;
  return `${start > 0 ? '…' : ''}${line.slice(start, end).trim()}${
    end < line.length ? '…' : ''
  }`;
};

const createAgentStore = (db: DatabaseSync, now: () => number) => {
  // SQLite's own lower() and LIKE change the case of ASCII letters only.
  db.function('unicode_lower', { deterministic: true }, (text) =>
    typeof text === 'string' ? text.toLowerCase() : text
  );
  db.exec(SCHEMA);
  // A database from an earlier build has no model column yet.
  const columns = db.prepare('PRAGMA table_info(conversations)').all() as {
    name: string;
  }[];
  if (!columns.some(({ name }) => name === 'model'))
    db.exec('ALTER TABLE conversations ADD COLUMN model TEXT');
  if (!columns.some(({ name }) => name === 'user_id'))
    db.exec('ALTER TABLE conversations ADD COLUMN user_id TEXT');
  if (!columns.some(({ name }) => name === 'pinned_at'))
    db.exec('ALTER TABLE conversations ADD COLUMN pinned_at INTEGER');
  if (!columns.some(({ name }) => name === 'archived_at'))
    db.exec('ALTER TABLE conversations ADD COLUMN archived_at INTEGER');
  if (!columns.some(({ name }) => name === 'instructions'))
    db.exec('ALTER TABLE conversations ADD COLUMN instructions TEXT');
  if (!columns.some(({ name }) => name === 'instructions_from_room'))
    db.exec(
      'ALTER TABLE conversations ADD COLUMN instructions_from_room INTEGER NOT NULL DEFAULT 0'
    );
  // Conversations from before automatic titles keep the title they have.
  if (!columns.some(({ name }) => name === 'awaits_title'))
    db.exec(
      'ALTER TABLE conversations ADD COLUMN awaits_title INTEGER NOT NULL DEFAULT 0'
    );
  if (!columns.some(({ name }) => name === 'scheduled_task_id'))
    db.exec('ALTER TABLE conversations ADD COLUMN scheduled_task_id TEXT');
  // Conversations from before the access modes asked first.
  if (!columns.some(({ name }) => name === 'runtime_mode'))
    db.exec(
      "ALTER TABLE conversations ADD COLUMN runtime_mode TEXT NOT NULL DEFAULT 'approval-required'"
    );
  // Conversations from before each one had its own message tools: they get none.
  if (!columns.some(({ name }) => name === 'draft_tool'))
    db.exec(
      'ALTER TABLE conversations ADD COLUMN draft_tool INTEGER NOT NULL DEFAULT 0'
    );
  if (!columns.some(({ name }) => name === 'send_tool'))
    db.exec(
      'ALTER TABLE conversations ADD COLUMN send_tool INTEGER NOT NULL DEFAULT 0'
    );
  if (!columns.some(({ name }) => name === 'action_tools'))
    db.exec(
      "ALTER TABLE conversations ADD COLUMN action_tools TEXT NOT NULL DEFAULT ''"
    );
  if (!columns.some(({ name }) => name === 'kept_out'))
    db.exec(
      'ALTER TABLE conversations ADD COLUMN kept_out INTEGER NOT NULL DEFAULT 0'
    );
  // No agent runs before the store opens, so a question still waiting lost its turn.
  db.exec(
    `UPDATE entries SET data = json_set(data, '$.status', 'cancelled')
     WHERE kind = 'permission' AND json_extract(data, '$.status') = 'waiting'`
  );
  // A send or a save that the app quit during can be done again: the same message ID posts once.
  db.exec(
    `UPDATE entries SET data = json_set(data, '$.status', 'failed', '$.error', 'The app closed before it finished. Try again.')
     WHERE kind = 'proposal' AND json_extract(data, '$.status') IN ('sending', 'saving')`
  );
  // An action that the app quit during may or may not have run: the user checks and tries again.
  db.exec(
    `UPDATE entries SET data = json_set(data, '$.status', 'failed', '$.error', 'The app closed before the workspace answered. Check the room before you try again.')
     WHERE kind = 'action' AND json_extract(data, '$.status') = 'running'`
  );
  // A reading of the user's messages that the app quit during starts again from the choice.
  db.exec(
    `UPDATE entries SET data = json_set(data, '$.status', 'choosing')
     WHERE kind = 'aboutUserRooms' AND json_extract(data, '$.status') = 'reading'`
  );

  const touch = db.prepare(
    'UPDATE conversations SET updated_at = ? WHERE id = ?'
  );

  const createConversation = ({
    workspaceUrl,
    userId = null,
    title,
    agent,
    runtimeMode = 'approval-required',
    messageTools = { draft: false, send: false, actions: [] },
    scheduledTaskId,
    awaitsTitle = false,
    roomInstructions = null,
  }: {
    workspaceUrl: string;
    userId?: string | null;
    title: string;
    agent: AgentProvider;
    runtimeMode?: AgentRuntimeMode;
    messageTools?: AgentMessageTools;
    scheduledTaskId?: string;
    /** The title is only the start of the prompt, so the agent can write a better one. */
    awaitsTitle?: boolean;
    /** The default instructions of the room that the user starts it in; it keeps its own copy. */
    roomInstructions?: string | null;
  }): Conversation => {
    const id = randomUUID();
    const at = now();
    db.prepare(
      'INSERT INTO conversations (id, workspace_url, user_id, title, agent, runtime_mode, draft_tool, send_tool, action_tools, scheduled_task_id, awaits_title, instructions, instructions_from_room, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      workspaceUrl,
      userId,
      title,
      agent,
      runtimeMode,
      Number(messageTools.draft),
      Number(messageTools.send),
      messageTools.actions.join(','),
      scheduledTaskId ?? null,
      Number(awaitsTitle),
      roomInstructions,
      Number(roomInstructions !== null),
      at,
      at
    );
    return {
      id,
      workspaceUrl,
      title,
      agent,
      runtimeMode,
      messageTools,
      userId,
      acpSessionId: null,
      model: null,
      pinnedAt: null,
      archivedAt: null,
      instructions: roomInstructions,
      ...(roomInstructions !== null && { instructionsFromRoom: true as const }),
      place: null,
      preview: null,
      ...(scheduledTaskId && { scheduledTaskId }),
      createdAt: at,
      updatedAt: at,
    };
  };

  const getConversation = (id: string): Conversation | null => {
    const row = db.prepare(`${SELECT_CONVERSATIONS} WHERE c.id = ?`).get(id) as
      | ConversationRow
      | undefined;
    return row ? toConversation(row) : null;
  };

  /** The conversations of one workspace user: the pinned ones first, latest pin first, then the newest. */
  const listUserConversations = (
    workspaceUrl: string,
    userId: string
  ): Conversation[] =>
    (
      db
        .prepare(
          `${SELECT_CONVERSATIONS} WHERE c.workspace_url = ? AND c.user_id = ? ORDER BY c.pinned_at IS NULL, c.pinned_at DESC, c.updated_at DESC`
        )
        .all(workspaceUrl, userId) as ConversationRow[]
    ).map(toConversation);

  /**
   * The conversations of one workspace user whose prompts or answers contain
   * the term in any case, each with a short part of the text around the first match.
   */
  const searchUserConversations = (
    workspaceUrl: string,
    userId: string,
    term: string,
    snippetLength = SNIPPET_LENGTH
  ): { conversationId: string; snippet: string }[] => {
    const pattern = `%${term.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`;
    const rows = db
      .prepare(
        `SELECT c.id AS id, e.text AS text FROM conversations c
         JOIN entries e ON e.id = (
           SELECT id FROM entries
           WHERE conversation_id = c.id AND kind IN ('user', 'agent')
             AND unicode_lower(text) LIKE ? ESCAPE '\\'
           ORDER BY id LIMIT 1
         )
         WHERE c.workspace_url = ? AND c.user_id = ?
         ORDER BY c.updated_at DESC`
      )
      .all(pattern, workspaceUrl, userId) as { id: string; text: string }[];
    return rows.map(({ id, text }) => ({
      conversationId: id,
      snippet: snippetAround(text, term, snippetLength),
    }));
  };

  /**
   * Gives the conversations saved before they had a user to the first user who
   * opens the workspace's agent.
   * shortcut: correct while one person used the agent before this change (developer builds only); delete with the next database reset.
   */
  const claimConversations = (workspaceUrl: string, userId: string) => {
    db.prepare(
      'UPDATE conversations SET user_id = ? WHERE workspace_url = ? AND user_id IS NULL'
    ).run(userId, workspaceUrl);
  };

  const setSessionId = (id: string, acpSessionId: string | null) => {
    db.prepare('UPDATE conversations SET acp_session_id = ? WHERE id = ?').run(
      acpSessionId,
      id
    );
  };

  const setModel = (id: string, model: string) => {
    db.prepare('UPDATE conversations SET model = ? WHERE id = ?').run(
      model,
      id
    );
  };

  const setRuntimeMode = (id: string, runtimeMode: AgentRuntimeMode) => {
    db.prepare('UPDATE conversations SET runtime_mode = ? WHERE id = ?').run(
      runtimeMode,
      id
    );
  };

  const setMessageTools = (
    id: string,
    { draft, send, actions }: AgentMessageTools
  ) => {
    db.prepare(
      'UPDATE conversations SET draft_tool = ?, send_tool = ?, action_tools = ? WHERE id = ?'
    ).run(Number(draft), Number(send), actions.join(','), id);
  };

  const renameConversation = (id: string, title: string) => {
    db.prepare(
      'UPDATE conversations SET title = ?, awaits_title = 0 WHERE id = ?'
    ).run(title, id);
  };

  /** Whether the conversation still waits for its automatic title; true only once. */
  const takeAwaitsTitle = (id: string) =>
    db
      .prepare(
        'UPDATE conversations SET awaits_title = 0 WHERE id = ? AND awaits_title = 1'
      )
      .run(id).changes === 1;

  const setPinned = (id: string, pinned: boolean) => {
    db.prepare('UPDATE conversations SET pinned_at = ? WHERE id = ?').run(
      pinned ? now() : null,
      id
    );
  };

  const setArchived = (id: string, archived: boolean) => {
    db.prepare('UPDATE conversations SET archived_at = ? WHERE id = ?').run(
      archived ? now() : null,
      id
    );
  };

  const setKeptOut = (id: string, keptOut: boolean) => {
    db.prepare('UPDATE conversations SET kept_out = ? WHERE id = ?').run(
      Number(keptOut),
      id
    );
  };

  /** Whether the user keeps any conversation, of any workspace, out of the past conversations. */
  const hasKeptOut = () =>
    db
      .prepare('SELECT 1 FROM conversations WHERE kept_out = 1 LIMIT 1')
      .get() !== undefined;

  /** Empty text removes the instructions. */
  const setInstructions = (id: string, text: string) => {
    db.prepare(
      'UPDATE conversations SET instructions = ?, instructions_from_room = 0 WHERE id = ?'
    ).run(text || null, id);
  };

  const deleteConversation = (id: string) => {
    db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  };

  /**
   * Adds a transcript entry. An entry with a `ref` (a streamed message or a tool call id)
   * is updated in place when it comes again: `append` adds to its text, `replace` swaps it.
   */
  const putEntry = ({
    conversationId,
    kind,
    text = '',
    data,
    ref,
    mode = 'replace',
  }: {
    conversationId: string;
    kind: EntryKind;
    text?: string;
    data?: unknown;
    ref?: string;
    mode?: 'append' | 'replace';
  }) => {
    const at = now();
    const json = data === undefined ? null : JSON.stringify(data);
    if (ref === undefined) {
      db.prepare(
        'INSERT INTO entries (conversation_id, kind, text, data, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(conversationId, kind, text, json, at);
    } else {
      const merge =
        mode === 'append'
          ? 'text = entries.text || excluded.text'
          : 'text = excluded.text';
      db.prepare(
        `INSERT INTO entries (conversation_id, kind, ref, text, data, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (conversation_id, ref) WHERE ref IS NOT NULL
         DO UPDATE SET ${merge}, data = COALESCE(excluded.data, entries.data)`
      ).run(conversationId, kind, ref, text, json, at);
    }
    touch.run(at, conversationId);
  };

  /** Records URLs that came back in workspace data, so the view can tell them from URLs the agent wrote. */
  const addSeenUrls = (conversationId: string, urls: string[]) => {
    const insert = db.prepare(
      'INSERT OR IGNORE INTO seen_urls (conversation_id, url) VALUES (?, ?)'
    );
    for (const url of urls) insert.run(conversationId, url);
  };

  const hasSeenUrl = (conversationId: string, url: string) =>
    db
      .prepare('SELECT 1 FROM seen_urls WHERE conversation_id = ? AND url = ?')
      .get(conversationId, url) !== undefined;

  /** Records the people found in workspace data, so the view can open a card from their names. */
  const addSeenPeople = (
    conversationId: string,
    people: { username: string; name?: string }[]
  ) => {
    const insert = db.prepare(
      'INSERT INTO seen_people (conversation_id, username, name) VALUES (?, ?, ?) ON CONFLICT (conversation_id, username) DO UPDATE SET name = COALESCE(excluded.name, seen_people.name)'
    );
    for (const { username, name } of people)
      insert.run(conversationId, username, name ?? null);
  };

  const listSeenPeople = (conversationId: string) =>
    (
      db
        .prepare(
          'SELECT username, name FROM seen_people WHERE conversation_id = ? ORDER BY username'
        )
        .all(conversationId) as { username: string; name: string | null }[]
    ).map(({ username, name }) => (name ? { username, name } : { username }));

  const listEntries = (conversationId: string): Entry[] =>
    (
      db
        .prepare('SELECT * FROM entries WHERE conversation_id = ? ORDER BY id')
        .all(conversationId) as EntryRow[]
    ).map(toEntry);

  const getEntry = (conversationId: string, ref: string): Entry | null => {
    const row = db
      .prepare('SELECT * FROM entries WHERE conversation_id = ? AND ref = ?')
      .get(conversationId, ref) as EntryRow | undefined;
    return row ? toEntry(row) : null;
  };

  const getSetting = <T>(key: string): T | null => {
    const row = db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : null;
  };

  const setSetting = (key: string, value: unknown) => {
    db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
    ).run(key, JSON.stringify(value));
  };

  /** The prompts that wait for the answer of the conversation to end, in their order. */
  const getQueuedPrompts = (conversationId: string): AgentQueuedPrompt[] => {
    const row = db
      .prepare('SELECT prompts FROM queued_prompts WHERE conversation_id = ?')
      .get(conversationId) as { prompts: string } | undefined;
    return row ? JSON.parse(row.prompts) : [];
  };

  const setQueuedPrompts = (
    conversationId: string,
    prompts: AgentQueuedPrompt[]
  ) => {
    if (prompts.length === 0) {
      db.prepare('DELETE FROM queued_prompts WHERE conversation_id = ?').run(
        conversationId
      );
      return;
    }
    db.prepare(
      'INSERT INTO queued_prompts (conversation_id, prompts) VALUES (?, ?) ON CONFLICT (conversation_id) DO UPDATE SET prompts = excluded.prompts'
    ).run(conversationId, JSON.stringify(prompts));
  };

  const getDraft = (key: string): AgentDraft | null => {
    const row = db
      .prepare('SELECT draft FROM drafts WHERE key = ?')
      .get(key) as { draft: string } | undefined;
    return row ? JSON.parse(row.draft) : null;
  };

  /** Null deletes the draft. A draft of a deleted conversation is not saved. */
  const setDraft = (key: string, draft: AgentDraft | null) => {
    const conversationId = newDraftWorkspace(key) ? null : key;
    if (!draft) {
      db.prepare('DELETE FROM drafts WHERE key = ?').run(key);
      return;
    }
    if (conversationId && !getConversation(conversationId)) return;
    db.prepare(
      'INSERT INTO drafts (key, conversation_id, draft) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET draft = excluded.draft'
    ).run(key, conversationId, JSON.stringify(draft));
  };

  /** The last card read for a person, shown while the card loads again. */
  const getUserCard = <T>(workspaceUrl: string, username: string): T | null => {
    const row = db
      .prepare(
        'SELECT card FROM user_cards WHERE workspace_url = ? AND username = ?'
      )
      .get(workspaceUrl, username) as { card: string } | undefined;
    return row ? (JSON.parse(row.card) as T) : null;
  };

  const putUserCard = (
    workspaceUrl: string,
    username: string,
    card: unknown
  ) => {
    db.prepare(
      'INSERT INTO user_cards (workspace_url, username, card, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (workspace_url, username) DO UPDATE SET card = excluded.card, updated_at = excluded.updated_at'
    ).run(workspaceUrl, username, JSON.stringify(card), now());
  };

  /** The last conversation that each scheduled task started, and whether its last row is an error. */
  const lastScheduledRuns = () => {
    const rows = db
      .prepare(
        `SELECT c.scheduled_task_id AS task_id, c.id, c.created_at, (
          SELECT e.kind FROM entries e WHERE e.conversation_id = c.id ORDER BY e.id DESC LIMIT 1
        ) = 'error' AS failed FROM conversations c
        WHERE c.scheduled_task_id IS NOT NULL ORDER BY c.created_at`
      )
      .all() as {
      task_id: string;
      id: string;
      created_at: number;
      failed: number | null;
    }[];
    const runs: Record<
      string,
      { conversationId: string; at: number; failed: boolean }
    > = {};
    for (const row of rows) {
      runs[row.task_id] = {
        conversationId: row.id,
        at: row.created_at,
        failed: row.failed === 1,
      };
    }
    return runs;
  };

  /** Every proposed message with a send time that did not go out yet, the earliest first. */
  const listTimedProposals = () =>
    (
      db
        .prepare(
          `SELECT e.conversation_id, e.ref, e.data, c.workspace_url, c.user_id
           FROM entries e JOIN conversations c ON c.id = e.conversation_id
           WHERE e.kind = 'proposal'
             AND json_extract(e.data, '$.sendAt') IS NOT NULL
             AND json_extract(e.data, '$.status') IN ('scheduled', 'proposed', 'failed')
           ORDER BY json_extract(e.data, '$.sendAt')`
        )
        .all() as {
        conversation_id: string;
        ref: string;
        data: string;
        workspace_url: string;
        user_id: string | null;
      }[]
    ).map((row) => ({
      conversationId: row.conversation_id,
      workspaceUrl: row.workspace_url,
      userId: row.user_id,
      proposalId: row.ref.slice('proposal:'.length),
      proposal: JSON.parse(row.data) as AgentProposal & { sendAt: number },
    }));

  const deleteUserCard = (workspaceUrl: string, username: string) => {
    db.prepare(
      'DELETE FROM user_cards WHERE workspace_url = ? AND username = ?'
    ).run(workspaceUrl, username);
  };

  return {
    createConversation,
    getConversation,
    listUserConversations,
    searchUserConversations,
    claimConversations,
    setSessionId,
    setModel,
    setRuntimeMode,
    setMessageTools,
    renameConversation,
    takeAwaitsTitle,
    setPinned,
    setArchived,
    setKeptOut,
    hasKeptOut,
    setInstructions,
    lastScheduledRuns,
    listTimedProposals,
    deleteConversation,
    putEntry,
    listEntries,
    getEntry,
    addSeenUrls,
    hasSeenUrl,
    addSeenPeople,
    listSeenPeople,
    getSetting,
    setSetting,
    getQueuedPrompts,
    setQueuedPrompts,
    getDraft,
    setDraft,
    getUserCard,
    putUserCard,
    deleteUserCard,
    close: () => db.close(),
  };
};

/** Keeps agent conversations on this device so the user can return to them. */
export const openAgentStore = (filePath: string, now = () => Date.now()) =>
  // shortcut: plain text on disk, no encryption; secure it together with the E2EE work.
  openDatabase(filePath, (db) => createAgentStore(db, now), {
    enableForeignKeyConstraints: true,
  });
