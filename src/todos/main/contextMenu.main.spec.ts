import type { ContextMenuParams, WebContents } from 'electron';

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
  todoService: { add: jest.fn() },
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
      view({ text: 'whole', author: 'ana', encrypted: false }),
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
});
