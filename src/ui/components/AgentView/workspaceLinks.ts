import { createContext } from 'react';

import { findWorkspaceOf, parseWorkspaceLink } from '../../../agent/common';

/** The workspace of the conversation that an answer belongs to; a relative room link resolves in it. */
export const ConversationWorkspaceContext = createContext<string | null>(null);

export type WorkspaceLinkChip = {
  kind: 'room' | 'message' | 'thread';
  /** `#name`, or `@username` for a direct message; absent when the link holds only a room id. */
  room?: string;
  /** The link's own text, when the answer gave the link a name. */
  label?: string;
  /** An omnichannel room, which its link names only by ID. */
  live?: true;
};

// A direct message link holds the other user's username or the room id. The id of a
// two-person room joins two user ids, and a group direct message has its own id.
const DIRECT_ROOM_ID = /^(?:[A-Za-z0-9]{34}|[0-9a-f]{24})$/;

/** What a chip shows for a link to a room, message or thread of an added workspace. */
export const chipForWorkspaceLink = (
  href: string,
  workspaceUrls: string[],
  text?: string
): WorkspaceLinkChip | undefined => {
  let link: URL;
  try {
    link = new URL(href);
  } catch {
    return undefined;
  }
  const workspaceUrl = findWorkspaceOf(link, workspaceUrls);
  if (!workspaceUrl) return undefined;
  const parsed = parseWorkspaceLink(href, workspaceUrl);
  if ('error' in parsed) return undefined;
  const { roomType, room: name, threadId, messageId } = parsed;
  let kind: WorkspaceLinkChip['kind'] = 'room';
  if (threadId) kind = 'thread';
  else if (messageId !== undefined) kind = 'message';
  const label = text?.trim();
  const named = label && label !== href ? { label } : {};
  // An omnichannel room link holds only its ID, so it has no name to show.
  if (roomType === 'live') return { kind, live: true, ...named };
  if (roomType !== 'direct') return { kind, room: `#${name}`, ...named };
  return DIRECT_ROOM_ID.test(name)
    ? { kind, ...named }
    : { kind, room: `@${name}`, ...named };
};

/** The chip of each link in one answer; a bare URL to a target that a named link in the answer shows gets none. */
export const chipsForAnswerLinks = (
  links: { href: string; text: string }[],
  workspaceUrls: string[]
): (WorkspaceLinkChip | undefined)[] => {
  const chips = links.map(({ href, text }) =>
    chipForWorkspaceLink(href, workspaceUrls, text)
  );
  const namedHrefs = new Set(
    links.flatMap(({ href }, index) => (chips[index]?.label ? [href] : []))
  );
  return chips.map((chip, index) =>
    chip && !chip.label && namedHrefs.has(links[index].href) ? undefined : chip
  );
};

/**
 * The link of a room, message or thread path that an answer writes relative to its
 * workspace, such as `/group/name`. Undefined for any other path, for a target that
 * changes the host, and for a `.` or `..` segment or an encoded slash that moves the path.
 */
export const absoluteWorkspacePath = (
  target: string,
  workspaceUrl: string
): string | undefined => {
  // `//host` and a backslash change the host in a browser.
  if (!/^\/[^/\\]/.test(target)) return undefined;
  let decoded: string;
  try {
    decoded = decodeURIComponent(target);
  } catch {
    return undefined;
  }
  // An encoded slash adds a segment, and an encoded dot moves the path, so the segments must match.
  const segments = decoded.split('/');
  if (
    segments.length !== target.split('/').length ||
    segments.some((segment) => segment === '.' || segment === '..') ||
    decoded.includes('\\')
  )
    return undefined;
  // The `./` keeps a path under the workspace's own path, such as /chat.
  const { href } = new URL(
    `./${target.slice(1)}`,
    workspaceUrl.replace(/\/?$/, '/')
  );
  return 'error' in parseWorkspaceLink(href, workspaceUrl) ? undefined : href;
};
