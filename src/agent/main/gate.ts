import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import type {
  AgentActionGroup,
  AgentSource,
  AgentWorkspaceRefusal,
  ParsedLink,
} from '../common';
import { parseWorkspaceLink } from '../common';
import type { ProposeAction } from './actions';
import { actionGroupOf } from './actions';
import type { WorkspaceAuth } from './auth';
import { authHeaders } from './auth';
import type { AgentImage } from './images';
import { isWorkspaceFile, workspaceUrlOf } from './images';
import { KNOWN_TOOL_SCHEMAS } from './toolSchemas';

export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
};

export type JsonRpcResponse = {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string };
};

export type McpTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

/**
 * A read tool with the arguments of its route, when the workspace lists it with none. An older
 * workspace lists every read tool as `{"type":"object"}`, and the agent then guesses the arguments.
 */
const withKnownSchema = (tool: McpTool): McpTool => {
  const known = KNOWN_TOOL_SCHEMAS[tool.name];
  if (!known || tool.inputSchema?.properties) return tool;
  // A description that is only the route line gets the route's own summary.
  const plain = !tool.description?.includes('\n');
  return {
    ...tool,
    description:
      plain && known.about
        ? [tool.description, known.about].filter(Boolean).join('\n\n')
        : tool.description,
    inputSchema: {
      type: 'object',
      properties: known.properties,
      ...(known.required && { required: known.required }),
    },
  };
};

/** Sends one JSON-RPC message to the workspace MCP; `null` for a notification. */
export type Upstream = (
  message: JsonRpcRequest
) => Promise<JsonRpcResponse | null>;

export type GateCall = { tool: string; allowed: boolean };

/** Tools of the app itself that work on data on this device, such as the To-do list. */
export type LocalTools = {
  tools: McpTool[];
  call: (name: string, args: Record<string, unknown>) => Promise<unknown>;
};

/** Lets an agent read one workspace and never write to it; only local tools act, each as the app allows. */
export type Gate = {
  handle: (message: JsonRpcRequest) => Promise<JsonRpcResponse | null>;
  /** Starts the reading budget of a new turn. */
  startTurn: () => void;
  /** The rooms whose messages the agent got in this turn, the most read first. */
  sources: () => AgentSource[];
  /** The tokens that the session holds and the model's context size, as the agent reports them. */
  noteContext: (used: number, size: number) => void;
};

const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

// MCP methods that only read, besides tools, which the gate filters itself.
const READ_METHODS = new Set([
  'initialize',
  'ping',
  'resources/list',
  'resources/templates/list',
  'resources/read',
  'prompts/list',
  'prompts/get',
  'completion/complete',
]);

// Core MCP tools mirror REST routes; `get_*` tools map to GET routes, which only read.
export const isReadTool = (name: unknown): name is string =>
  typeof name === 'string' && /^get_[A-Za-z0-9_]+$/.test(name);

// These GET routes take a `username`, or a `roomId` that can also be a user's id or
// username, and create the DM when no DM with that user exists yet. The im.* routes are
// aliases of the dm.* routes, and a route with several argument sets is split into one
// `_by_<keys>` tool per set. `messages.others` finds the room by id only and creates nothing.
const DM_ROOM_READ =
  /^get_(?:dm|im)_(?:counters|files|members|messages(?!_others)|history)(?:_|$)/;

const HELPER_TOOLS: McpTool[] = [
  {
    name: 'open_url',
    description:
      'Open a Rocket.Chat link of this workspace: a room, a message permalink (?msg=) or a thread (/thread/<id>). Returns the room, the message with the messages around it, and the whole thread when the link or the message belongs to one. A message with attached images lists them in `images`; look at one with read_image.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'The full link.' } },
      required: ['url'],
    },
  },
  {
    name: 'recent_messages',
    description:
      'The latest messages of a room, newest last. Use it to read what is happening in a channel, group or DM.',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: 'The room id (rid).' },
        count: {
          type: 'number',
          description: 'How many messages to return, 1 to 200. Default 50.',
        },
      },
      required: ['roomId'],
    },
  },
  {
    name: 'read_image',
    description:
      'Look at an image attached to a workspace message. Give one URL from the `images` of a message. Returns the image.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The image URL from `images`.' },
      },
      required: ['url'],
    },
  },
];

export type RawMessage = {
  _id: string;
  ts?: string | { $date: number };
  msg?: string;
  u?: { username?: string; name?: string };
  tmid?: string;
  /** A thread reply that was also sent to the room. */
  tshow?: boolean;
  tcount?: number;
  t?: string;
  attachments?: {
    title?: string;
    description?: string;
    title_link?: string;
    image_url?: string;
    image_type?: string;
  }[];
};

export type CompactMessage = {
  id: string;
  ts: string;
  user: string;
  text: string;
  threadId?: string;
  replies?: number;
  type?: string;
  attachments?: string[];
  images?: string[];
  link?: string;
};

const timestampOf = (ts: RawMessage['ts']): string => {
  if (typeof ts === 'string') return ts;
  if (ts && typeof ts === 'object') return new Date(ts.$date).toISOString();
  return '';
};

// A path on the workspace, not an image of another host.
const UPLOAD_PATH = /^\/[^/]/;

export const compactMessage = (
  message: RawMessage,
  link?: string,
  workspaceUrl?: string
): CompactMessage => {
  const attachments = (message.attachments ?? [])
    .map((attachment) => attachment.title ?? attachment.description ?? '')
    .filter(Boolean);
  // An uploaded image links its original in `title_link`, and its thumbnail in `image_url`.
  const images = (message.attachments ?? [])
    .map(({ title_link: original, image_url: shown, image_type: type }) =>
      type?.startsWith('image/') && original ? original : shown
    )
    .filter((path): path is string => !!path && UPLOAD_PATH.test(path))
    .map((path) =>
      workspaceUrl ? workspaceUrlOf(path, workspaceUrl).href : path
    );
  return {
    id: message._id,
    ts: timestampOf(message.ts),
    user: message.u?.username ?? message.u?.name ?? 'unknown',
    text: message.msg ?? '',
    ...(message.tmid && { threadId: message.tmid }),
    ...(message.tcount && { replies: message.tcount }),
    ...(message.t && { type: message.t }),
    ...(attachments.length > 0 && { attachments }),
    ...(images.length > 0 && { images }),
    ...(link && { link }),
  };
};

export type SeenPerson = { username: string; name?: string };

// The workspace's group mentions name no person.
const GROUP_USERNAMES = new Set(['all', 'here']);

