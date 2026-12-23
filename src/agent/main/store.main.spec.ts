import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { previewOf } from '../common';
import { openAgentStore } from './store';

describe('openAgentStore', () => {
  let clock = 1000;
  const now = () => ++clock;

  describe('with a file that does not open', () => {
    let dir: string;
    let file: string;

    beforeEach(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'damaged-store-'));
      file = path.join(dir, 'store.db');
    });

    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('keeps a damaged file under another name, with the files that belong to it, and starts a new one', () => {
      writeFileSync(file, 'Not a database. '.repeat(500));
      writeFileSync(`${file}-shm`, 'index');

      const store = openAgentStore(file, now);
      store.close();

      const names = readdirSync(dir);
      const kept = names.find((name) => /^store\.db\.damaged-\d+$/.test(name));
      expect(readFileSync(path.join(dir, String(kept)), 'utf8')).toContain(
        'Not a database.'
      );
      expect(names).toContain(`${kept}-shm`);
      expect(names).toContain('store.db');
      // The new file opens as any other.
      openAgentStore(file, now).close();
      expect(readdirSync(dir).sort()).toEqual(names.sort());
    });

    it('moves a database aside when its pages are damaged', () => {
      openAgentStore(file, now).close();
      const bytes = readFileSync(file);
      writeFileSync(file, bytes.fill(0xff, 100, 4096));

      openAgentStore(file, now).close();
      expect(readdirSync(dir)).toContainEqual(
        expect.stringMatching(/\.damaged-\d+$/)
      );
    });

    it('leaves a file that is only locked, or that it cannot open, in its place', () => {
      openAgentStore(file, now).close();
      const other = new DatabaseSync(file);
      other.exec('BEGIN EXCLUSIVE');
      try {
        expect(() => openAgentStore(file, now)).toThrow('locked');
      } finally {
        other.close();
      }
      mkdirSync(path.join(dir, 'folder.db'));
      expect(() => openAgentStore(path.join(dir, 'folder.db'), now)).toThrow(
        'unable to open'
      );
      expect(readdirSync(dir).join()).not.toContain('damaged');
    });
  });

  it('keeps conversations and their transcript after the store is reopened', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    // A folder that does not exist yet, as on the first run.
    const file = path.join(dir, 'agent', 'agent.db');
    try {
      const store = openAgentStore(file, now);
      const conversation = store.createConversation({
        workspaceUrl: 'https://chat.example.com/',
        title: 'Release thread',
        agent: 'claude',
      });
      store.setSessionId(conversation.id, 'acp-1');
      store.putEntry({
        conversationId: conversation.id,
        kind: 'user',
        text: 'Summarize this',
        data: { links: ['https://chat.example.com/channel/release'] },
      });
      store.setSetting('agent.config', { model: 'sonnet' });
      store.close();

      const reopened = openAgentStore(file, now);
      expect(reopened.getConversation(conversation.id)).toMatchObject({
        title: 'Release thread',
        acpSessionId: 'acp-1',
      });
      expect(reopened.listEntries(conversation.id)).toEqual([
        expect.objectContaining({
          kind: 'user',
          text: 'Summarize this',
          data: { links: ['https://chat.example.com/channel/release'] },
        }),
      ]);
      expect(reopened.getSetting('agent.config')).toEqual({ model: 'sonnet' });
      expect(reopened.getSetting('missing')).toBeNull();
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the task that started a conversation and gives each task its last run', () => {
    const store = openAgentStore(':memory:', now);
    const base = {
      workspaceUrl: 'https://chat.example.com/',
      title: 'x',
      agent: 'claude' as const,
    };
    const own = store.createConversation(base);
    const first = store.createConversation({ ...base, scheduledTaskId: 't1' });
    const last = store.createConversation({ ...base, scheduledTaskId: 't1' });
    const other = store.createConversation({ ...base, scheduledTaskId: 't2' });
    store.putEntry({
      conversationId: other.id,
      kind: 'error',
      text: 'The agent stopped.',
    });

    expect(store.getConversation(own.id)).not.toHaveProperty('scheduledTaskId');
    expect(store.getConversation(first.id)?.scheduledTaskId).toBe('t1');
    expect(store.lastScheduledRuns()).toEqual({
      t1: { conversationId: last.id, at: last.createdAt, failed: false },
      t2: { conversationId: other.id, at: other.createdAt, failed: true },
    });
  });

  it('streams agent text into one entry and updates a tool call in place', () => {
    const store = openAgentStore(':memory:', now);
    const { id } = store.createConversation({
      workspaceUrl: 'https://chat.example.com/',
      title: 'x',
      agent: 'claude',
    });

    store.putEntry({
      conversationId: id,
      kind: 'agent',
      ref: 'm1',
      text: 'Hel',
      mode: 'append',
    });
    store.putEntry({
      conversationId: id,
      kind: 'tool',
      ref: 't1',
      text: 'open_url',
      data: { status: 'pending' },
    });
    store.putEntry({
      conversationId: id,
      kind: 'agent',
      ref: 'm1',
      text: 'lo',
      mode: 'append',
    });
    store.putEntry({
      conversationId: id,
      kind: 'tool',
      ref: 't1',
      text: 'open_url',
      data: { status: 'completed' },
    });

    expect(
      store
        .listEntries(id)
        .map(({ kind, text, data }) => ({ kind, text, data }))
    ).toEqual([
      { kind: 'agent', text: 'Hello', data: null },
      { kind: 'tool', text: 'open_url', data: { status: 'completed' } },
    ]);
    store.close();
  });

  it('lists pinned conversations first, latest pin first, and keeps pins, titles and instructions after a reopen', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    const workspaceUrl = 'https://a.example.com/';
    try {
      const store = openAgentStore(file, now);
      const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((title) =>
        store.createConversation({
          workspaceUrl,
          userId: 'u1',
          title,
          agent: 'claude',
        })
      );
      store.setPinned(b.id, true);
      store.setPinned(c.id, true);
      store.setPinned(a.id, true);
      store.setPinned(a.id, false);
      store.renameConversation(d.id, 'Renamed');
      store.setInstructions(b.id, 'Answer in one word.');
      store.setInstructions(c.id, 'Removed later.');
      store.setInstructions(c.id, '');
      const inRoom = store.createConversation({
        workspaceUrl,
        userId: 'u2',
        title: 'In a room',
        agent: 'claude',
        roomInstructions: 'Be short.',
      });
      store.close();

      const reopened = openAgentStore(file, now);
      expect(
        reopened.listUserConversations(workspaceUrl, 'u1').map((x) => x.title)
      ).toEqual(['c', 'b', 'Renamed', 'a']);
      expect(reopened.getConversation(a.id)?.pinnedAt).toBeNull();
      expect(reopened.getConversation(b.id)?.instructions).toBe(
        'Answer in one word.'
      );
      expect(reopened.getConversation(c.id)?.instructions).toBeNull();
      expect(reopened.getConversation(d.id)?.instructions).toBeNull();
      expect(reopened.getConversation(inRoom.id)).toEqual(inRoom);
      expect(inRoom).toMatchObject({
        instructions: 'Be short.',
        instructionsFromRoom: true,
      });
      expect(reopened.getConversation(c.id)?.pinnedAt).toEqual(
        expect.any(Number)
      );
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('previews the last answer of a conversation, not its steps', () => {
    const store = openAgentStore(':memory:', now);
    const { id } = store.createConversation({
      workspaceUrl: 'https://a.example.com/',
      userId: 'u1',
      title: 'a',
      agent: 'claude',
    });
    expect(store.getConversation(id)?.preview).toBeNull();
    for (const [kind, text] of [
      ['user', 'What is open?'],
      ['agent', 'Let me look.'],
      ['agent', '**Two** items are open.'],
      ['agent', ' '],
      ['tool', 'Read a room'],
    ] as const)
      store.putEntry({ conversationId: id, kind, text });
    expect(store.getConversation(id)?.preview).toBe('Two items are open.');
    store.close();
  });

  it('names each conversation after the room open at its first prompt', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const workspaceUrl = 'https://a.example.com/';
    try {
      const store = openAgentStore(path.join(dir, 'agent.db'), now);
      const [inRoom, noRoom] = ['in room', 'no room'].map((title) =>
        store.createConversation({
          workspaceUrl,
          userId: 'u1',
          title,
          agent: 'claude',
        })
      );
      const view = (label: string) => ({
        view: { link: `${workspaceUrl}channel/${label.slice(1)}`, label },
      });
      store.putEntry({
        conversationId: inRoom.id,
        kind: 'user',
        text: 'first',
        data: view('#general'),
      });
      // A later prompt in another room does not rename the place.
      store.putEntry({
        conversationId: inRoom.id,
        kind: 'user',
        text: 'second',
        data: view('#random'),
      });
      store.putEntry({ conversationId: noRoom.id, kind: 'user', text: 'hi' });

      expect(store.getConversation(inRoom.id)?.place).toEqual({
        link: `${workspaceUrl}channel/general`,
        label: '#general',
      });
      expect(
        store
          .listUserConversations(workspaceUrl, 'u1')
          .map(({ title, place }) => [title, place?.label ?? null])
      ).toEqual(
        expect.arrayContaining([
          ['in room', '#general'],
          ['no room', null],
        ])
      );
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('finds the conversations of one user whose prompts or answers contain a term', () => {
    const store = openAgentStore(':memory:', now);
    const workspaceUrl = 'https://a.example.com/';
    const create = (userId: string, title: string) =>
      store.createConversation({ workspaceUrl, userId, title, agent: 'claude' })
        .id;
    const release = create('u1', 'Release');
    const percent = create('u1', 'Percent');
    const other = create('u2', 'Other user');
    store.putEntry({
      conversationId: release,
      kind: 'agent',
      text: `${'Lorem ipsum dolor sit amet. '.repeat(4)}The DEPLOY\nfailed on Friday, ${'and more text after it. '.repeat(4)}`,
    });
    store.putEntry({ conversationId: release, kind: 'user', text: 'deploy' });
    store.putEntry({
      conversationId: percent,
      kind: 'agent',
      text: 'Coverage went to 100% today',
    });
    store.putEntry({ conversationId: other, kind: 'agent', text: 'deploy' });

    const [match, ...rest] = store.searchUserConversations(
      workspaceUrl,
      'u1',
      'deploy'
    );
    expect(rest).toEqual([]);
    expect(match.conversationId).toBe(release);
    expect(match.snippet).toMatch(/^….*The DEPLOY failed on Friday.*…$/);
    expect(match.snippet.length).toBeLessThanOrEqual(62);
    // LIKE wildcards in the term match only themselves.
    expect(
      store
        .searchUserConversations(workspaceUrl, 'u1', '%')
        .map(({ conversationId }) => conversationId)
    ).toEqual([percent]);
    expect(store.searchUserConversations(workspaceUrl, 'u1', '_')).toEqual([]);
    store.close();
  });

  it('ignores the case of letters in any script', () => {
    const store = openAgentStore(':memory:', now);
    const workspaceUrl = 'https://a.example.com/';
    const { id } = store.createConversation({
      workspaceUrl,
      userId: 'u1',
      title: 'Notes',
      agent: 'claude',
    });
    store.putEntry({
      conversationId: id,
      kind: 'agent',
      text: 'A REUNIÃO com ÉLODIE e ΣΩΚΡΆΤΗΣ',
    });
    for (const term of ['reunião', 'élodie', 'σωκράτης']) {
      expect(
        store
          .searchUserConversations(workspaceUrl, 'u1', term)
          .map(({ conversationId }) => conversationId)
      ).toEqual([id]);
    }
    store.close();
  });

  it('keeps an archived conversation, its place, its search and its scheduled message after a reopen', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    const workspaceUrl = 'https://chat.example.com/';
    try {
      let at = 1000;
      const clock = () => {
        at += 1000;
        return at;
      };
      const store = openAgentStore(file, clock);
      const [older, newer] = ['Older', 'Newer'].map(
        (title) =>
          store.createConversation({
            workspaceUrl,
            userId: 'u1',
            title,
            agent: 'claude',
          }).id
      );
      store.putEntry({
        conversationId: older,
        kind: 'proposal',
        ref: 'proposal:P1',
        text: 'budget',
        data: { status: 'scheduled', sendAt: 5_000_000 },
      });
      store.putEntry({
        conversationId: older,
        kind: 'agent',
        text: 'The budget is ready.',
      });
      const order = (from: typeof store) =>
        from.listUserConversations(workspaceUrl, 'u1').map(({ id }) => id);
      const before = order(store);
      store.setArchived(older, true);
      store.close();

      const reopened = openAgentStore(file, clock);
      expect(reopened.getConversation(older)?.archivedAt).toEqual(
        expect.any(Number)
      );
      expect(reopened.getConversation(newer)?.archivedAt).toBeNull();
      expect(
        reopened
          .searchUserConversations(workspaceUrl, 'u1', 'budget')
          .map(({ conversationId }) => conversationId)
      ).toEqual([older]);
      expect(
        reopened
          .listTimedProposals()
          .map(({ conversationId }) => conversationId)
      ).toEqual([older]);

      reopened.setArchived(older, false);
      expect(reopened.getConversation(older)?.archivedAt).toBeNull();
      expect(reopened.listEntries(older)).toHaveLength(2);
      expect(order(reopened)).toEqual(before);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds the model column to a database from an earlier build', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    try {
      const old = new DatabaseSync(file);
      old.exec(
        'CREATE TABLE conversations (id TEXT PRIMARY KEY, workspace_url TEXT NOT NULL, title TEXT NOT NULL, agent TEXT NOT NULL, acp_session_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)'
      );
      old.exec(
        "INSERT INTO conversations VALUES ('old', 'https://chat.example.com/', 'Old', 'claude', NULL, 1, 1)"
      );
      old.close();

      const store = openAgentStore(file, now);
      expect(store.getConversation('old')?.model).toBeNull();
      store.setModel('old', 'Opus 5.5');
      expect(store.getConversation('old')?.model).toBe('Opus 5.5');
      // A conversation from before the archive stays in the list.
      expect(store.getConversation('old')?.archivedAt).toBeNull();
      // A conversation from before the message tools gets none.
      expect(store.getConversation('old')?.messageTools).toEqual({
        draft: false,
        send: false,
        actions: [],
      });
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('opens a database from before the kept-out mark, and keeps the mark after a reopen', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    const workspaceUrl = 'https://chat.example.com/';
    try {
      const before = openAgentStore(file, now);
      const [marked, other] = ['Marked', 'Other'].map((title) => {
        const { id } = before.createConversation({
          workspaceUrl,
          userId: 'u1',
          title,
          agent: 'claude',
        });
        before.putEntry({ conversationId: id, kind: 'user', text: 'budget' });
        return id;
      });
      before.close();
      const old = new DatabaseSync(file);
      old.exec('ALTER TABLE conversations DROP COLUMN kept_out');
      old.close();

      const store = openAgentStore(file, now);
      expect(store.hasKeptOut()).toBe(false);
      expect(store.getConversation(marked)?.title).toBe('Marked');
      expect(store.getConversation(marked)).not.toHaveProperty('keptOut');
      const { updatedAt } = store.getConversation(marked) ?? {};
      store.setKeptOut(marked, true);
      store.close();

      const reopened = openAgentStore(file, now);
      expect(reopened.hasKeptOut()).toBe(true);
      expect(reopened.getConversation(marked)).toMatchObject({
        keptOut: true,
        updatedAt,
      });
      expect(reopened.getConversation(other)).not.toHaveProperty('keptOut');
      // The user's own search still finds it.
      expect(
        reopened
          .searchUserConversations(workspaceUrl, 'u1', 'budget')
          .map(({ conversationId }) => conversationId)
          .sort()
      ).toEqual([marked, other].sort());

      reopened.setKeptOut(marked, false);
      expect(reopened.getConversation(marked)).not.toHaveProperty('keptOut');
      expect(reopened.hasKeptOut()).toBe(false);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the message tools of each conversation after the store is reopened', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    try {
      const store = openAgentStore(file, now);
      const plain = store.createConversation({
        workspaceUrl: 'https://chat.example.com/',
        title: 'Plain',
        agent: 'claude',
      });
      const sends = store.createConversation({
        workspaceUrl: 'https://chat.example.com/',
        title: 'Sends',
        agent: 'claude',
        messageTools: { draft: false, send: true, actions: [] },
      });
      store.setMessageTools(plain.id, {
        draft: true,
        send: false,
        actions: [],
      });
      store.close();

      const reopened = openAgentStore(file, now);
      expect(reopened.getConversation(plain.id)?.messageTools).toEqual({
        draft: true,
        send: false,
        actions: [],
      });
      expect(reopened.getConversation(sends.id)?.messageTools).toEqual({
        draft: false,
        send: true,
        actions: [],
      });
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails the sends and saves that ran when the app stopped, so they can run again', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    try {
      const store = openAgentStore(file, now);
      const conversation = store.createConversation({
        workspaceUrl: 'https://chat.example.com/',
        title: 'Quit while sending',
        agent: 'claude',
      });
      for (const status of ['sending', 'saving', 'sent']) {
        store.putEntry({
          conversationId: conversation.id,
          kind: 'proposal',
          ref: `proposal:${status}`,
          text: 'Hello',
          data: { status, text: 'Hello' },
        });
      }
      store.close();

      const reopened = openAgentStore(file, now);
      expect(
        reopened
          .listEntries(conversation.id)
          .map(({ data }) => (data as { status: string }).status)
      ).toEqual(['failed', 'failed', 'sent']);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('ends what still waited when the app stopped', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'agent-store-'));
    const file = path.join(dir, 'agent.db');
    try {
      const store = openAgentStore(file, now);
      const conversation = store.createConversation({
        workspaceUrl: 'https://chat.example.com/',
        title: 'Quit while asking',
        agent: 'claude',
      });
      for (const [ref, status, kind] of [
        ['permission:waiting', 'waiting', 'permission'],
        ['permission:answered', 'allow_once', 'permission'],
        ['about-user-rooms', 'reading', 'aboutUserRooms'],
      ] as const) {
        store.putEntry({
          conversationId: conversation.id,
          kind,
          ref,
          text: 'Run ls',
          data: { status, options: [] },
          mode: 'replace',
        });
      }
      store.close();

      const reopened = openAgentStore(file, now);
      expect(
        reopened
          .listEntries(conversation.id)
          .map(({ ref, data }) => [ref, (data as { status: string }).status])
      ).toEqual([
        ['permission:waiting', 'cancelled'],
        ['permission:answered', 'allow_once'],
        ['about-user-rooms', 'choosing'],
      ]);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the queued prompts of a conversation in a new start, until it is deleted', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'queued-prompts-'));
    const file = path.join(dir, 'store.db');
    const queued = (id: string) => ({
      id,
      input: { text: id, links: [], images: [], mentions: [] },
    });
    try {
      const store = openAgentStore(file, now);
      const { id } = store.createConversation({
        workspaceUrl: 'https://a.example.com/',
        title: 'Hi',
        agent: 'claude',
      });
      expect(store.getQueuedPrompts(id)).toEqual([]);
      store.setQueuedPrompts(id, [queued('b'), queued('a')]);
      store.close();

      const next = openAgentStore(file, now);
      expect(next.getQueuedPrompts(id)).toEqual([queued('b'), queued('a')]);
      next.deleteConversation(id);
      expect(next.getQueuedPrompts(id)).toEqual([]);
      next.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps drafts in a new start, and deletes the one of a deleted conversation', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'drafts-'));
    const file = path.join(dir, 'store.db');
    const draft = (text: string) => ({
      text,
      links: [],
      quote: 'a line',
      mentions: [],
    });
    const newKey = 'new:https://a.example.com/:u1';
    try {
      const store = openAgentStore(file, now);
      const { id } = store.createConversation({
        workspaceUrl: 'https://a.example.com/',
        title: 'Hi',
        agent: 'claude',
      });
      store.close();
      // A database from before the drafts has no table for them.
      const old = new DatabaseSync(file);
      old.exec('DROP TABLE drafts');
      old.close();

      const updated = openAgentStore(file, now);
      expect(updated.getDraft(id)).toBeNull();
      updated.setDraft(id, draft('in it'));
      updated.setDraft(id, draft('in it, changed'));
      updated.setDraft(newKey, draft('not started'));
      updated.close();

      const next = openAgentStore(file, now);
      expect(next.getDraft(id)).toEqual(draft('in it, changed'));
      expect(next.getDraft(newKey)).toEqual(draft('not started'));
      next.deleteConversation(id);
      expect(next.getDraft(id)).toBeNull();
      // A save that waited for the pause in the typing comes after the delete.
      next.setDraft(id, draft('late'));
      expect(next.getDraft(id)).toBeNull();
      next.setDraft(newKey, null);
      expect(next.getDraft(newKey)).toBeNull();
      next.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deletes a conversation together with its transcript', () => {
    const store = openAgentStore(':memory:', now);
    const { id } = store.createConversation({
      workspaceUrl: 'https://a.example.com/',
      title: 'a',
      agent: 'claude',
    });
    store.putEntry({ conversationId: id, kind: 'user', text: 'hi' });

    store.deleteConversation(id);

    expect(store.getConversation(id)).toBeNull();
    expect(store.listEntries(id)).toEqual([]);
    store.close();
  });

  it('remembers the URLs seen in workspace data for each conversation', () => {
    const store = openAgentStore(':memory:', now);
    const a = store.createConversation({
      workspaceUrl: 'https://chat.example.com/',
      title: 'A',
      agent: 'claude',
    });
    const b = store.createConversation({
      workspaceUrl: 'https://chat.example.com/',
      title: 'B',
      agent: 'claude',
    });

    store.addSeenUrls(a.id, ['https://example.org/x.png']);
    store.addSeenUrls(a.id, ['https://example.org/x.png']);

    expect(store.hasSeenUrl(a.id, 'https://example.org/x.png')).toBe(true);
    expect(store.hasSeenUrl(b.id, 'https://example.org/x.png')).toBe(false);
    store.close();
  });

  it('remembers the people seen in workspace data, keeping a name once known', () => {
    const store = openAgentStore(':memory:', now);
    const a = store.createConversation({
      workspaceUrl: 'https://chat.example.com/',
      title: 'A',
      agent: 'claude',
    });
    store.addSeenPeople(a.id, [{ username: 'bob.b', name: 'Bob Brown' }]);
    store.addSeenPeople(a.id, [{ username: 'bob.b' }, { username: 'ann' }]);
    expect(store.listSeenPeople(a.id)).toEqual([
      { username: 'ann' },
      { username: 'bob.b', name: 'Bob Brown' },
    ]);
    store.deleteConversation(a.id);
    expect(store.listSeenPeople(a.id)).toEqual([]);
    store.close();
  });
});

describe('conversations per user', () => {
  it('lists only the conversations of one user, after the first user claims the old ones', () => {
    const store = openAgentStore(':memory:');
    const workspaceUrl = 'https://chat.example.com/';
    const old = store.createConversation({
      workspaceUrl,
      title: 'Old',
      agent: 'claude',
    });
    store.createConversation({
      workspaceUrl,
      userId: 'A',
      title: 'Of A',
      agent: 'claude',
    });
    store.createConversation({
      workspaceUrl,
      userId: 'B',
      title: 'Of B',
      agent: 'claude',
    });
    const titles = (userId: string) =>
      store
        .listUserConversations(workspaceUrl, userId)
        .map(({ title }) => title)
        .sort();

    expect(titles('A')).toEqual(['Of A']);
    store.claimConversations(workspaceUrl, 'A');
    store.claimConversations(workspaceUrl, 'B');
    expect(titles('A')).toEqual(['Of A', 'Old']);
    expect(titles('B')).toEqual(['Of B']);
    expect(store.getConversation(old.id)?.userId).toBe('A');
    store.close();
  });
});

describe('user cards', () => {
  it('keeps the last card of each person per workspace, until it is deleted', () => {
    const store = openAgentStore(':memory:');
    const card = { username: 'bob', name: 'Bob', avatar: null };
    store.putUserCard('https://a.example.com/', 'bob', card);
    store.putUserCard('https://a.example.com/', 'bob', {
      ...card,
      name: 'Bob B',
    });
    expect(store.getUserCard('https://a.example.com/', 'bob')).toEqual({
      ...card,
      name: 'Bob B',
    });
    expect(store.getUserCard('https://b.example.com/', 'bob')).toBeNull();
    store.deleteUserCard('https://a.example.com/', 'bob');
    expect(store.getUserCard('https://a.example.com/', 'bob')).toBeNull();
    store.close();
  });
});

describe('previewOf', () => {
  it('shows an answer as plain text on one line', () => {
    expect(
      previewOf(
        '## Due\n\n- **Ana** [asked](https://a.example.com/channel/x?msg=1) in `rc_releases`\n1. _Soon_\n```js\nrun()\n```'
      )
    ).toBe('Due Ana asked in rc_releases Soon run()');
  });
});
