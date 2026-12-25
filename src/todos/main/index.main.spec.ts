import type { NewTodo, Todo } from '../common';

jest.mock('electron', () => {
  const Notification = jest.fn(function (
    this: Record<string, unknown>,
    options: unknown
  ) {
    this.options = options;
    this.on = jest.fn();
    this.show = jest.fn();
  });
  return {
    app: { getPath: () => '/user-data', once: jest.fn() },
    BrowserWindow: { fromWebContents: jest.fn() },
    dialog: { showMessageBox: jest.fn() },
    Notification: Object.assign(Notification, { isSupported: () => true }),
    powerMonitor: { getSystemIdleState: jest.fn(() => 'active') },
    webContents: { getAllWebContents: () => [] },
  };
});
jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../../ipc/main', () => ({ handle: jest.fn() }));
jest.mock('../../servers/main/openWorkspaceLink', () => ({
  openWorkspaceLink: jest.fn(async () => undefined),
}));
let mockTodosEnabled = true;
jest.mock('../../store', () => ({
  select: (selector: (state: unknown) => unknown) =>
    selector({
      isDeveloperModeEnabled: true,
      agentSettings: { todosEnabled: mockTodosEnabled },
      servers: [{ url: 'https://chat.example.com/' }],
    }),
}));
const mockShowWindow = jest.fn();
jest.mock('../../ui/main/rootWindow', () => ({
  getRootWindow: jest.fn(async () => ({ show: mockShowWindow })),
}));
jest.mock('../../ui/main/serverView', () => ({
  getWebContentsByServerUrl: () => ({ isDestroyed: () => false }),
}));
let mockStoreFails = false;
jest.mock('./store', () => ({
  openTodoStore: () => {
    if (mockStoreFails) throw new Error('database is locked');
    return jest.requireActual('./store').openTodoStore(':memory:');
  },
}));
let mockUsers: Record<string, string | undefined>;
jest.mock('./viewUsers', () => ({
  viewUserOf: (url: string) => mockUsers[url],
  watchViewUsers: jest.fn(),
}));
jest.mock('./view', () => ({ readInView: jest.fn(async () => null) }));

const WORKSPACE = 'https://chat.example.com/';

const message = (messageId: string): NewTodo => ({
  workspaceUrl: WORKSPACE,
  messageId,
  permalink: `${WORKSPACE}channel/general?msg=${messageId}`,
  createdBy: 'user',
});

type Handler = (event: unknown, ...args: unknown[]) => Promise<unknown>;

/** The module with a new list and new turns, as after a start of the app. */
const start = async () => {
  jest.resetModules();
  const { setupTodos, todoService } = await import('./index');
  const { handle } = await import('../../ipc/main');
  const { readInView } = await import('./view');
  const { BrowserWindow, dialog, Notification, powerMonitor } = await import(
    'electron'
  );
  const { openWorkspaceLink } = await import(
    '../../servers/main/openWorkspaceLink'
  );
  setupTodos();
  const handler = (channel: string) =>
    jest.mocked(handle).mock.calls.find(([name]) => name === channel)?.[1] as
      | Handler
      | undefined;
  /** Adds the messages one millisecond apart, so the list has a known order: the last one first. */
  const add = (...ids: string[]): Todo[] =>
    ids.map((id) => {
      jest.advanceTimersByTime(1);
      return todoService.add(message(id));
    });
  return {
    todoService,
    add,
    call: (channel: string, ...args: unknown[]) =>
      (handler(channel) as Handler)({}, ...args),
    callFrom: (sender: unknown, channel: string, ...args: unknown[]) =>
      (handler(channel) as Handler)(sender, ...args),
    fromWebContents: jest.mocked(BrowserWindow.fromWebContents),
    readInView: jest.mocked(readInView),
    readMessages: () =>
      jest
        .mocked(readInView)
        .mock.calls.map(([, , , [messageId]]) => messageId),
    showMessageBox: jest.mocked(dialog.showMessageBox),
    Notification: jest.mocked(Notification),
    idleState: jest.mocked(powerMonitor.getSystemIdleState),
    openWorkspaceLink: jest.mocked(openWorkspaceLink),
  };
};

const minute = () => jest.advanceTimersByTimeAsync(60_000);

