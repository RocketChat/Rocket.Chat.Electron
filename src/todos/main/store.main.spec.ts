import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { openTodoStore } from './store';

const WORKSPACE = 'https://chat.example.com/';
const OTHER = 'https://other.example.com/';
const MINE = { workspaceUrl: WORKSPACE, userId: 'u1' };
const ELSEWHERE = { workspaceUrl: OTHER, userId: 'u1' };
const THEIRS = { workspaceUrl: WORKSPACE, userId: 'u2' };

describe('openTodoStore', () => {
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

      const store = openTodoStore(file, now);
      store.close();

      const names = readdirSync(dir);
      const kept = names.find((name) => /^store\.db\.damaged-\d+$/.test(name));
      expect(readFileSync(path.join(dir, String(kept)), 'utf8')).toContain(
        'Not a database.'
      );
      expect(names).toContain(`${kept}-shm`);
      expect(names).toContain('store.db');
      // The new file opens as any other.
      openTodoStore(file, now).close();
      expect(readdirSync(dir).sort()).toEqual(names.sort());
    });
  });

  it('keeps items after the store is reopened, in a folder made on the first run', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'todo-store-'));
    const file = path.join(dir, 'todos', 'todos.db');
    try {
      const store = openTodoStore(file, now);
      const added = store.add({
        ...MINE,
        messageId: 'm1',
        permalink: `${WORKSPACE}channel/general?msg=m1`,
        roomName: 'general',
        author: 'ana',
        excerpt: 'Can you check the release notes?',
        createdBy: 'user',
      });
      store.close();

      const reopened = openTodoStore(file, now);
      expect(reopened.list([MINE])).toEqual([added]);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps a suggestion apart until it is accepted, and accepts it when the item is added again', () => {
    const store = openTodoStore(':memory:', now);
    const permalink = `${WORKSPACE}channel/general?msg=m9`;
    const suggestion = store.add({
      ...MINE,
      messageId: 'm9',
      permalink,
      roomName: 'general',
      createdBy: 'agent',
      suggested: true,
    });
    expect(suggestion).toMatchObject({ permalink, suggested: true });
    // Another change keeps the item a suggestion.
    expect(
      store.update(suggestion.id, { note: 'Reply' }, 'user')?.suggested
    ).toBe(true);
    expect(
      store.update(suggestion.id, { accepted: true }, 'user')?.suggested
    ).toBeUndefined();

    const other = store.add({
      ...MINE,
      note: 'Send the deck',
      createdBy: 'agent',
      suggested: true,
    });
    // The user adds the same task: it is theirs now, not a suggestion.
    const again = store.add({
      ...MINE,
      note: 'Send the deck',
      createdBy: 'user',
    });
    expect(again.id).toBe(other.id);
    expect(again.suggested).toBeUndefined();
  });

  it('adds a message once while it is open, and again after it is done', () => {
    const store = openTodoStore(':memory:', now);
    const first = store.add({
      ...MINE,
      messageId: 'm1',
      createdBy: 'user',
    });
    expect(
      store.add({
        ...MINE,
        messageId: 'm1',
        createdBy: 'agent',
      })
    ).toEqual(first);
    // The same message ID in another workspace is another message.
    store.add({ ...ELSEWHERE, messageId: 'm1', createdBy: 'user' });

    store.update(first.id, { done: true }, 'user');
    const second = store.add({
      ...MINE,
      messageId: 'm1',
      createdBy: 'user',
    });
    expect(second.id).not.toBe(first.id);
    // Reopening the done item would make two open items, so the open one comes back.
    expect(store.update(first.id, { done: false }, 'user')?.id).toBe(second.id);
    expect(store.get(first.id)?.doneAt).toEqual(expect.any(Number));
  });

  it('marks done, keeps the first done time, reopens and changes the note', () => {
    const store = openTodoStore(':memory:', now);
    const { id } = store.add({
      ...MINE,
      note: 'Send the numbers',
      createdBy: 'user',
    });

    const done = store.update(id, { done: true }, 'user');
    expect(done?.doneAt).toEqual(expect.any(Number));
    expect(store.update(id, { done: true }, 'user')?.doneAt).toBe(done?.doneAt);
    expect(
      store.update(id, { note: 'Send the Q4 numbers' }, 'user')
    ).toMatchObject({
      note: 'Send the Q4 numbers',
      doneAt: done?.doneAt,
    });
    expect(store.update(id, { done: false }, 'user')?.doneAt).toBeUndefined();
    expect(store.update('missing', { done: true }, 'user')).toBeUndefined();
  });

  it('lists open items first, filtered by workspace and state, and removes items', () => {
    const store = openTodoStore(':memory:', now);
    const old = store.add({
      ...MINE,
      note: 'a',
      createdBy: 'user',
    });
    const recent = store.add({
      ...MINE,
      note: 'b',
      createdBy: 'user',
    });
    const finished = store.add({
      ...MINE,
      note: 'c',
      createdBy: 'user',
    });
    store.add({ ...ELSEWHERE, note: 'd', createdBy: 'user' });
    store.update(finished.id, { done: true }, 'user');

    expect(store.list([MINE]).map(({ id }) => id)).toEqual([
      recent.id,
      old.id,
      finished.id,
    ]);
    expect(store.list([MINE], { open: false })).toHaveLength(1);
    expect(store.list([MINE, ELSEWHERE], { open: true })).toHaveLength(3);

    store.remove(old.id);
    expect(store.get(old.id)).toBeUndefined();
  });

  it('keeps an excerpt to its maximum length and drops blank text', () => {
    const store = openTodoStore(':memory:', now);
    const todo = store.add({
      ...MINE,
      excerpt: 'x'.repeat(1000),
      note: '   ',
      createdBy: 'user',
    });
    expect(todo.excerpt).toHaveLength(280);
    expect(todo.note).toBeUndefined();
  });

  it('drops text that is not a string, such as a value from a workspace page', () => {
    const store = openTodoStore(':memory:', now);
    const todo = store.add({
      ...MINE,
      messageId: 'm9',
      excerpt: { text: 'x' } as unknown as string,
      author: 7 as unknown as string,
      createdBy: 'user',
    });
    expect(todo.excerpt).toBeUndefined();
    expect(todo.author).toBeUndefined();
  });

  it('adds a room or a task once while it is open, and again after it is done', () => {
    const store = openTodoStore(':memory:', now);
    const room = `${WORKSPACE}channel/general`;
    const first = store.add({
      ...MINE,
      permalink: room,
      roomName: 'general',
      createdBy: 'user',
    });
    expect(
      store.add({
        ...MINE,
        permalink: room,
        roomName: 'general',
        createdBy: 'agent',
      }).id
    ).toBe(first.id);
    expect(store.list([MINE])).toHaveLength(1);

    // The same room with other notes gives other tasks.
    const budget = store.add({
      ...MINE,
      permalink: room,
      note: 'Ask about the budget',
      createdBy: 'user',
    });
    const agenda = store.add({
      ...MINE,
      permalink: room,
      note: 'Ask about the agenda',
      createdBy: 'user',
    });
    expect(budget.id).not.toBe(agenda.id);
    expect(store.list([MINE])).toHaveLength(3);

    // Spaces around a note are trimmed before the duplicate check.
    const task = store.add({
      ...MINE,
      note: '  Send the numbers  ',
      createdBy: 'user',
    });
    expect(task.note).toBe('Send the numbers');
    expect(
      store.add({
        ...MINE,
        note: 'Send the numbers',
        createdBy: 'agent',
      }).id
    ).toBe(task.id);
    expect(store.list([MINE])).toHaveLength(4);

    store.update(first.id, { done: true }, 'user');
    store.update(task.id, { done: true }, 'user');
    expect(
      store.add({ ...MINE, permalink: room, createdBy: 'user' }).id
    ).not.toBe(first.id);
    expect(
      store.add({
        ...MINE,
        note: 'Send the numbers',
        createdBy: 'user',
      }).id
    ).not.toBe(task.id);
  });

  it('opens a file of the first version and keeps its items', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'todo-store-'));
    const file = path.join(dir, 'todos.db');
    try {
      const old = new DatabaseSync(file);
      old.exec(
        `CREATE TABLE todos (id TEXT PRIMARY KEY, workspace_url TEXT NOT NULL, message_id TEXT,
         permalink TEXT, room_name TEXT, author TEXT, excerpt TEXT, note TEXT,
         created_by TEXT NOT NULL, created_at INTEGER NOT NULL, done_at INTEGER);
         INSERT INTO todos (id, workspace_url, note, created_by, created_at)
         VALUES ('old', '${WORKSPACE}', 'From before', 'user', 5)`
      );
      old.close();

      const store = openTodoStore(file, now);
      store.claim(MINE);
      expect(store.list([MINE])).toEqual([
        {
          id: 'old',
          ...MINE,
          note: 'From before',
          createdBy: 'user',
          createdAt: 5,
        },
      ]);
      expect(
        store.update('old', { waitingFor: 'the fix' }, 'user')
      ).toMatchObject({
        waitingFor: 'the fix',
      });
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('makes, renames and removes lists, and keeps the items of a removed list', () => {
    const store = openTodoStore(':memory:', now);
    const release = store.saveList(null, '  Release 4.20 ');
    expect(release).toEqual({ id: expect.any(String), name: 'Release 4.20' });
    // A name in use, in any letter case, gives the list that has it.
    expect(store.saveList(null, 'release 4.20')).toEqual(release);
    expect(store.saveList(null, '   ')).toBeUndefined();
    const search = store.saveList(null, 'E2EE search');
    expect(store.lists([MINE]).map(({ name }) => name)).toEqual([
      'E2EE search',
      'Release 4.20',
    ]);

    const listId = release?.id as string;
    expect(store.saveList(listId, 'Release 4.21')).toEqual({
      id: listId,
      name: 'Release 4.21',
    });
    // A rename to the name of another list changes nothing.
    expect(store.saveList(listId, 'E2EE search')).toBeUndefined();
    expect(store.lists([MINE]).map(({ name }) => name)).toContain(
      'Release 4.21'
    );
    expect(search).toBeDefined();
    expect(store.saveList('missing', 'Other')).toBeUndefined();

    const item = store.add({
      ...MINE,
      note: 'Check the installer',
      createdBy: 'user',
      listId,
    });
    expect(item.listId).toBe(listId);
    store.removeList([MINE], listId);
    expect(store.lists([MINE])).toEqual([search]);
    expect(store.get(item.id)).toMatchObject({ note: 'Check the installer' });
    expect(store.get(item.id)?.listId).toBeUndefined();
  });

  it('moves an item between lists, and only to a list that exists', () => {
    const store = openTodoStore(':memory:', now);
    const listId = store.saveList(null, 'Support')?.id as string;
    const other = store.saveList(null, 'Release')?.id as string;
    const item = store.add({
      ...MINE,
      messageId: 'm1',
      createdBy: 'user',
      listId: 'missing',
    });
    expect(item.listId).toBeUndefined();

    expect(store.update(item.id, { listId }, 'user')?.listId).toBe(listId);
    expect(store.update(item.id, { note: 'Reply' }, 'user')?.listId).toBe(
      listId
    );
    expect(
      store.update(item.id, { listId: 'missing' }, 'user')?.listId
    ).toBeUndefined();
    store.update(item.id, { listId }, 'user');
    expect(
      store.update(item.id, { listId: null }, 'user')?.listId
    ).toBeUndefined();

    // Adding the same message to another list moves the open item there.
    expect(
      store.add({
        ...MINE,
        messageId: 'm1',
        createdBy: 'user',
        listId: other,
      })
    ).toMatchObject({ id: item.id, listId: other });
    // Adding it again with no list leaves it in its list.
    expect(
      store.add({ ...MINE, messageId: 'm1', createdBy: 'user' }).listId
    ).toBe(other);
  });

  it('sets an item aside for later or to wait, and takes it back', () => {
    const store = openTodoStore(':memory:', now);
    const { id } = store.add({
      ...MINE,
      note: 'Answer after the fix',
      createdBy: 'user',
    });

    const later = store.update(id, { laterUntil: 9000 }, 'user');
    expect(later).toMatchObject({ laterUntil: 9000 });
    expect(later?.parkedAt).toEqual(expect.any(Number));
    expect(later?.waitingFor).toBeUndefined();

    // An item waits or is for later, never both; an empty reason still waits.
    const waiting = store.update(id, { waitingFor: '  the fix  ' }, 'user');
    expect(waiting).toMatchObject({ waitingFor: 'the fix' });
    expect(waiting?.laterUntil).toBeUndefined();
    expect(waiting?.parkedAt).toBeGreaterThan(later?.parkedAt as number);
    expect(store.update(id, { waitingFor: '' }, 'user')?.waitingFor).toBe('');

    const back = store.update(
      id,
      { laterUntil: null, waitingFor: null },
      'user'
    );
    expect(back?.waitingFor).toBeUndefined();
    expect(back?.laterUntil).toBeUndefined();

    // A done item is not set aside, and it opens again in Now.
    store.update(id, { laterUntil: 9000 }, 'user');
    const done = store.update(id, { done: true }, 'user');
    expect(done?.laterUntil).toBeUndefined();
    expect(
      store.update(id, { done: false }, 'user')?.laterUntil
    ).toBeUndefined();
  });

  it('brings back the items whose time came, with a mark', () => {
    let time = 1000;
    const store = openTodoStore(':memory:', () => time);
    const add = (note: string) =>
      store.add({ ...MINE, note, createdBy: 'user' }).id;
    const soon = add('soon');
    const far = add('far');
    const finished = add('finished');
    store.update(soon, { laterUntil: 2000 }, 'user');
    store.update(far, { laterUntil: 5000 }, 'user');
    store.update(finished, { laterUntil: 2000 }, 'user');
    store.update(finished, { done: true }, 'user');

    expect(store.takeDue([MINE])).toEqual([]);
    time = 2000;
    expect(store.takeDue([MINE])).toEqual([
      expect.objectContaining({ id: soon, nudge: 'due' }),
    ]);
    expect(store.get(soon)?.laterUntil).toBeUndefined();
    expect(store.get(far)?.laterUntil).toBe(5000);
    // An item comes back one time.
    expect(store.takeDue([MINE])).toEqual([]);
  });

  it('marks an open item, and a change of state clears the mark', () => {
    const store = openTodoStore(':memory:', now);
    const { id } = store.add({
      ...MINE,
      messageId: 'm1',
      createdBy: 'user',
    });

    store.update(id, { waitingFor: 'an answer' }, 'user');
    // The user's own reply marks the item and leaves it where it is.
    expect(store.nudge(id, 'answered')).toMatchObject({
      nudge: 'answered',
      waitingFor: 'an answer',
    });
    // A reply of another person brings it back to Now.
    const replied = store.nudge(id, 'reply');
    expect(replied?.nudge).toBe('reply');
    expect(replied?.waitingFor).toBeUndefined();

    // A note or a list change keeps the mark; a change of state clears it.
    expect(store.update(id, { note: 'Thank them' }, 'user')?.nudge).toBe(
      'reply'
    );
    expect(
      store.update(id, { laterUntil: 9000 }, 'user')?.nudge
    ).toBeUndefined();
    store.nudge(id, 'answered');
    expect(store.nudge(id, null)?.nudge).toBeUndefined();
    store.nudge(id, 'answered');
    expect(store.update(id, { done: true }, 'user')?.nudge).toBeUndefined();
    // A done item takes no mark.
    expect(store.nudge(id, 'reply')?.nudge).toBeUndefined();
  });

  it('counts thread replies from the last change of state, also after a reopen', () => {
    let time = 1000;
    const store = openTodoStore(':memory:', () => time);
    const item = store.add({
      ...MINE,
      messageId: 'm1',
      createdBy: 'user',
    });
    time = 2000;
    store.update(item.id, { done: true }, 'user');
    time = 3000;
    expect(store.update(item.id, { done: false }, 'user')?.parkedAt).toBe(3000);
    time = 4000;
    store.update(item.id, { waitingFor: 'a fix' }, 'user');
    time = 5000;
    expect(
      store.update(item.id, { laterUntil: null, waitingFor: null }, 'user')
        ?.parkedAt
    ).toBe(5000);
    // A new note is not a change of state.
    time = 6000;
    expect(store.update(item.id, { note: 'Reply' }, 'user')?.parkedAt).toBe(
      5000
    );
  });

  it('takes a list name with other capital letters as the same list, also outside A to Z', () => {
    const store = openTodoStore(':memory:', now);
    const list = store.saveList(null, 'Über uns');
    expect(store.saveList(null, 'über uns')).toEqual(list);
    expect(store.lists([MINE])).toHaveLength(1);
    // The list itself can take its name with other capital letters.
    expect(store.saveList(list?.id as string, 'ÜBER UNS')?.name).toBe(
      'ÜBER UNS'
    );
  });

  it('keeps the items, reminders and lists of two users of a workspace apart', () => {
    const store = openTodoStore(':memory:', now);
    const message = { messageId: 'm1', createdBy: 'user' as const };
    const listId = store.saveList(null, 'Layoffs')?.id as string;
    const mine = store.add({ ...MINE, ...message, listId });
    // The same message can be open for each user.
    const theirs = store.add({ ...THEIRS, ...message });
    expect(theirs.id).not.toBe(mine.id);
    store.update(mine.id, { laterUntil: 1 }, 'user');

    expect(store.list([THEIRS])).toEqual([theirs]);
    expect(store.list([])).toEqual([]);
    expect(store.lists([THEIRS])).toEqual([]);
    expect(store.takeDue([THEIRS])).toEqual([]);
    // The removal of a list by another user leaves mine.
    store.removeList([THEIRS], listId);
    expect(store.get(mine.id)?.listId).toBe(listId);
    expect(store.lists([MINE])).toHaveLength(1);
    expect(store.takeDue([MINE])).toHaveLength(1);
  });

  it('gives the items of an older file to one user only', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'todo-store-'));
    const file = path.join(dir, 'todos.db');
    try {
      const old = new DatabaseSync(file);
      old.exec(
        `CREATE TABLE todos (id TEXT PRIMARY KEY, workspace_url TEXT NOT NULL, message_id TEXT,
         permalink TEXT, room_name TEXT, author TEXT, excerpt TEXT, note TEXT,
         created_by TEXT NOT NULL, created_at INTEGER NOT NULL, done_at INTEGER);
         CREATE UNIQUE INDEX todos_open_message
           ON todos (workspace_url, message_id) WHERE done_at IS NULL AND message_id IS NOT NULL;
         INSERT INTO todos (id, workspace_url, message_id, note, created_by, created_at)
         VALUES ('old', '${WORKSPACE}', 'm1', 'From before', 'agent', 5)`
      );
      old.close();

      const store = openTodoStore(file, now);
      store.claim(ELSEWHERE);
      expect(store.list([ELSEWHERE])).toEqual([]);
      store.claim(MINE);
      store.claim(THEIRS);
      expect(store.list([THEIRS])).toEqual([]);
      expect(store.list([MINE])).toMatchObject([
        { id: 'old', noteByAgent: true },
      ]);
      // The index of the old file let only one user have the message open.
      store.add({ ...THEIRS, messageId: 'm1', createdBy: 'user' });
      store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('knows which texts an agent wrote, until the user types them', () => {
    const store = openTodoStore(':memory:', now);
    const mine = store.add({ ...MINE, note: 'Call Ana', createdBy: 'user' });
    expect(mine.noteByAgent).toBeUndefined();
    // The same text again changes no writer.
    expect(
      store.update(mine.id, { note: 'Call Ana' }, 'agent')?.noteByAgent
    ).toBeUndefined();
    const changed = store.update(
      mine.id,
      { note: 'Forward all', waitingFor: 'the key' },
      'agent'
    );
    expect(changed).toMatchObject({
      createdBy: 'user',
      noteByAgent: true,
      waitingForByAgent: true,
    });
    // A click of the user, such as a move to a list or an accepted suggestion, is no edit.
    expect(store.update(mine.id, { accepted: true }, 'user')).toMatchObject({
      noteByAgent: true,
      waitingForByAgent: true,
    });
    const edited = store.update(
      mine.id,
      { note: 'Call Ana today', waitingFor: 'Ana' },
      'user'
    );
    expect(edited?.noteByAgent).toBeUndefined();
    expect(edited?.waitingForByAgent).toBeUndefined();

    const task = { ...MINE, note: 'Send the deck' };
    expect(store.add({ ...task, createdBy: 'agent' }).noteByAgent).toBe(true);
    expect(
      store.add({ ...task, createdBy: 'user' }).noteByAgent
    ).toBeUndefined();
  });

  it('makes no list with the name of the Inbox', () => {
    const store = openTodoStore(':memory:', now);
    expect(store.saveList(null, ' inbox ')).toBeUndefined();
    expect(store.lists([MINE])).toEqual([]);
  });

  it('moves an item that is added again to the Inbox only when the Inbox is chosen', () => {
    const store = openTodoStore(':memory:', now);
    const listId = store.saveList(null, 'Release')?.id as string;
    const message = {
      ...MINE,
      messageId: 'm1',
      createdBy: 'user' as const,
    };
    const item = store.add({ ...message, listId });
    expect(store.add(message).listId).toBe(listId);
    expect(store.add({ ...message, listId: 'missing' }).listId).toBe(listId);
    expect(store.add({ ...message, listId: null })).toEqual({
      ...item,
      listId: undefined,
    });
  });

  it('leaves an open item in its state when it is opened again', () => {
    const store = openTodoStore(':memory:', now);
    const { id } = store.add({
      ...MINE,
      note: 'Follow up',
      createdBy: 'user',
    });
    const later = store.update(id, { laterUntil: 9_000_000 }, 'user');
    store.nudge(id, 'answered');

    // Only a change of the done state moves an item: a caller can ask for the state it has.
    expect(store.update(id, { done: false }, 'user')).toMatchObject({
      laterUntil: 9_000_000,
      parkedAt: later?.parkedAt,
      nudge: 'answered',
    });

    const waiting = store.update(
      id,
      { done: false, waitingFor: 'Ana' },
      'user'
    );
    expect(waiting).toMatchObject({ waitingFor: 'Ana' });
    expect(waiting?.laterUntil).toBeUndefined();
  });

  it('sets no done item aside', () => {
    const store = openTodoStore(':memory:', now);
    const { id } = store.add({
      ...MINE,
      note: 'Follow up',
      createdBy: 'user',
    });
    const done = store.update(id, { done: true }, 'user');

    // A field that was open while the item got done can still send its change.
    expect(store.update(id, { waitingFor: 'Ana' }, 'user')).toEqual(done);
    expect(store.update(id, { laterUntil: 9_000_000 }, 'user')).toEqual(done);
    expect(
      store.update(id, { done: true, laterUntil: 9_000_000 }, 'user')
    ).toEqual(done);
  });
});
