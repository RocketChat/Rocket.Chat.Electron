import type {
  ContextMenuParams,
  MenuItemConstructorOptions,
  WebContents,
} from 'electron';
import i18next from 'i18next';

import { findMessageIdAt } from '../../servers/main/messageAt';
import {
  linkForContextMenu,
  parseWorkspaceLink,
} from '../../servers/messageLinks';
import { select } from '../../store';
import { isTodosEnabled, todoService } from './index';

// A view that is stuck must not hold the item back.
const VIEW_ANSWER_TIMEOUT_MS = 3000;

type MessageDetails = {
  text?: string;
  author?: string;
  roomName?: string;
  /** The message is end-to-end encrypted: none of its text may reach the disk. */
  encrypted: boolean;
};

/**
 * Reads the message and its room in the view, with the view's own login, so the
 * token never leaves the page. Null when the view cannot tell.
 */
export const readMessageInView = async (
  webContents: WebContents,
  workspaceUrl: string,
  messageId: string
): Promise<MessageDetails | null> => {
  const api = new URL('api/v1/', workspaceUrl.replace(/\/?$/, '/')).href;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      webContents.executeJavaScript(
        `(async (api, messageId) => {
          const me = localStorage.getItem('Meteor.userId');
          const token = localStorage.getItem('Meteor.loginToken');
          if (!me || !token) return null;
          const get = (route) => fetch(api + route, { headers: { 'x-user-id': me, 'x-auth-token': token } })
            .then((response) => (response.ok ? response.json() : {}), () => ({}));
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
        })(${JSON.stringify(api)}, ${JSON.stringify(messageId)})`
      ) as Promise<MessageDetails | null>,
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), VIEW_ANSWER_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // A view that is loading or logged out cannot tell.
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

/** "Add to To-do": puts the message under the cursor, or else the open room, on the list. */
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
  if (!workspaceUrl) return [];
  return [
    {
      label: i18next.t('todos.contextMenu.add'),
      click: async () => {
        const pageUrl = serverViewWebContents.getURL();
        const messageId = await findMessageIdAt(serverViewWebContents, x, y);
        const details = messageId
          ? await readMessageInView(
              serverViewWebContents,
              workspaceUrl,
              messageId
            )
          : null;
        // Text is kept only from a message known not to be encrypted.
        const text =
          details && !details.encrypted
            ? selectionText.trim() || details.text
            : undefined;
        const permalink = linkForContextMenu({
          pageUrl,
          messageId,
          linkUrl: messageId ? undefined : linkURL,
        });
        // A channel or group path names the room; a direct message path has only its ID.
        const link = parseWorkspaceLink(permalink, workspaceUrl);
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
        });
      },
    },
  ];
};
