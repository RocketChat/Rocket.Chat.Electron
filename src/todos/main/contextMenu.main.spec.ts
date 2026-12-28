import type {
  ContextMenuParams,
  MenuItemConstructorOptions,
  WebContents,
} from 'electron';

import { loggers } from '../../logging/scopes';
import { findMessageIdAt } from '../../servers/main/messageAt';
import { select } from '../../store';
import { createTodoMenuTemplate } from './contextMenu';
import { isTodosEnabled, todoService } from './index';

jest.mock('i18next', () => ({ t: (key: string) => key }));
jest.mock('../../store', () => ({ select: jest.fn() }));
jest.mock('../../servers/main/messageAt', () => ({
  findMessageIdAt: jest.fn(),
}));
jest.mock('./index', () => ({
  isTodosEnabled: jest.fn(),
  todoService: {
    add: jest.fn(),
    lists: jest.fn(() => []),
    userOf: jest.fn(() => 'u1'),
  },
}));

const WORKSPACE = 'https://chat.example.com/';

const view = (details: unknown) =>
  ({
    id: 7,
    getURL: () => `${WORKSPACE}channel/general`,
    executeJavaScript: jest.fn(async () => details),
  }) as unknown as WebContents;

const params = (selectionText = '') =>
  ({ x: 10, y: 20, linkURL: '', selectionText }) as ContextMenuParams;

const clickItem = async (contents: WebContents, selection?: string) => {
  const [item] = createTodoMenuTemplate(contents, params(selection));
  await (item.click as () => Promise<void>)();
};

