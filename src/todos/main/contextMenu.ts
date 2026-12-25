import type {
  ContextMenuParams,
  MenuItemConstructorOptions,
  WebContents,
} from 'electron';
import i18next from 'i18next';

import { loggers } from '../../logging/scopes';
import { findMessageIdAt } from '../../servers/main/messageAt';
import {
  linkForContextMenu,
  parseWorkspaceLink,
} from '../../servers/messageLinks';
import { select } from '../../store';
import type { NamedList } from '../common';
import { isTodosEnabled, todoService } from './index';
import { readInView } from './view';

type MessageDetails = {
  text?: string;
  author?: string;
  roomName?: string;
  /** The message is end-to-end encrypted: none of its text may reach the disk. */
  encrypted: boolean;
};

// Runs in the workspace page.
const MESSAGE_DETAILS = `async (get, me, messageId) => {
  const { message } = await get('chat.getMessage?msgId=' + encodeURIComponent(messageId));
  if (!message) return null;
  const { subscription } = await get('subscriptions.getOne?roomId=' + encodeURIComponent(message.rid));
  return {
    // A file sent with no text has its name or description in the attachment.
    text: message.msg || message.attachments?.[0]?.description || message.attachments?.[0]?.title || undefined,
    author: message.u?.username,
    roomName: subscription?.fname || subscription?.name,
    encrypted: message.t === 'e2e' || !!message.e2e || !!message.content,
  };
}`;

/** Reads the message and its room in the view. Null when the view cannot tell. */
const readMessageInView = (
  webContents: WebContents,
  workspaceUrl: string,
  messageId: string
) =>
  readInView<MessageDetails>(webContents, workspaceUrl, MESSAGE_DETAILS, [
    messageId,
  ]);

/**
 * "Add to To-do": puts the message under the cursor, or else the open room, on the
 * list. With lists, the item opens a menu to choose the list.
 */
export const createTodoMenuTemplate = (
  serverViewWebContents: WebContents,
  { x, y, linkURL, selectionText }: ContextMenuParams
): MenuItemConstructorOptions[] => {
  if (!isTodosEnabled()) return [];
  const workspaceUrl = select(({ servers }) =>
    servers.find(
      ({ webContentsId }) => webContentsId === serverViewWebContents.id
    )
  )?.url;
  // An item belongs to a user, so the login page offers none.
  if (!workspaceUrl || !todoService.userOf(workspaceUrl)) return [];
  let lists: NamedList[];
  try {
    lists = todoService.lists();
  } catch (error) {
    // The other items of the menu stay when the To-do database cannot open.
    loggers.ui.warn('The To-do item is left out of the menu:', error);
    return [];
  }
  // Started with the menu, not on click: the list can scroll while the menu is open.
  const pageUrl = serverViewWebContents.getURL();
  const lookup = findMessageIdAt(serverViewWebContents, x, y).catch(() => null);
  const add = (listId?: string | null) => async () => {
    const messageId = await lookup;
    const details = messageId
      ? await readMessageInView(serverViewWebContents, workspaceUrl, messageId)
      : null;
    // Text is kept only from a message known not to be encrypted, and a selection
    // only when it is in that message: it can lie in another, encrypted one.
    const selection = selectionText.trim();
    const text =
      details && !details.encrypted
        ? (selection && details.text?.includes(selection) && selection) ||
          details.text
        : undefined;
    const permalink = linkForContextMenu({
      pageUrl,
      messageId,
      linkUrl: messageId ? undefined : linkURL,
    });
    // A channel or group path names the room; a direct message path has only its ID.
    const link = parseWorkspaceLink(permalink, workspaceUrl);
    // Off a message and off a room, such as on Home, there is nothing to come back to.
    if (!messageId && !('room' in link)) return;
    const pathName =
      'room' in link && link.roomType !== 'direct' ? link.room : undefined;
    todoService.add({
      workspaceUrl,
      messageId: messageId ?? undefined,
      permalink,
      roomName: details?.roomName ?? pathName,
      author: details?.author,
      excerpt: text,
      createdBy: 'user',
      listId,
    });
  };
  return [
    {
      label: i18next.t('todos.contextMenu.add'),
      ...(lists.length > 0
        ? {
            submenu: [
              { label: i18next.t('todos.lists.inbox'), click: add(null) },
              ...lists.map(({ id, name }) => ({
                // A single "&" marks a shortcut letter on Windows and Linux.
                label: name.replace(/&/g, '&&'),
                click: add(id),
              })),
            ],
          }
        : { click: add() }),
    },
  ];
};
