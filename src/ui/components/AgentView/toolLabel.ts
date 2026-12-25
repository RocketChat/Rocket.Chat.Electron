import { chipForWorkspaceLink } from './workspaceLinks';

/** The i18n key under `agent.tool.label` and its values, for a workspace tool call. */
export type ToolLabel = { key: string; values?: Record<string, string> };

// As Claude Code, Codex and Grok title it. Older conversations hold the shorter server name.
const WORKSPACE_TOOL = /^(?:mcp__)?rocketchat(?:_desktop)?(?:__|: )(\w+)$/;

const parseInput = (input: string | undefined): Record<string, unknown> => {
  try {
    const value = JSON.parse(input ?? '');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

const roomOf = (args: Record<string, unknown>, resultRoom?: string) => {
  const name = text(args.roomName) ?? text(resultRoom);
  return name && `#${name.replace(/^#/, '')}`;
};

/** `get_teams_list` reads as "teams list". */
const humanize = (tool: string) =>
  tool
    .replace(/^get_/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();

/** What a workspace tool call does, in plain words; `undefined` for other tools. */
export const toolLabel = (
  title: string,
  input: string | undefined,
  workspaceUrls: string[],
  /** The room the result names, for a read by room ID. */
  resultRoom?: string
): ToolLabel | undefined => {
  const tool = WORKSPACE_TOOL.exec(title)?.[1];
  if (!tool) return undefined;
  const args = parseInput(input);
  const room = roomOf(args, resultRoom);
  switch (tool) {
    case 'recent_messages':
      return room
        ? { key: 'readMessagesIn', values: { room } }
        : { key: 'readMessages' };
    case 'open_url': {
      const url = text(args.url);
      const chip = url ? chipForWorkspaceLink(url, workspaceUrls) : undefined;
      // A direct message link holds only an ID; the name comes from the result or the view.
      const name = chip?.room ?? (chip && text(resultRoom));
      if (!chip || !name) return { key: 'openLink' };
      return { key: `open_${chip.kind}`, values: { room: name } };
    }
    case 'get_chat_search': {
      const query = text(args.searchText);
      return query
        ? { key: 'searchFor', values: { query } }
        : { key: 'search' };
    }
    case 'get_spotlight': {
      const query = text(args.query);
      return query
        ? { key: 'lookUp', values: { query } }
        : { key: 'readOther', values: { what: humanize(tool) } };
    }
    case 'get_chat_getThreadMessages':
      return { key: 'readThread' };
    case 'get_chat_getMessage':
      return { key: 'readMessage' };
    case 'read_image':
      return { key: 'readImage' };
    case 'send_message':
      return { key: 'sendMessage' };
    case 'save_draft':
      return { key: 'saveDraft' };
    case 'propose_message':
      return { key: 'proposeMessage' };
    case 'propose_how_i_work':
      return { key: 'proposeAboutUser' };
    case 'propose_note':
      return { key: 'proposeNote' };
    case 'propose_skill':
      return { key: 'proposeSkill' };
    case 'delete_message':
      return { key: 'proposeDeletion' };
    case 'get_rooms_info':
      return room
        ? { key: 'readRoomOf', values: { room } }
        : { key: 'readRoom' };
    default:
      return { key: 'readOther', values: { what: humanize(tool) } };
  }
};

const GROUP_OF: Record<string, string> = {
  readMessages: 'readRooms',
  readMessagesIn: 'readRooms',
  readRoom: 'readRooms',
  readRoomOf: 'readRooms',
  search: 'searches',
  searchFor: 'searches',
  lookUp: 'searches',
  openLink: 'openLinks',
  open_room: 'openLinks',
  open_message: 'openLinks',
  open_thread: 'openLinks',
};

/** The i18n key under `agent.tool.group` for a folded run: one kind of call, or "tools" for a mix. */
export const toolGroupKey = (labels: (ToolLabel | undefined)[]): string => {
  const groups = new Set(labels.map((label) => label && GROUP_OF[label.key]));
  const [only] = groups;
  return groups.size === 1 && only ? only : 'tools';
};

/** "0.4 s", "12 s" or "1.5 min", in the reader's locale. */
export const formatToolDuration = (ms: number, locale?: string): string => {
  // A call under 0.1 s still shows a time, not "0 sec".
  const seconds = Math.max(ms / 1000, 0.1);
  const [value, unit] =
    seconds < 60 ? [seconds, 'second'] : [seconds / 60, 'minute'];
  return new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: value < 10 ? 1 : 0,
  }).format(value);
};