describe('createTodoMenuTemplate', () => {
  beforeEach(() => {
    jest.mocked(isTodosEnabled).mockReturnValue(true);
    jest.mocked(select).mockImplementation((selector) =>
      (selector as (state: unknown) => unknown)({
        servers: [{ url: WORKSPACE, webContentsId: 7 }],
      })
    );
    jest.mocked(todoService.add).mockClear();
    jest.mocked(todoService.lists).mockReturnValue([]);
    jest.mocked(findMessageIdAt).mockReset().mockResolvedValue(null);
  });

  it('shows no item outside a workspace view or without Developer Mode', () => {
    expect(createTodoMenuTemplate(view(null), params())).toHaveLength(1);
    jest.mocked(isTodosEnabled).mockReturnValue(false);
    expect(createTodoMenuTemplate(view(null), params())).toEqual([]);
    jest.mocked(isTodosEnabled).mockReturnValue(true);
    expect(
      createTodoMenuTemplate(
        { ...view(null), id: 99 } as unknown as WebContents,
        params()
      )
    ).toEqual([]);
  });

  it('shows no item while nobody is logged in to the workspace', () => {
    jest.mocked(todoService.userOf).mockReturnValueOnce(undefined);
    expect(createTodoMenuTemplate(view(null), params())).toEqual([]);
  });

  it('adds the message under the cursor with its author, room and text', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValue('m1');
    await clickItem(
      view({
        text: 'Can you review?',
        author: 'ana',
        roomName: 'General',
        encrypted: false,
      })
    );
    expect(todoService.add).toHaveBeenCalledWith({
      workspaceUrl: WORKSPACE,
      messageId: 'm1',
      permalink: `${WORKSPACE}channel/general?msg=m1`,
      roomName: 'General',
      author: 'ana',
      excerpt: 'Can you review?',
      createdBy: 'user',
    });
  });

  it('keeps the selection as the text, but no text of an encrypted message', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValue('m1');
    await clickItem(
      view({ text: 'the whole of the part', author: 'ana', encrypted: false }),
      ' the part '
    );
    expect(jest.mocked(todoService.add).mock.calls[0][0].excerpt).toBe(
      'the part'
    );

    await clickItem(
      view({ text: 'secret', author: 'ana', encrypted: true }),
      'secret part'
    );
    expect(
      jest.mocked(todoService.add).mock.calls[1][0].excerpt
    ).toBeUndefined();

    // A selection in another message, which can be an encrypted one, is not kept.
    await clickItem(
      view({ text: 'plain', author: 'ana', encrypted: false }),
      'decrypted elsewhere'
    );
    expect(jest.mocked(todoService.add).mock.calls[2][0].excerpt).toBe('plain');
  });

  it('adds the open room when no message is under the cursor', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValue(null);
    await clickItem(view(null), 'some text');
    expect(todoService.add).toHaveBeenCalledWith(
      expect.objectContaining({
        messageId: undefined,
        permalink: `${WORKSPACE}channel/general`,
        roomName: 'general',
        excerpt: undefined,
      })
    );
  });

  it('reads the message only in a page of the workspace, with a JSON-safe ID', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValue('m"1');
    const contents = view(null);
    await clickItem(contents);
    const [script] = jest.mocked(contents.executeJavaScript).mock.calls[0];
    expect(script).toContain('location.origin !== new URL(api).origin');
    expect(script).toContain(`("${WORKSPACE}api/v1/", ["m\\"1"], `);
  });

  it('offers the Inbox and each list when the user has lists', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValue('m1');
    jest.mocked(todoService.lists).mockReturnValue([
      { id: 'l1', name: 'R&D' },
      { id: 'l2', name: 'Release' },
    ]);
    const [item] = createTodoMenuTemplate(view(null), params());
    expect(item.click).toBeUndefined();
    const entries = item.submenu as MenuItemConstructorOptions[];
    // A single "&" would mark a shortcut letter on Windows and Linux.
    expect(entries.map(({ label }) => label)).toEqual([
      'todos.lists.inbox',
      'R&&D',
      'Release',
    ]);

    await (entries[2].click as () => Promise<void>)();
    expect(todoService.add).toHaveBeenLastCalledWith(
      expect.objectContaining({ messageId: 'm1', listId: 'l2' })
    );
    await (entries[0].click as () => Promise<void>)();
    // The Inbox is a choice: it takes an item out of the list it was in.
    expect(jest.mocked(todoService.add).mock.calls[1][0].listId).toBeNull();
  });

  it('adds nothing off a message and off a room', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValue(null);
    const home = {
      ...view(null),
      id: 7,
      getURL: () => `${WORKSPACE}home`,
    } as unknown as WebContents;
    await clickItem(home);
    expect(todoService.add).not.toHaveBeenCalled();
  });

  it('leaves the item out when the To-do list cannot be read', () => {
    const warn = jest.spyOn(loggers.ui, 'warn').mockImplementation(() => {});
    jest.mocked(todoService.lists).mockImplementation(() => {
      throw new Error('database is locked');
    });
    expect(createTodoMenuTemplate(view(null), params())).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('adds the message and the room that were under the cursor when the menu opened', async () => {
    jest.mocked(findMessageIdAt).mockResolvedValueOnce('m1');
    jest.mocked(findMessageIdAt).mockResolvedValue('m2');
    let url = `${WORKSPACE}channel/general`;
    const contents = {
      ...view({ text: 'first', author: 'ana', encrypted: false }),
      getURL: () => url,
    } as unknown as WebContents;
    const [item] = createTodoMenuTemplate(contents, params());
    expect(findMessageIdAt).toHaveBeenCalledTimes(1);
    // The list scrolled, and the page moved to another room, while the menu was open.
    url = `${WORKSPACE}channel/other`;
    await (item.click as () => Promise<void>)();
    expect(todoService.add).toHaveBeenCalledWith(
      expect.objectContaining({
        messageId: 'm1',
        permalink: `${WORKSPACE}channel/general?msg=m1`,
      })
    );
  });

  it('raises no unhandled rejection when the lookup fails, and keeps the room link', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    try {
      jest
        .mocked(findMessageIdAt)
        .mockRejectedValueOnce(new Error('view is gone'));
      const [item] = createTodoMenuTemplate(view(null), params());
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
      await (item.click as () => Promise<void>)();
      expect(todoService.add).toHaveBeenCalledWith(
        expect.objectContaining({
          messageId: undefined,
          permalink: `${WORKSPACE}channel/general`,
        })
      );
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