/** The people in a workspace answer: each user object (`u`, `mentions`) with a username, and its display name. */
export const collectPeople = (value: unknown): SeenPerson[] => {
  const people = new Map<string, SeenPerson>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const { username, name } = node as Record<string, unknown>;
    if (
      typeof username === 'string' &&
      username &&
      !GROUP_USERNAMES.has(username)
    ) {
      const known = people.get(username);
      people.set(
        username,
        typeof name === 'string' && name.trim()
          ? { username, name: name.trim() }
          : known ?? { username }
      );
    }
    Object.values(node).forEach(walk);
  };
  walk(value);
  return [...people.values()];
};

export type RoomRef = {
  _id?: string;
  t?: string;
  name?: string;
  fname?: string;
};

const ROOM_ROUTE: Record<string, string> = {
  c: 'channel',
  p: 'group',
  d: 'direct',
  l: 'live',
};

/** The link that opens a room, or one of its threads, in the workspace view. */
export const roomLink = (
  workspaceUrl: string,
  room: RoomRef | undefined,
  tmid?: string
): string | undefined => {
  const route = room?.t ? ROOM_ROUTE[room.t] : undefined;
  // Channel and group routes take the room name; direct and omnichannel routes take the room id.
  const reference =
    route === 'channel' || route === 'group' ? room?.name : room?._id;
  if (!route || !reference) return undefined;
  const thread = tmid ? `/thread/${encodeURIComponent(tmid)}` : '';
  return new URL(
    `${route}/${encodeURIComponent(reference)}${thread}`,
    workspaceUrl.replace(/\/?$/, '/')
  ).href;
};

/** The permalink a reader opens for a message; a thread reply opens in its thread. */
export const messageLink = (
  workspaceUrl: string,
  room: RoomRef | undefined,
  message: { _id: string; tmid?: string }
): string | undefined => {
  const link = roomLink(workspaceUrl, room, message.tmid);
  return link && `${link}?msg=${encodeURIComponent(message._id)}`;
};

const ABSOLUTE_URL = /https?:\/\/[^\s"'<>\\)\]]+/g;
// Rocket.Chat keeps uploads and avatars as paths on the workspace. Tool results
// hold JSON inside JSON, so a path can end with an escaped quote.
const WORKSPACE_PATH = /"(\/(?:file-upload|avatar|ufs)\/[^"\\]+)\\?"/g;

/** Lists the distinct absolute URLs in a piece of workspace data. */
export const collectUrls = (text: string, workspaceUrl: string): string[] => {
  const urls = new Set<string>();
  const add = (candidate: string) => {
    try {
      urls.add(workspaceUrlOf(candidate, workspaceUrl).href);
    } catch {
      // Not a URL.
    }
  };
  for (const [url] of text.matchAll(ABSOLUTE_URL)) add(url);
  for (const [, path] of text.matchAll(WORKSPACE_PATH)) add(path);
  return [...urls];
};

const HISTORY_TOOL_BY_ROOM_TYPE: Record<string, string> = {
  c: 'get_channels_history',
  p: 'get_groups_history',
  d: 'get_dm_history',
};

const CONTEXT_BEFORE = 10;
const CONTEXT_AFTER = 5;
// History comes newest first, so a wider page reaches closer to the message it comes after.
const CONTEXT_PAGE = 50;

/** Bounds a history read to messages older than `latest` or newer than `oldest` (ISO dates). */
export type HistoryWindow = { latest?: string; oldest?: string };

export type RestHistoryReader = (
  roomType: string | undefined,
  roomId: string,
  count: number,
  window?: HistoryWindow
) => Promise<RawMessage[] | null>;

const toolText = (value: unknown) => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
});

const toolError = (text: string) => ({
  content: [{ type: 'text', text }],
  isError: true,
});

// A read that the workspace refuses with a bare `{"success":false}` gives no reason.
const NO_REASON: Record<string, string> = {
  get_chat_getMessage:
    'The workspace has no message with this ID. The message can be deleted, or the ID can belong to something else, such as a file.',
};

/** The error text of a failed read, with a reason in place of a bare `{"success":false}`. */
export const failureText = (tool: string, text: string): string => {
  try {
    const value = JSON.parse(text);
    if (value?.success !== false || 'error' in value) return text;
  } catch {
    return text;
  }
  return (
    NO_REASON[tool] ??
    `The workspace refused ${tool} and gave no reason. Check the IDs in its arguments.`
  );
};

// Claude Code moves a larger result to a local file, and this agent has no tool that reads files.
export const MAX_RESULT_CHARS = 40_000;

const MAX_ROOM_READS = 2;

// About 100k tokens: the model's context also holds the instructions, the tools and the answer.
export const TURN_READ_BUDGET = 300_000;
// Reads stop when the session holds this share of the model's context: the rest is for the
// answer and for a compaction, which sends the whole session to the model once more.
export const CONTEXT_READ_SHARE = 0.8;
// shortcut: a token counts as 3 characters of JSON text; the next usage report corrects the count.
const CHARS_PER_TOKEN = 3;
// shortcut: an image counts as the text of about the tokens it costs, until the gate knows its size.
const IMAGE_READ_COST = 6_000;

type ResultBlock = { type?: string; text?: unknown };

type Subscription = Record<string, unknown>;

// The fields of a subscription that say something about the room. The others are settings of
// the user and the encrypted keys of the room.
const SUBSCRIPTION_FIELDS = [
  'rid',
  't',
  'name',
  'fname',
  'userMentions',
  'groupMentions',
  'unread',
  'tunread',
  'alert',
  'hideUnreadStatus',
  'draft',
  'ls',
  'lr',
  '_updatedAt',
  'f',
  'roles',
  'prid',
  'teamId',
  'encrypted',
  'archived',
  'status',
];

const isSomething = (value: unknown) =>
  Array.isArray(value) ? value.length > 0 : Boolean(value);

// How much a room asks for the user: a mention or a direct message, then other unread messages.
const attentionOf = (room: Subscription) => {
  if (room.userMentions || (room.t === 'd' && room.unread)) return 3;
  if (room.unread || room.groupMentions || isSomething(room.tunread)) return 2;
  return room.alert && !room.hideUnreadStatus ? 1 : 0;
};

/**
 * The rooms of the user with the unread ones first. An account can be in more rooms than one
 * result can show, and the workspace lists them in no useful order.
 */
const unreadRoomsFirst = (
  tool: string,
  response: JsonRpcResponse | null
): JsonRpcResponse | null => {
  const result = response?.result as
    | { content?: ResultBlock[]; isError?: boolean }
    | undefined;
  const [first, ...rest] = result?.content ?? [];
  if (
    tool !== 'get_subscriptions_get' ||
    result?.isError ||
    typeof first?.text !== 'string'
  ) {
    return response;
  }
  let data: { update?: Subscription[] } | null;
  try {
    data = JSON.parse(first.text);
  } catch {
    return response;
  }
  if (!Array.isArray(data?.update)) return response;
  const update = [...data.update]
    .sort(
      (a, b) =>
        attentionOf(b) - attentionOf(a) ||
        String(b._updatedAt ?? '').localeCompare(String(a._updatedAt ?? ''))
    )
    .map((room) =>
      Object.fromEntries(
        SUBSCRIPTION_FIELDS.filter((field) => isSomething(room[field])).map(
          (field) => [field, room[field]]
        )
      )
    );
  const text = JSON.stringify({
    note: 'Rooms with mentions and unread messages come first, then the rooms that changed last. `alert` without a count also means unread messages. A field that is not there is empty or zero.',
    ...data,
    update,
  });
  return {
    ...response,
    // Without the structured copy, which no longer matches the text.
    result: {
      ...result,
      structuredContent: undefined,
      content: [{ ...first, text }, ...rest],
    },
  } as JsonRpcResponse;
};

