import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { openTodoStore } from './store';

const WORKSPACE = 'https://chat.example.com/';
const OTHER = 'https://other.example.com/';

describe('openTodoStore', () => {
  let clock = 1000;
  const now = () => ++clock;

  it('keeps items after the store is reopened, in a folder made on the first run', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'todo-store-'));
    const file = path.join(dir, 'todos', 'todos.db');
    try {
      const store = openTodoStore(file, now);
      const added = store.add({
        workspaceUrl: WORKSPACE,
        messageId: 'm1',
        permalink: `${WORKSPACE}channel/general?msg=m1`,
        roomName: 'general',
        author: 'ana',
        excerpt: 'Can you check the release notes?',
        createdBy: 'user',
      });
      store.close();

      const reopened = openTodoStore(file, now);
      expect(reopened.list()).toEqual([added]);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('adds a message once while it is open, and again after it is done', () => {
    const store = openTodoStore(':memory:', now);
    const first = store.add({
      workspaceUrl: WORKSPACE,
      messageId: 'm1',
      createdBy: 'user',
    });
    expect(
      store.add({
        workspaceUrl: WORKSPACE,
        messageId: 'm1',
        createdBy: 'agent',
      })
    ).toEqual(first);
    // The same message ID in another workspace is another message.
    store.add({ workspaceUrl: OTHER, messageId: 'm1', createdBy: 'user' });

    store.update(first.id, { done: true });
    const second = store.add({
      workspaceUrl: WORKSPACE,
      messageId: 'm1',
      createdBy: 'user',
    });
    expect(second.id).not.toBe(first.id);
    // Reopening the done item would make two open items, so the open one comes back.
    expect(store.update(first.id, { done: false })?.id).toBe(second.id);
    expect(store.get(first.id)?.doneAt).toEqual(expect.any(Number));
  });

  it('marks done, keeps the first done time, reopens and changes the note', () => {
    const store = openTodoStore(':memory:', now);
    const { id } = store.add({
      workspaceUrl: WORKSPACE,
      note: 'Send the numbers',
      createdBy: 'user',
    });

    const done = store.update(id, { done: true });
    expect(done?.doneAt).toEqual(expect.any(Number));
    expect(store.update(id, { done: true })?.doneAt).toBe(done?.doneAt);
    expect(store.update(id, { note: 'Send the Q4 numbers' })).toMatchObject({
      note: 'Send the Q4 numbers',
      doneAt: done?.doneAt,
    });
    expect(store.update(id, { done: false })?.doneAt).toBeUndefined();
    expect(store.update('missing', { done: true })).toBeUndefined();
  });

  it('lists open items first, filtered by workspace and state, and removes items', () => {
    const store = openTodoStore(':memory:', now);
    const old = store.add({
      workspaceUrl: WORKSPACE,
      note: 'a',
      createdBy: 'user',
    });
    const recent = store.add({
      workspaceUrl: WORKSPACE,
      note: 'b',
      createdBy: 'user',
    });
    const finished = store.add({
      workspaceUrl: WORKSPACE,
      note: 'c',
      createdBy: 'user',
    });
    store.add({ workspaceUrl: OTHER, note: 'd', createdBy: 'user' });
    store.update(finished.id, { done: true });

    expect(store.list({ workspaceUrl: WORKSPACE }).map(({ id }) => id)).toEqual(
      [recent.id, old.id, finished.id]
    );
    expect(store.list({ workspaceUrl: WORKSPACE, open: false })).toHaveLength(
      1
    );
    expect(store.list({ open: true })).toHaveLength(3);

    store.remove(old.id);
    expect(store.get(old.id)).toBeUndefined();
  });

  it('keeps an excerpt to its maximum length and drops blank text', () => {
    const store = openTodoStore(':memory:', now);
    const todo = store.add({
      workspaceUrl: WORKSPACE,
      excerpt: 'x'.repeat(1000),
      note: '   ',
      createdBy: 'user',
    });
    expect(todo.excerpt).toHaveLength(280);
    expect(todo.note).toBeUndefined();
  });
});
