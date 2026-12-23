// Links to rooms, threads and messages of a workspace, shared by the features that
// point at a message: the agent and the To-do list.

/** The added workspace that a link points into, if any. The longest path wins when several match. */
export const findWorkspaceOf = (link: URL, workspaceUrls: string[]) =>
  [...workspaceUrls]
    .sort((a, b) => new URL(b).pathname.length - new URL(a).pathname.length)
    .find((workspaceUrl) => {
      const workspace = new URL(workspaceUrl);
      const base = workspace.pathname.endsWith('/')
        ? workspace.pathname
        : `${workspace.pathname}/`;
      return (
        link.origin === workspace.origin && `${link.pathname}/`.startsWith(base)
      );
    });

export type ParsedLink = {
  roomType: 'channel' | 'group' | 'direct' | 'live';
  room: string;
  messageId?: string;
  threadId?: string;
};

const ROOM_PATH =
  /^\/(channel|group|direct|live)\/([^/?#]+)(?:\/thread\/([^/?#]+))?/;

export const parseWorkspaceLink = (
  link: string,
  workspaceUrl: string
): ParsedLink | { error: string } => {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return { error: 'This is not a valid link.' };
  }
  const workspace = new URL(workspaceUrl);
  if (url.origin !== workspace.origin) {
    return { error: `This link is not from ${workspace.origin}.` };
  }
  const basePath = workspace.pathname.replace(/\/$/, '');
  // A workspace under a path, such as /chat, owns only the links under that path.
  if (url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`)) {
    return { error: `This link is not from ${workspaceUrl}.` };
  }
  const path = url.pathname.slice(basePath.length);
  const match = ROOM_PATH.exec(path);
  if (!match) {
    return { error: 'This link does not point to a room, message or thread.' };
  }
  let room: string;
  try {
    room = decodeURIComponent(match[2]);
  } catch {
    // A lone `%` in a room name makes decodeURIComponent throw URIError.
    return { error: 'This is not a valid link.' };
  }
  return {
    roomType: match[1] as ParsedLink['roomType'],
    room,
    threadId: match[3],
    messageId: url.searchParams.get('msg') ?? undefined,
  };
};

/**
 * The message element of the web client, which carries the message ID in `data-mid`. A date
 * line, a thread list row and an image in a message also carry a `data-id`, so they cannot
 * name the message.
 */
export const MESSAGE_ELEMENT = '[role="listitem"][data-mid]';

/**
 * The link for what the user right-clicked: the message under the cursor when there is
 * one, else a workspace link under the cursor, else the room that is open.
 */
export const linkForContextMenu = ({
  pageUrl,
  messageId,
  linkUrl,
}: {
  pageUrl: string;
  messageId?: string | null;
  linkUrl?: string;
}): string => {
  const page = new URL(pageUrl);
  if (messageId) {
    const link = new URL(page.pathname, page.origin);
    link.searchParams.set('msg', messageId);
    return link.href;
  }
  if (linkUrl) {
    try {
      if (new URL(linkUrl).origin === page.origin) return linkUrl;
    } catch {
      // Not a URL: fall back to the open room.
    }
  }
  return new URL(page.pathname, page.origin).href;
};