const blockSize = (block: ResultBlock) => {
  if (typeof block.text === 'string') return block.text.length;
  return block.type === 'image' ? IMAGE_READ_COST : 0;
};

const listsIn = (value: unknown): unknown[][] => {
  if (Array.isArray(value)) return [value, ...value.flatMap(listsIn)];
  if (!value || typeof value !== 'object') return [];
  return Object.values(value).flatMap(listsIn);
};

/**
 * The largest list in a JSON result, and how many of its items fit in `limit` characters,
 * from its start or from its end. Null when the result has no list.
 */
const itemsThatFit = (text: string, limit: number, fromEnd: boolean) => {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const [list] = listsIn(data)
    .filter((items) => items.length > 1)
    .map((items) => ({ items, size: JSON.stringify(items).length }))
    .sort((a, b) => b.size - a.size);
  if (!list) return null;
  // A pretty-printed result is larger than its compact form in the same proportion.
  const scale = text.length / JSON.stringify(data).length;
  let used = (JSON.stringify(data).length - list.size + 2) * scale;
  let fit = 0;
  for (const item of fromEnd ? [...list.items].reverse() : list.items) {
    used += (JSON.stringify(item).length + 1) * scale;
    if (used > limit) break;
    fit += 1;
  }
  return {
    data,
    items: list.items,
    perItem: Math.round(list.size / list.items.length),
    fit: Math.min(fit, list.items.length - 1),
  };
};

/**
 * How the agent reads the rest of a list that does not fit: whether the list ends with the
 * newest items, which are the ones to keep, and the sentence that says how to read the rest.
 */
type ToolPaging = {
  newestLast: boolean;
  rest: (loaded: number, data: unknown) => string;
};

const restByOffset =
  (start = 0) =>
  (loaded: number) =>
    `For the rest, call the tool again with an offset of ${start + loaded}.`;

// Room for the note that says what a partly loaded result leaves out.
const NOTE_ROOM = 400;

/**
 * Keeps a tool result within `limit` characters. A list result that does not fit loads the
 * items that fit, and a note tells the agent how to read the rest. Other text keeps its start.
 */
export const capResult = (
  response: JsonRpcResponse | null,
  limit = MAX_RESULT_CHARS,
  reason = `the ${MAX_RESULT_CHARS} characters that one result can show`,
  paging: ToolPaging = { newestLast: false, rest: restByOffset() }
): JsonRpcResponse | null => {
  const result = response?.result as
    | { content?: ResultBlock[]; isError?: boolean }
    | undefined;
  const blocks = result?.content ?? [];
  const size = (block: ResultBlock) =>
    typeof block.text === 'string' ? block.text.length : 0;
  const total = blocks.reduce((sum, block) => sum + size(block), 0);
  if (!response || total <= limit) return response;

  const first = blocks.find((block) => typeof block.text === 'string');
  const others = total - (first ? size(first) : 0);
  const list =
    first && others + NOTE_ROOM < limit
      ? itemsThatFit(
          String(first.text),
          limit - others - NOTE_ROOM,
          paging.newestLast
        )
      : null;
  if (list && list.fit === 0) {
    return {
      ...response,
      result: {
        content: [
          {
            type: 'text',
            text: `[Not loaded: this read returned ${list.items.length} items in ${total} characters, about ${list.perItem} for each item, more than ${reason}. Not even one item fits. Answer with what you have read, and say what you did not check.]`,
          },
        ],
      },
    };
  }
  if (list) {
    const count = list.items.length;
    if (paging.newestLast) list.items.splice(0, count - list.fit);
    else list.items.splice(list.fit);
    const rest = `Only the ${paging.newestLast ? 'newest' : 'first'} ${list.fit} items are loaded. ${paging.rest(list.fit, list.data)}`;
    return {
      ...response,
      // Without the structured copy of the full result, which the loaded part no longer matches.
      result: {
        isError: result?.isError,
        content: [
          ...blocks.map((block) =>
            block === first
              ? { ...block, text: JSON.stringify(list.data) }
              : block
          ),
          {
            type: 'text',
            text: `[Partly loaded: this read returned ${count} items in ${total} characters, more than ${reason}. ${rest}]`,
          },
        ],
      },
    };
  }

  let left = limit;
  const kept = blocks.flatMap((block) => {
    if (typeof block.text !== 'string') return [block];
    const text = block.text.slice(0, left);
    left -= text.length;
    return text ? [{ ...block, text }] : [];
  });
  return {
    ...response,
    // Without the structured copy of the full result, which the cut text no longer matches.
    result: {
      isError: result?.isError,
      content: [
        ...kept,
        {
          type: 'text',
          text: `[Result cut: the workspace returned ${total} characters, more than ${reason}, and only the first ${limit} are shown. For the rest, call the tool again with a smaller count, an offset or a narrower query.]`,
        },
      ],
    },
  };
};

