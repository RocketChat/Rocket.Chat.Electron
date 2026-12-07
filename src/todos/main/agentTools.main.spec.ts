import { todoToolsFor } from './agentTools';
import { openTodoStore } from './store';
import type { TodoStore } from './store';

let mockStore: TodoStore;
jest.mock('./index', () => ({
  todoService: {
    list: (filter: never) => mockStore.list(filter),
    get: (id: string) => mockStore.get(id),
    add: (todo: never) => mockStore.add(todo),
    update: (id: string, changes: never) => mockStore.update(id, changes),
  },
}));

const WORKSPACE = 'https://chat.example.com/';

const payload = (result: { content: { text: string }[] }) =>
  JSON.parse(result.content[0].text);

describe('todoToolsFor', () => {
  beforeEach(() => {
    mockStore = openTodoStore(':memory:');
  });

  it('adds a message from its permalink, lists it and completes it', async () => {
    const { call } = todoToolsFor(WORKSPACE);
    const added = payload(
      (await call('add_todo', {
        permalink: `${WORKSPACE}channel/general?msg=m1`,
        note: 'Answer the SSO question',
      })) as never
    );
    expect(added).toMatchObject({
      permalink: `${WORKSPACE}channel/general?msg=m1`,
      note: 'Answer the SSO question',
      addedBy: 'agent',
    });
    expect(mockStore.get(added.id)?.messageId).toBe('m1');

    expect(payload((await call('list_todos', {})) as never).total).toBe(1);
    await call('complete_todo', { id: added.id });
    expect(payload((await call('list_todos', {})) as never)).toEqual({
      total: 0,
      items: [],
    });
    expect(
      payload((await call('list_todos', { status: 'done' })) as never).total
    ).toBe(1);
  });

  it('lists a short index by pages and search, and gives one item in full', async () => {
    const { call } = todoToolsFor(WORKSPACE);
    const long = 'x'.repeat(1000);
    for (let i = 0; i < 25; i++) {
      mockStore.add({
        workspaceUrl: WORKSPACE,
        roomName: i === 3 ? 'Équipe' : 'general',
        note: i === 0 ? long : `task ${i}`,
        createdBy: 'user',
      });
    }

    const first = payload((await call('list_todos', {})) as never);
    expect(first.total).toBe(25);
    expect(first.items).toHaveLength(20);
    expect(first.next).toContain('offset 20');
    const page = payload(
      (await call('list_todos', { offset: 20, limit: 100 })) as never
    );
    expect(page.items).toHaveLength(5);
    expect(page.next).toBeUndefined();

    // The index cuts a long note; get_todo gives the whole item.
    const longEntry = [...first.items, ...page.items].find(
      ({ note }: { note: string }) => note.startsWith('x')
    );
    expect(longEntry.note).toHaveLength(101);
    expect(
      payload((await call('get_todo', { id: longEntry.id })) as never).note
    ).toBe(long);

    // The index counts and searches every item, past the store's default page.
    for (let i = 0; i < 500; i++) {
      mockStore.add({
        workspaceUrl: WORKSPACE,
        note: `old ${i}`,
        createdBy: 'user',
      });
    }
    expect(payload((await call('list_todos', {})) as never).total).toBe(525);

    // Search ignores case, also of non-ASCII letters, and needs every word.
    expect(
      payload((await call('list_todos', { query: 'éQUIPE task' })) as never)
        .total
    ).toBe(1);
  });

  it('refuses links of another site, empty items and items of another workspace', async () => {
    const { call } = todoToolsFor(WORKSPACE);
    expect(
      await call('add_todo', { permalink: 'https://evil.example.org/x?msg=1' })
    ).toMatchObject({ isError: true });
    // The app opens only rooms, threads and messages, so another page would be a dead row.
    expect(
      await call('add_todo', { permalink: `${WORKSPACE}home` })
    ).toMatchObject({ isError: true });
    expect(await call('add_todo', {})).toMatchObject({ isError: true });

    const other = mockStore.add({
      workspaceUrl: 'https://other.example.com/',
      note: 'theirs',
      createdBy: 'user',
    });
    expect(await call('complete_todo', { id: other.id })).toMatchObject({
      isError: true,
    });
    expect(mockStore.get(other.id)?.doneAt).toBeUndefined();
    expect(
      await call('update_todo', { id: other.id, note: 'changed' })
    ).toMatchObject({ isError: true });
    expect(await call('get_todo', { id: other.id })).toMatchObject({
      isError: true,
    });
  });
});
