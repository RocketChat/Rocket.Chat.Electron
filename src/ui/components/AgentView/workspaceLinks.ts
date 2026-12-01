import { findWorkspaceOf } from '../../../agent/common';

export type WorkspaceLinkChip = {
  kind: 'room' | 'message' | 'thread';
  /** `#name`, or `@username` for a direct message; absent when the link holds only a room id. */
  room?: string;
  /** The link's own text, when the answer gave the link a name. */
  label?: string;
};

const ROOM_PATH =
  /^\/(channel|group|direct)\/([^/?#]+)(?:\/thread\/([^/?#]+))?\/?$/;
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
  const basePath = new URL(workspaceUrl).pathname.replace(/\/$/, '');
  const match = ROOM_PATH.exec(link.pathname.slice(basePath.length));
  if (!match) return undefined;
  const [, type, encodedName, threadId] = match;
  let name: string;
  try {
    name = decodeURIComponent(encodedName);
  } catch {
    return undefined;
  }
  let kind: WorkspaceLinkChip['kind'] = 'room';
  if (threadId) kind = 'thread';
  else if (link.searchParams.has('msg')) kind = 'message';
  const label = text?.trim();
  const named = label && label !== href ? { label } : {};
  if (type !== 'direct') return { kind, room: `#${name}`, ...named };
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