export const createGate = ({
  upstream,
  workspaceUrl,
  onCall,
  onSeenUrls,
  readHistoryOverRest,
  onSeenPeople,
  readImage,
  localTools,
  actions = () => [],
  proposeAction,
}: {
  upstream: Upstream;
  workspaceUrl: string;
  onCall?: (call: GateCall) => void;
  /** Gets the URLs found in each tool result, so images from workspace data can be told apart. */
  onSeenUrls?: (urls: string[]) => void;
  /** Reads room history from REST when the server's MCP has no history tool yet. */
  readHistoryOverRest?: RestHistoryReader;
  /** Gets the people found in each workspace answer, so the view can open a card from their names. */
  onSeenPeople?: (people: SeenPerson[]) => void;
  /** Loads a file that was uploaded to the workspace, as an image the agent can look at. */
  readImage?: (url: string) => Promise<AgentImage[]>;
  localTools?: LocalTools;
  /** The groups of workspace actions that run without asking, read at each call. */
  actions?: () => AgentActionGroup[];
  /** Puts any other action on a card; it runs only when the user approves it. */
  proposeAction?: ProposeAction;
}): Gate => {
  const localNames = new Set(localTools?.tools.map(({ name }) => name));
  // An action that the user did not let run waits on a card, so no card means no action.
  const groupOf = (name: unknown) =>
    proposeAction ? actionGroupOf(name) : undefined;
  let nextId = 0;
  // The input schema of each upstream tool, from the last tools/list.
  let upstreamSchemas = new Map<string, Record<string, unknown>>();

  const notePeople = (payload: unknown) => {
    if (!onSeenPeople) return;
    const people = collectPeople(payload);
    if (people.length > 0) onSeenPeople(people);
  };

  const pagingOf = (
    tool: unknown,
    args?: Record<string, unknown>
  ): ToolPaging => {
    const schema =
      typeof tool === 'string'
        ? upstreamSchemas.get(tool) ??
          HELPER_TOOLS.find(({ name }) => name === tool)?.inputSchema
        : undefined;
    // The thread tool pages its replies, also where the workspace declares no arguments for it.
    const takesOffset = (properties?: Record<string, unknown>) =>
      !properties || 'offset' in properties;
    if (tool === 'recent_messages') {
      return {
        newestLast: true,
        rest: () =>
          'For older ones, read the room history with a time before the oldest loaded item.',
      };
    }
    if (tool === 'open_url') {
      // open_url cuts the replies of a thread, and only the thread tool reads the others.
      const threadTool = 'get_chat_getThreadMessages';
      const pagesReplies = takesOffset(
        upstreamSchemas.get(threadTool)?.properties as
          | Record<string, unknown>
          | undefined
      );
      return {
        newestLast: false,
        rest: (loaded, data) => {
          const threadId = (data as { thread?: { parent?: { id?: unknown } } })
            ?.thread?.parent?.id;
          if (typeof threadId !== 'string') {
            return 'The rest did not load: answer with what loaded, and say what you did not check.';
          }
          return pagesReplies
            ? `For the other replies, call ${threadTool} with tmid ${threadId} and an offset of ${loaded}.`
            : 'This workspace cannot page the replies of a thread: answer with the replies that loaded, and say that the others did not load.';
        },
      };
    }
    const properties = schema?.properties as
      | Record<string, unknown>
      | undefined;
    // A tool that declares no arguments, such as subscriptions.get, can refuse an offset.
    // It pages only when this call sent paging arguments, or its answer counts the pages.
    const pages = (data: unknown) =>
      properties
        ? 'offset' in properties
        : ['offset', 'count'].some((key) => args && key in args) ||
          ['offset', 'total'].some(
            (key) =>
              typeof (data as Record<string, unknown> | null)?.[key] ===
              'number'
          );
    return {
      newestLast: false,
      rest: (loaded, data) =>
        pages(data)
          ? restByOffset(Number(args?.offset) || 0)(loaded)
          : 'For the rest, call the tool again with a narrower query or time.',
    };
  };

  /** Tells the agent about the replies of an opened thread that did not load, when no other note does. */
  const withRestOfThread = (
    response: JsonRpcResponse | null,
    paging: ToolPaging
  ): JsonRpcResponse | null => {
    const result = response?.result as
      | { content: [{ text: string }]; isError?: boolean }
      | undefined;
    if (!response || !result || result.isError) return response;
    const data = JSON.parse(result.content[0].text) as {
      thread?: { parent: CompactMessage; replies: CompactMessage[] };
    };
    const total = data.thread?.parent.replies ?? 0;
    const loaded = data.thread?.replies.length ?? 0;
    if (total <= loaded) return response;
    return {
      ...response,
      result: {
        ...result,
        content: [
          ...result.content,
          {
            type: 'text',
            text: `[Partly loaded: the thread has ${total} replies, and only the first ${loaded} are loaded. ${paging.rest(loaded, data)}]`,
          },
        ],
      },
    };
  };

  // The workspace refuses a read that sends an argument its tool schema does not declare.
  const withDeclaredArguments = (
    message: JsonRpcRequest,
    tool: string
  ): JsonRpcRequest => {
    const schema = upstreamSchemas.get(tool);
    if (schema?.additionalProperties !== false) return message;
    const declared = new Set(
      Object.keys((schema.properties ?? {}) as Record<string, unknown>)
    );
    const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
    return {
      ...message,
      params: {
        ...message.params,
        arguments: Object.fromEntries(
          Object.entries(args).filter(([key]) => declared.has(key))
        ),
      },
    };
  };

  // The workspace refuses a key that its route does not take, and does not say which key.
  const withoutRefusedArguments = async (
    message: JsonRpcRequest,
    tool: string,
    response: JsonRpcResponse | null
  ): Promise<JsonRpcResponse | null> => {
    const result = response?.result as
      | { content?: { text?: unknown }[]; isError?: boolean }
      | undefined;
    const refusal = result?.isError
      ? String(result.content?.[0]?.text ?? '')
      : response?.error?.message ?? '';
    const properties = upstreamSchemas.get(tool)?.properties as
      | Record<string, unknown>
      | undefined;
    if (!properties || !/must NOT have additional properties/.test(refusal)) {
      return response;
    }
    const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
    const dropped = Object.keys(args).filter((key) => !(key in properties));
    if (dropped.length === 0) return response;
    const retry = await upstream({
      ...message,
      params: {
        ...message.params,
        arguments: Object.fromEntries(
          Object.entries(args).filter(([key]) => key in properties)
        ),
      },
    });
    const retried = retry?.result as
      | { content?: { type?: string; text?: unknown }[]; isError?: boolean }
      | undefined;
    if (!retried?.content || retried.isError) return retry;
    return {
      ...retry,
      result: {
        ...retried,
        content: [
          ...retried.content,
          {
            type: 'text',
            text: `[The workspace does not take ${dropped.map((key) => `\`${key}\``).join(', ')} for this tool, so the read ran without them.]`,
          },
        ],
      },
    } as JsonRpcResponse;
  };

  // Calls a core read tool and returns its JSON payload, or throws its error text.
  const read = async (
    listedTool: string,
    args: Record<string, unknown>
  ): Promise<any> => {
    // The workspace lists a route with several argument sets as one `<tool>_by_<keys>` tool per set.
    const keys = Object.keys(args);
    const tool = upstreamSchemas.has(listedTool)
      ? listedTool
      : [keys, [...keys].sort()]
          .map((set) => `${listedTool}_by_${set.join('_')}`)
          .find((name) => upstreamSchemas.has(name)) ?? listedTool;
    onCall?.({ tool, allowed: true });
    const response = await upstream({
      jsonrpc: '2.0',
      id: `gate-${++nextId}`,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    });
    const result = response?.result as
      | { content?: { text?: string }[]; isError?: boolean }
      | undefined;
    const text = result?.content?.[0]?.text;
    if (response?.error || result?.isError || text === undefined) {
      throw new Error(
        response?.error?.message ??
          (text === undefined ? `${tool} failed` : failureText(tool, text))
      );
    }
    const payload = JSON.parse(text);
    notePeople(payload);
    return payload;
  };

  // The MCP history tool first; servers without it get the same route over REST.
  const readHistory = async (
    roomType: string | undefined,
    roomId: string,
    count: number,
    window: HistoryWindow = {}
  ): Promise<RawMessage[]> => {
    try {
      const historyTool = HISTORY_TOOL_BY_ROOM_TYPE[roomType as string];
      if (!historyTool) throw new Error('No history tool for this room type');
      const { messages } = await read(historyTool, {
        roomId,
        count,
        // A private room returns them unless the read says no, and they would use up the count.
        showThreadMessages: 'false',
        ...window,
      });
      return messages;
    } catch (error) {
      const messages = await readHistoryOverRest?.(
        roomType,
        roomId,
        count,
        window
      );
      // An empty list would tell the agent that the room has no such messages.
      if (!messages) throw error;
      return messages;
    }
  };

  // Replies stay in their thread, except those that were also sent to the room.
  const isInRoom = ({ tmid, tshow }: RawMessage) => !tmid || !!tshow;

  const byTime = (a: RawMessage, b: RawMessage) =>
    timestampOf(a.ts).localeCompare(timestampOf(b.ts));

  // Each message carries its permalink, so an answer can link what it cites.
  const compactIn = (room: RoomRef | undefined) => {
    if (room?._id) rooms.set(room._id, room);
    return (message: RawMessage) =>
      compactMessage(
        message,
        messageLink(workspaceUrl, room, message),
        workspaceUrl
      );
  };

  const readThread = async (threadId: string, room: RoomRef | undefined) => {
    const [parent, replies] = await Promise.all([
      read('get_chat_getMessage', { msgId: threadId }),
      read('get_chat_getThreadMessages', { tmid: threadId, count: 100 }),
    ]);
    return {
      parent: compactIn(room)(parent.message),
      replies: (replies.messages as RawMessage[]).map(compactIn(room)),
    };
  };

  /**
   * The messages that follow a moment. History comes newest first, so a full page can miss
   * the first ones: the window then closes in until one page holds them all.
   */
  const readAfter = async (
    room: { _id: string; t?: string },
    ts: string
  ): Promise<RawMessage[]> => {
    const readWindow = (window: HistoryWindow) =>
      readHistory(room.t, room._id, CONTEXT_PAGE, window);
    const newest = await readWindow({ oldest: ts });
    if (newest.length < CONTEXT_PAGE) return newest;
    const start = Date.parse(ts);
    let tooShort = 1000;
    let tooLong = Math.max(Date.now() - start, 2 * tooShort);
    let found: RawMessage[] = [];
    // shortcut: eight reads find the window unless the room was silent and then had a burst; the
    // agent then sees fewer messages, so read more if that matters.
    for (let reads = 0; reads < 8; reads += 1) {
      const length = Math.sqrt(tooShort * tooLong);
      // eslint-disable-next-line no-await-in-loop -- each window depends on the one before
      const page = await readWindow({
        oldest: ts,
        latest: new Date(start + length).toISOString(),
      });
      if (page.length >= CONTEXT_PAGE) {
        tooLong = length;
      } else {
        found = page;
        if (page.filter(isInRoom).length >= CONTEXT_AFTER) break;
        tooShort = length;
      }
    }
    return found;
  };

  // The conversation around a top-level message, like a reader scrolled to it.
  const readAround = async (
    room: { _id: string; t?: string },
    target: RawMessage
  ) => {
    const ts = timestampOf(target.ts);
    if (!ts) return undefined;
    let before: RawMessage[];
    let after: RawMessage[];
    try {
      [before, after] = await Promise.all([
        readHistory(room.t, room._id, CONTEXT_PAGE, { latest: ts }),
        readAfter(room, ts),
      ]);
    } catch (error) {
      // The message still opens; the agent learns that its surroundings are unknown.
      return {
        unavailable: `The messages around this one did not load: ${
          error instanceof Error ? error.message : String(error)
        }`,
      };
    }
    const main = (messages: RawMessage[]) =>
      messages.filter(isInRoom).sort(byTime);
    return {
      before: main(before).slice(-CONTEXT_BEFORE).map(compactIn(room)),
      after: main(after).slice(0, CONTEXT_AFTER).map(compactIn(room)),
    };
  };

  const findRoom = async (link: ParsedLink) => {
    const byId = link.roomType === 'direct' || link.roomType === 'live';
    try {
      const { room } = await read(
        'get_rooms_info',
        byId ? { roomId: link.room } : { roomName: link.room }
      );
      return room;
    } catch (error) {
      if (!byId) throw error;
      // A DM link can carry the other user's username instead of the room id.
      const { room } = await read('get_rooms_info', { roomName: link.room });
      return room;
    }
  };

  const openUrl = async ({ url }: { url?: unknown }) => {
    if (typeof url !== 'string') return toolError('`url` is required.');
    const link = parseWorkspaceLink(url, workspaceUrl);
    if ('error' in link) return toolError(link.error);
    const room = await findRoom(link);
    const target: RawMessage | undefined = link.messageId
      ? (await read('get_chat_getMessage', { msgId: link.messageId })).message
      : undefined;
    // A reply or a thread parent opens its whole thread; other messages open their surroundings.
    const threadId =
      link.threadId ??
      target?.tmid ??
      (target?.tcount ? target._id : undefined);
    const [thread, around] = await Promise.all([
      threadId ? readThread(threadId, room) : undefined,
      target && !threadId && room?._id ? readAround(room, target) : undefined,
    ]);
    return toolText({
      room: {
        id: room?._id,
        name: room?.fname ?? room?.name,
        type: room?.t,
        topic: room?.topic,
      },
      ...(target && { message: compactIn(room)(target) }),
      ...(around && { around }),
      ...(thread && { thread }),
    });
  };

  const recentMessages = async ({
    roomId,
    count,
  }: {
    roomId?: unknown;
    count?: unknown;
  }) => {
    if (typeof roomId !== 'string') return toolError('`roomId` is required.');
    const limit = Math.min(
      200,
      Math.max(1, typeof count === 'number' ? Math.floor(count) : 50)
    );
    const { room } = await read('get_rooms_info', { roomId });
    // A failed history read falls back to the read by last update below.
    let messages = await readHistory(room?.t, roomId, limit).catch(
      (): RawMessage[] => []
    );
    if (messages.length === 0) {
      // shortcut: last resort pages by last update, so edited old messages can show up.
      const { result } = await read('get_chat_syncMessages', {
        roomId,
        type: 'UPDATED',
        previous: String(Date.now()),
        count: limit * 2,
      });
      messages = result?.updated ?? [];
    }
    const newestLast = messages
      .filter(isInRoom)
      .sort(byTime)
      .slice(-limit)
      .map(compactIn(room));
    return toolText({
      roomId,
      room: { name: room?.fname ?? room?.name, type: room?.t },
      messages: newestLast,
    });
  };

  const withFailureText = (
    tool: string,
    response: JsonRpcResponse | null
  ): JsonRpcResponse | null => {
    const result = response?.result as
      | { content?: { text?: unknown }[]; isError?: boolean }
      | undefined;
    const [first, ...rest] = result?.content ?? [];
    if (!response || !result?.isError || typeof first?.text !== 'string') {
      return response;
    }
    const text = failureText(tool, first.text);
    if (text === first.text) return response;
    return {
      ...response,
      result: { ...result, content: [{ ...first, text }, ...rest] },
    };
  };

  // Rooms from earlier results, so most messages need no extra read.
  const rooms = new Map<string, RoomRef>();
  const roomOf = async (rid: string) => {
    if (!rooms.has(rid)) {
      try {
        const { room } = await read('get_rooms_info', { roomId: rid });
        if (room) rooms.set(rid, room);
      } catch {
        // No link for this room; a later result can still find it.
      }
    }
    return rooms.get(rid);
  };

  // Rooms that the workspace's own room read showed as DMs, never rooms named in other results.
  const dmRooms = new Set<string>();
  // Why a DM read is refused, because it could create a DM; undefined when it can run.
  const dmReadRefusal = async (
    name: string,
    args: Record<string, unknown>
  ): Promise<string | undefined> => {
    if (!DM_ROOM_READ.test(name)) return undefined;
    const needsDmRoomId = `Tool ${name} needs the roomId (rid) of an existing direct message: a username, or a roomId that is not a direct message, can create a direct message.`;
    const { roomId } = args;
    // The roomId check comes first, because `in` throws on arguments that are not an object.
    if (typeof roomId !== 'string' || 'username' in args) return needsDmRoomId;
    if (!dmRooms.has(roomId)) {
      let room: RoomRef | undefined;
      try {
        room = (await read('get_rooms_info', { roomId }))?.room;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return `Tool ${name} did not run: the room ${roomId} could not be checked as a direct message (${reason}). Try again, or give the roomId (rid) of an existing direct message.`;
      }
      if (room?._id !== roomId || room.t !== 'd') return needsDmRoomId;
      dmRooms.add(roomId);
      rooms.set(roomId, room);
    }
    return undefined;
  };

  // Core results name a message's room by id only; the permalink needs its type and name.
  const linkMessages = async (
    response: JsonRpcResponse | null
  ): Promise<JsonRpcResponse | null> => {
    const result = response?.result as
      | { content?: { type?: string; text?: unknown }[]; isError?: boolean }
      | undefined;
    const [first, ...rest] = result?.content ?? [];
    if (!response || result?.isError || typeof first?.text !== 'string') {
      return response;
    }
    let data: unknown;
    try {
      data = JSON.parse(first.text);
    } catch {
      return response;
    }
    const messages: (RawMessage & { rid: string; link?: string })[] = [];
    // Subscriptions also carry `rid` and `u`, but no message text.
    const isMessage = (
      fields: Record<string, unknown>
    ): fields is RawMessage & { rid: string; link?: string } =>
      typeof fields._id === 'string' &&
      typeof fields.rid === 'string' &&
      typeof fields.msg === 'string';
    const walk = (value: unknown) => {
      if (!value || typeof value !== 'object') return;
      const fields = value as Record<string, unknown>;
      // A room has a room type and no `rid`; a message type is in `t` too, next to its `rid`.
      if (
        typeof fields._id === 'string' &&
        typeof fields.t === 'string' &&
        fields.t in ROOM_ROUTE &&
        !('rid' in fields)
      ) {
        rooms.set(fields._id, fields as RoomRef);
      }
      if (isMessage(fields)) messages.push(fields);
      Object.values(fields).forEach(walk);
    };
    walk(data);
    if (messages.length === 0) return response;
    // Room reads count against the workspace rate limit, so a result with many rooms links only the first few.
    const unknown = [...new Set(messages.map(({ rid }) => rid))].filter(
      (rid) => !rooms.has(rid)
    );
    await Promise.all(unknown.slice(0, MAX_ROOM_READS).map(roomOf));
    for (const message of messages) {
      const link = messageLink(workspaceUrl, rooms.get(message.rid), message);
      if (link) message.link = link;
    }
    // The names of people are read before their user objects go.
    notePeople(data);
    // A full message object is about ten times its compact form, and a turn that reads many
    // rooms would grow past the model's context.
    const shorten = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(shorten);
      if (!value || typeof value !== 'object') return value;
      const fields = value as Record<string, unknown>;
      if (isMessage(fields)) {
        return {
          ...compactMessage(fields, fields.link, workspaceUrl),
          roomId: fields.rid,
        };
      }
      return Object.fromEntries(
        Object.entries(fields).map(([key, field]) => [key, shorten(field)])
      );
    };
    return {
      ...response,
      // Without the structured copy, which no longer matches the text.
      result: {
        ...result,
        structuredContent: undefined,
        content: [{ ...first, text: JSON.stringify(shorten(data)) }, ...rest],
      },
    };
  };

  const readImageTool = async ({ url }: { url?: unknown }) => {
    if (typeof url !== 'string') return toolError('`url` is required.');
    let target: URL;
    try {
      target = workspaceUrlOf(url, workspaceUrl);
    } catch {
      return toolError('The URL is not valid.');
    }
    if (!isWorkspaceFile(target, workspaceUrl)) {
      return toolError(
        'read_image opens only files uploaded to this workspace: a URL from the `images` of a message.'
      );
    }
    if (!readImage) return toolError('This session cannot load images.');
    const images = await readImage(target.href);
    return {
      content: [
        {
          type: 'text',
          text:
            images.length > 1
              ? `The image at ${target.href}, in ${images.length} overlapping parts, from the start:`
              : `The image at ${target.href}:`,
        },
        ...images.map(({ data, mimeType }) => ({
          type: 'image',
          data,
          mimeType,
        })),
      ],
    };
  };

  const helpers: Record<
    string,
    (args: Record<string, unknown>) => Promise<unknown>
  > = {
    open_url: openUrl,
    recent_messages: recentMessages,
    read_image: readImageTool,
  };

  const noteUrls = (result: unknown) => {
    if (!onSeenUrls || result === undefined) return;
    const urls = collectUrls(JSON.stringify(result), workspaceUrl);
    if (urls.length > 0) onSeenUrls(urls);
  };

  // The links of the messages that this turn read, by the link of their room.
  const readMessages = new Map<string, Set<string>>();
  const noteSources = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const { link } = value as { link?: unknown };
    if (typeof link === 'string' && link.includes('?msg=')) {
      const room = link.replace(/(?:\/thread\/[^/?]+)?\?.*$/, '');
      readMessages.set(room, (readMessages.get(room) ?? new Set()).add(link));
    }
    for (const [key, field] of Object.entries(value)) {
      // A list of rooms shows the last message of each one, which is not a read of the room.
      if (key !== 'lastMessage') noteSources(field);
    }
  };
  const sources = (): AgentSource[] => {
    const byLink = new Map(
      [...rooms.values()].map((room) => [
        roomLink(workspaceUrl, room),
        {
          rid: room._id,
          name: room.t === 'd' ? undefined : room.fname || room.name,
        },
      ])
    );
    return [...readMessages]
      .map(([room, links]) => ({
        link: links.size === 1 ? [...links][0] : room,
        ...byLink.get(room),
        messages: links.size,
      }))
      .sort((a, b) => b.messages - a.messages);
  };

  const handle = async (
    message: JsonRpcRequest
  ): Promise<JsonRpcResponse | null> => {
    // A batch or another shape has no method the gate can check.
    if (
      typeof message !== 'object' ||
      message === null ||
      Array.isArray(message) ||
      typeof message.method !== 'string'
    ) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: INVALID_REQUEST, message: 'Send one JSON-RPC request.' },
      };
    }
    const id = message.id ?? null;

    if (message.method === 'tools/list') {
      const response = await upstream(message);
      const tools = (
        ((response?.result as { tools?: McpTool[] })?.tools ?? []) as McpTool[]
      ).map(withKnownSchema);
      upstreamSchemas = new Map(
        tools.map((tool) => [tool.name, tool.inputSchema])
      );
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: [
            ...HELPER_TOOLS.filter(
              ({ name }) => name !== 'read_image' || readImage
            ),
            ...(localTools?.tools ?? []),
            // A DM read by username could create the DM, so the gate refuses it and does not list it.
            // A split by room id can still name username as optional; the gate refuses that use.
            ...tools.filter(
              (tool) =>
                groupOf(tool.name) !== undefined ||
                (isReadTool(tool.name) &&
                  !(
                    DM_ROOM_READ.test(tool.name) &&
                    (
                      tool.inputSchema?.required as unknown[] | undefined
                    )?.includes('username')
                  ))
            ),
          ].map((tool) => ({
            ...tool,
            // Large MCP servers of the user turn on the tool search of Claude Code, which hides
            // the schemas, and the model then guesses the arguments.
            _meta: { ...tool._meta, 'anthropic/alwaysLoad': true },
          })),
        },
      };
    }

    if (message.method === 'tools/call') {
      const name = message.params?.name;
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
      const helper =
        typeof name === 'string'
          ? helpers[name] ??
            (localTools && localNames.has(name)
              ? (args: Record<string, unknown>) => localTools.call(name, args)
              : undefined)
          : undefined;
      if (helper) {
        onCall?.({ tool: name as string, allowed: true });
        try {
          return { jsonrpc: '2.0', id, result: await helper(args) };
        } catch (error) {
          return {
            jsonrpc: '2.0',
            id,
            result: toolError(
              error instanceof Error ? error.message : String(error)
            ),
          };
        }
      }
      const refuse = (reason: string): JsonRpcResponse => {
        onCall?.({ tool: String(name), allowed: false });
        return {
          jsonrpc: '2.0',
          id,
          error: { code: INVALID_PARAMS, message: reason },
        };
      };
      const group = groupOf(name);
      if (proposeAction && group) {
        onCall?.({ tool: String(name), allowed: true });
        if (group !== 'other' && actions().includes(group)) {
          return upstream(message);
        }
        try {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: await proposeAction({ tool: String(name), args }),
                },
              ],
            },
          };
        } catch (error) {
          return {
            jsonrpc: '2.0',
            id,
            result: toolError(
              error instanceof Error ? error.message : String(error)
            ),
          };
        }
      }
      if (!isReadTool(name)) {
        return refuse(
          `Tool ${String(name)} is not available: the desktop agent can only read the workspace.`
        );
      }
      const refusal = await dmReadRefusal(name, args);
      if (refusal) return refuse(refusal);
      onCall?.({ tool: name, allowed: true });
      return linkMessages(
        unreadRoomsFirst(
          name,
          withFailureText(
            name,
            await withoutRefusedArguments(
              message,
              name,
              await upstream(withDeclaredArguments(message, name))
            )
          )
        )
      );
    }

    // Protocol messages and reads pass through unchanged; any other method is refused.
    if (
      READ_METHODS.has(message.method) ||
      message.method.startsWith('notifications/')
    ) {
      return upstream(message);
    }
    if (message.id === undefined) return null;
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: METHOD_NOT_FOUND,
        message: `Method ${message.method} is not available: the desktop agent can only read the workspace.`,
      },
    };
  };

  // A turn reads at most TURN_READ_BUDGET characters of workspace text, and never more than
  // the model's context can still take, so its results cannot outgrow the context. Each
  // result tells the agent what is left.
  let turnRead = 0;
  // The characters the context could take at the last usage report, and those read since.
  let contextRoom: number | null = null;
  let readSinceReport = 0;
  const budget = () => {
    const turnLeft = TURN_READ_BUDGET - turnRead;
    const contextLeft =
      contextRoom === null ? Infinity : contextRoom - readSinceReport;
    return contextLeft < turnLeft
      ? {
          left: Math.max(contextLeft, 0),
          what: "the model's context can still take for workspace text",
          spent:
            "The model's context is almost full, and more workspace text would not fit next to the answer.",
        }
      : {
          left: Math.max(turnLeft, 0),
          what: 'are left in the reading budget of this turn',
          spent: `This turn already read ${TURN_READ_BUDGET} characters of workspace text, which is the most that fits next to the answer.`,
        };
  };
  const spent = (id: JsonRpcRequest['id'], why: string): JsonRpcResponse => ({
    jsonrpc: '2.0',
    id: id ?? null,
    result: toolError(
      `${why} Answer with what you have read, and say what you did not check. The user can ask about the rest in the next message.`
    ),
  });

  return {
    handle: async (message) => {
      // Local tools read no workspace text, so they spend none of the reading budget.
      if (
        message.method !== 'tools/call' ||
        localNames.has(message.params?.name as string)
      ) {
        return handle(message);
      }
      if (budget().left <= 0) return spent(message.id, budget().spent);
      const answer = await handle(message);
      // Reads that run at the same time share what is left when each one ends.
      const { left, what, spent: why } = budget();
      if (left <= 0) return spent(message.id, why);
      // One cut, to the smaller limit, so that its note counts the whole read.
      const paging = pagingOf(
        message.params?.name,
        message.params?.arguments as Record<string, unknown> | undefined
      );
      const capped = capResult(
        answer,
        Math.min(left, MAX_RESULT_CHARS),
        left < MAX_RESULT_CHARS
          ? `the ${left} characters that ${what}`
          : undefined,
        paging
      );
      // A cut result already tells how to read the other replies.
      const response =
        message.params?.name === 'open_url' && capped === answer
          ? withRestOfThread(capped, paging)
          : capped;
      // Only what reaches the agent: the URLs it can cite, the people it can name, its sources.
      noteUrls(response?.result);
      for (const { text } of (
        response?.result as { content?: { text?: unknown }[] } | undefined
      )?.content ?? []) {
        try {
          if (typeof text !== 'string') continue;
          const data = JSON.parse(text);
          notePeople(data);
          noteSources(data);
        } catch {
          // A text that is not JSON names no person and no message.
        }
      }
      const result = response?.result as
        | { content?: ResultBlock[] }
        | undefined;
      if (!response || !result?.content) return response;
      const size = result.content.reduce(
        (sum, block) => sum + blockSize(block),
        0
      );
      turnRead += size;
      readSinceReport += size;
      const remaining = budget().left;
      return {
        ...response,
        result: {
          ...result,
          content: [
            ...result.content,
            {
              type: 'text',
              text: `[Reading budget of this turn: ${remaining} of ${TURN_READ_BUDGET} characters left.${remaining < TURN_READ_BUDGET / 2 ? ' Read only what the answer still needs.' : ''}]`,
            },
          ],
        },
      };
    },
    startTurn: () => {
      turnRead = 0;
      readMessages.clear();
    },
    sources,
    noteContext: (used, size) => {
      contextRoom =
        Math.max(size * CONTEXT_READ_SHARE - used, 0) * CHARS_PER_TOKEN;
      readSinceReport = 0;
    },
  };
};

const HISTORY_ROUTE_BY_ROOM_TYPE: Record<string, string> = {
  c: 'channels.history',
  p: 'groups.history',
  d: 'im.history',
};

/** Reads the latest messages of a room from the REST API with the user's token. */
// A workspace that does not answer must not hold the agent's turn.
const WORKSPACE_TIMEOUT_MS = 30_000;

export const createRestHistoryReader =
  ({
    workspaceUrl,
    fetchImpl = fetch,
    ...auth
  }: WorkspaceAuth & {
    workspaceUrl: string;
    fetchImpl?: typeof fetch;
  }): RestHistoryReader =>
  async (roomType, roomId, count, window = {}) => {
    const route = roomType ? HISTORY_ROUTE_BY_ROOM_TYPE[roomType] : undefined;
    if (!route) return null;
    const url = new URL(`api/v1/${route}`, workspaceUrl.replace(/\/?$/, '/'));
    url.searchParams.set('roomId', roomId);
    url.searchParams.set('count', String(count));
    url.searchParams.set('showThreadMessages', 'false');
    if (window.latest) url.searchParams.set('latest', window.latest);
    if (window.oldest) url.searchParams.set('oldest', window.oldest);
    // A redirect could carry the token to another host, so none is followed.
    const response = await fetchImpl(url, {
      headers: authHeaders(auth),
      redirect: 'error',
      signal: AbortSignal.timeout(WORKSPACE_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const { messages } = (await response.json()) as { messages?: RawMessage[] };
    return messages ?? null;
  };

/**
 * Why the workspace MCP refused a request, from its status: the token (401), the user's
 * `access-mcp` permission (403), or MCP off, without the AI license or older than 8.8 (404 or 400).
 */
export const mcpRefusal = (
  status: number,
  text: string
): AgentWorkspaceRefusal | null => {
  if (status === 401) return 'token';
  if (status === 403) return /permission/i.test(text) ? 'access' : 'token';
  if (status === 404) return 'mcpOff';
  if (status === 400 && /error-action-not-allowed/.test(text)) return 'mcpOff';
  return null;
};

/** Sends JSON-RPC messages to a workspace's core MCP with the user's token. */
export const createCoreMcpUpstream = ({
  workspaceUrl,
  fetchImpl = fetch,
  onRejected,
  ...auth
}: WorkspaceAuth & {
  workspaceUrl: string;
  fetchImpl?: typeof fetch;
  /** The workspace refused the request, with the text it answered. */
  onRejected?: (refusal: AgentWorkspaceRefusal, detail: string) => void;
}): Upstream => {
  const endpoint = new URL('api/v1/mcp', workspaceUrl.replace(/\/?$/, '/'))
    .href;
  return async (message) => {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json, text/event-stream',
        ...authHeaders(auth),
      },
      body: JSON.stringify(message),
      // A redirect could carry the token to another host, so none is followed.
      redirect: 'error',
      signal: AbortSignal.timeout(WORKSPACE_TIMEOUT_MS),
    });
    const text = await response.text();
    const refusal = mcpRefusal(response.status, text);
    if (refusal)
      onRejected?.(refusal, `HTTP ${response.status} ${text}`.trim());
    if (response.status === 202 || !text) return null;
    if (text.trimStart().startsWith('{'))
      return JSON.parse(text) as JsonRpcResponse;
    // An SSE stream can carry notifications before the reply: take the event with the request's id.
    // The data lines of one event join with a line break.
    const reply = text
      .split(/\r?\n\r?\n/)
      .map((event) =>
        event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.replace(/^data: ?/, ''))
          .join('\n')
      )
      .filter(Boolean)
      .map((data) => JSON.parse(data) as JsonRpcResponse)
      .find((event) => event.id === message.id);
    if (!reply) throw new Error('The workspace sent no reply to the request.');
    return reply;
  };
};

/** Whether the workspace lets this user's agent in; null when it does, or when it cannot be reached. */
export const checkMcpAccess = async (
  options: Omit<Parameters<typeof createCoreMcpUpstream>[0], 'onRejected'>
) => {
  let refusal: AgentWorkspaceRefusal | null = null;
  await createCoreMcpUpstream({
    ...options,
    onRejected: (kind) => {
      refusal = kind;
    },
  })({ jsonrpc: '2.0', id: 0, method: 'ping' }).catch(() => undefined);
  return refusal as AgentWorkspaceRefusal | null;
};

export type GateServer = {
  url: string;
  token: string;
  close: () => Promise<void>;
};

/** Serves a gate on localhost; only a caller with the session token gets through. */
export const startGateServer = async (gate: Gate): Promise<GateServer> => {
  const token = randomBytes(24).toString('hex');
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) {
      res.writeHead(401).end();
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    let message: JsonRpcRequest;
    try {
      message = JSON.parse(body);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (typeof message !== 'object' || message === null) {
      res.writeHead(400).end();
      return;
    }
    try {
      const reply = await gate.handle(message);
      if (!reply) {
        res.writeHead(202).end();
        return;
      }
      res
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify(reply));
    } catch (error) {
      res.writeHead(502, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          jsonrpc: '2.0',
          id: message?.id ?? null,
          error: {
            code: -32603,
            message: error instanceof Error ? error.message : String(error),
          },
        })
      );
    }
  });
  await new Promise<void>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve())
  );
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    token,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
};