beforeEach(() => {
  mockTodosEnabled = true;
  mockUsers = { [WORKSPACE]: 'u1' };
  mockShowWindow.mockClear();
  jest.useFakeTimers();
  jest.setSystemTime(new Date('2026-12-08T10:00:00Z'));
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('the check of each minute', () => {
  it('logs a failing check once, and does not throw into the timer', async () => {
    mockStoreFails = true;
    try {
      await start();
      const { loggers } = await import('../../logging/scopes');
      const warn = jest.spyOn(loggers.ui, 'warn').mockImplementation(() => {});
      await minute();
      await minute();
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    } finally {
      mockStoreFails = false;
    }
  });

  it('reads the threads of a few items in turn', async () => {
    const { add, readMessages } = await start();
    add('m1', 'm2', 'm3', 'm4');

    await minute();
    await minute();
    expect(readMessages()).toEqual(['m4', 'm3', 'm2', 'm1', 'm4', 'm3']);
  });

  it('reads the waiting items first, and keeps one place for the others', async () => {
    const { add, todoService, readMessages } = await start();
    const [m1, m2, m3] = add('m1', 'm2', 'm3', 'm4', 'm5');
    for (const { id } of [m1, m2, m3])
      todoService.update(id, { waitingFor: '' }, 'user');

    await minute();
    await minute();
    expect(readMessages()).toEqual(['m3', 'm2', 'm5', 'm1', 'm3', 'm4']);
  });

  it('brings a waiting item back after a reply of another person', async () => {
    const { add, todoService, readInView } = await start();
    const [item] = add('m1');
    const waiting = todoService.update(
      item.id,
      { waitingFor: 'a fix' },
      'user'
    );
    readInView.mockResolvedValue({ mine: false, at: 5 });

    await minute();
    expect(readInView).toHaveBeenCalledWith(
      expect.anything(),
      WORKSPACE,
      expect.any(String),
      ['m1', waiting?.parkedAt],
      // A slow workspace gets more time than a click in a menu does.
      20_000
    );
    expect(todoService.get(item.id)).toMatchObject({ nudge: 'reply' });
    expect(todoService.get(item.id)?.waitingFor).toBeUndefined();
  });

  it('leaves an item that changed while the workspace answered', async () => {
    const { add, todoService, readInView } = await start();
    const [item] = add('m1');
    todoService.update(item.id, { waitingFor: 'a fix' }, 'user');
    const later = Date.now() + 3_600_000;
    readInView.mockImplementation(async () => {
      todoService.update(item.id, { laterUntil: later }, 'user');
      return { mine: false, at: 5 };
    });

    await minute();
    expect(todoService.get(item.id)).toMatchObject({ laterUntil: later });
    expect(todoService.get(item.id)?.nudge).toBeUndefined();
  });

  it('brings back an item whose time came with one notification, also while the user is away', async () => {
    const { add, todoService, call, readInView, Notification, idleState } =
      await start();
    idleState.mockReturnValue('idle');
    const [item] = add('m1');
    todoService.update(item.id, { laterUntil: Date.now() + 30_000 }, 'user');

    await minute();
    expect(todoService.get(item.id)).toMatchObject({ nudge: 'due' });
    expect(todoService.get(item.id)?.laterUntil).toBeUndefined();
    expect(Notification).toHaveBeenCalledTimes(1);
    const [reminder] = Notification.mock.instances as unknown as {
      show: jest.Mock;
      on: jest.Mock;
    }[];
    expect(reminder.show).toHaveBeenCalledTimes(1);
    // Nobody waits for an answer while the user is away.
    expect(readInView).not.toHaveBeenCalled();

    // Opening the item shows that the user saw why it came back.
    await call('todos/open', item.id);
    expect(todoService.get(item.id)?.nudge).toBeUndefined();
  });

  it('opens the message of a reminder that is clicked after a newer one came', async () => {
    const { add, todoService, Notification, openWorkspaceLink } = await start();
    const [first, second] = add('m1', 'm2');
    todoService.update(first.id, { laterUntil: Date.now() + 30_000 }, 'user');
    todoService.update(second.id, { laterUntil: Date.now() + 90_000 }, 'user');

    await minute();
    await minute();
    const [reminder] = Notification.mock.instances as unknown as {
      on: jest.Mock;
    }[];
    const click = reminder.on.mock.calls.find(
      ([event]) => event === 'click'
    )?.[1] as () => void;
    click();
    expect(openWorkspaceLink).toHaveBeenCalledWith(first.permalink);
    // The user saw why the item came back.
    expect(todoService.get(first.id)?.nudge).toBeUndefined();
  });

  it('shows the app on a reminder click, also for a task and for an item that is gone', async () => {
    const { add, todoService, Notification, openWorkspaceLink } = await start();
    const task = todoService.add({
      workspaceUrl: WORKSPACE,
      note: 'Call the vendor',
      createdBy: 'user',
    });
    const [gone] = add('m1');
    todoService.update(task.id, { laterUntil: Date.now() + 30_000 }, 'user');
    todoService.update(gone.id, { laterUntil: Date.now() + 90_000 }, 'user');

    await minute();
    await minute();
    const clicks = (
      Notification.mock.instances as unknown as { on: jest.Mock }[]
    ).map(
      ({ on }) =>
        on.mock.calls.find(([event]) => event === 'click')?.[1] as () => void
    );

    // The reminder showed the whole task, so the user saw why it came back.
    clicks[0]();
    await jest.advanceTimersByTimeAsync(0);
    expect(todoService.get(task.id)?.nudge).toBeUndefined();
    expect(mockShowWindow).toHaveBeenCalledTimes(1);

    todoService.remove(gone.id);
    clicks[1]();
    await jest.advanceTimersByTimeAsync(0);
    expect(openWorkspaceLink).not.toHaveBeenCalled();
    expect(mockShowWindow).toHaveBeenCalledTimes(2);
  });

  it('keeps the reminder of a user who is not logged in, and reads no thread of theirs', async () => {
    const { add, todoService, Notification, readMessages } = await start();
    const [item] = add('m1', 'm2');
    todoService.update(item.id, { laterUntil: Date.now() + 30_000 }, 'user');

    mockUsers = { [WORKSPACE]: 'u2' };
    await minute();
    expect(Notification).not.toHaveBeenCalled();
    expect(readMessages()).toEqual([]);

    mockUsers = { [WORKSPACE]: 'u1' };
    await minute();
    expect(Notification).toHaveBeenCalledTimes(1);
    expect(todoService.get(item.id)).toMatchObject({ nudge: 'due' });
  });
});

describe('two users of one workspace', () => {
  it('shows, opens, changes and removes only the items of the user who is logged in', async () => {
    const { add, call, todoService, openWorkspaceLink } = await start();
    const [item] = add('m1');

    mockUsers = { [WORKSPACE]: 'u2' };
    expect(await call('todos/list')).toEqual([]);
    expect(todoService.get(item.id)).toBeUndefined();
    expect(await call('todos/update', item.id, { note: 'x' })).toBeNull();
    await call('todos/open', item.id);
    expect(openWorkspaceLink).not.toHaveBeenCalled();
    await call('todos/remove', item.id);

    mockUsers = {};
    expect(await call('todos/list')).toEqual([]);
    await expect(
      call('todos/add', { workspaceUrl: WORKSPACE, note: 'x' })
    ).rejects.toThrow('Log in to this workspace first.');

    mockUsers = { [WORKSPACE]: 'u1' };
    expect(await call('todos/list')).toEqual([item]);
  });
});

describe('the To-do list turned off in the settings', () => {
  it('answers no request, reminds of nothing and reads no thread, and keeps the items', async () => {
    const { add, call, todoService, readInView, Notification } = await start();
    const [later] = add('m1', 'm2');
    todoService.update(later.id, { laterUntil: Date.now() + 30_000 }, 'user');
    mockTodosEnabled = false;

    await expect(call('todos/list')).rejects.toThrow('The To-do list is off.');
    await minute();
    expect(Notification).not.toHaveBeenCalled();
    expect(readInView).not.toHaveBeenCalled();

    // The item waits for its reminder until the list is on again.
    expect(todoService.get(later.id)?.laterUntil).toBeDefined();
    mockTodosEnabled = true;
    expect(await call('todos/list')).toHaveLength(2);
  });
});

describe('todos/list', () => {
  it('gives the panel every item, not only the newest 500', async () => {
    const { add, call } = await start();
    add(...Array.from({ length: 501 }, (_, n) => `m${n}`));
    expect(await call('todos/list')).toHaveLength(501);
  });
});

describe('todos/remove-list', () => {
  it('asks before it removes a list that has items, and removes an empty list at once', async () => {
    const { add, todoService, call, showMessageBox } = await start();
    const full = todoService.saveList(null, 'Release') as { id: string };
    const empty = todoService.saveList(null, 'Ideas') as { id: string };
    const [item] = add('m1');
    todoService.update(item.id, { listId: full.id }, 'user');

    showMessageBox.mockResolvedValue({ response: 1 } as never);
    await call('todos/remove-list', full.id);
    expect(todoService.lists().map(({ name }) => name)).toContain('Release');
    expect(todoService.get(item.id)?.listId).toBe(full.id);

    showMessageBox.mockResolvedValue({ response: 0 } as never);
    await call('todos/remove-list', full.id);
    expect(todoService.lists().map(({ name }) => name)).toEqual(['Ideas']);
    expect(todoService.get(item.id)?.listId).toBeUndefined();

    await call('todos/remove-list', empty.id);
    expect(todoService.lists()).toEqual([]);
    expect(showMessageBox).toHaveBeenCalledTimes(2);
  });

  it('asks on the window that sent the request, such as the agent window', async () => {
    const { add, todoService, showMessageBox, callFrom, fromWebContents } =
      await start();
    const list = todoService.saveList(null, 'Release') as { id: string };
    const [item] = add('m1');
    todoService.update(item.id, { listId: list.id }, 'user');
    const agentWindow = { id: 'agent-window' };
    const sender = { id: 7 };
    fromWebContents.mockImplementation((contents) =>
      contents === sender ? (agentWindow as never) : null
    );
    showMessageBox.mockResolvedValue({ response: 1 } as never);
    await callFrom(sender, 'todos/remove-list', list.id);
    expect(showMessageBox.mock.calls[0][0]).toBe(agentWindow);
  });
});
