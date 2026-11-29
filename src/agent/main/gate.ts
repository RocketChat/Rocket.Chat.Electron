import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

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
};

/** Sends one JSON-RPC message to the workspace MCP; `null` for a notification. */
export type Upstream = (
  message: JsonRpcRequest
) => Promise<JsonRpcResponse | null>;

export type GateCall = { tool: string; allowed: boolean };

/** Lets an agent read one workspace, and write to it only through the write tools. */
export type Gate = {
  handle: (message: JsonRpcRequest) => Promise<JsonRpcResponse | null>;
  roomName: (roomId: string) => Promise<string | undefined>;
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

// These GET routes create the DM when they get a `username` and no DM exists yet.
const DM_CREATING_READS = new Set([
  'get_dm_files',
  'get_dm_members',
  'get_dm_messages',
]);

export const writesDespiteGet = (
  name: string,
  args: Record<string, unknown>
): boolean =>
  // The im.* routes are aliases of the dm.* routes.
  DM_CREATING_READS.has(name.replace(/^get_im_/, 'get_dm_')) &&
  'username' in args;

const HELPER_TOOLS: McpTool[] = [
  {
    name: 'open_url',
    description:
      'Open a Rocket.Chat link of this workspace: a room, a message permalink (?msg=) or a thread (/thread/<id>). Returns the room, the message with the messages around it, and the whole thread when the link or the message belongs to one.',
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
];

// The writes that Settings > Agent > "Workspace write access" adds. The agent asks the
// user before each call, so the schemas carry only what the user can judge in the prompt.
const WRITE_TOOLS: McpTool[] = [
  {
    name: 'send_message',
    description:
      'Send a message as the user to a room, or reply in a thread with `threadId`. The user approves each message before it is sent. Send only when the user asks you to.',
    inputSchema: {
      type: 'object',
      properties: {
        roomId: { type: 'string', description: 'The room id (rid).' },
        text: { type: 'string', description: 'The message, in Markdown.' },
        threadId: {
          type: 'string',
          description: 'The id of the thread parent message, to reply in it.',
        },
      },
      required: ['roomId', 'text'],
    },
  },
  {
    name: 'add_reaction',
    description:
      'Add an emoji reaction as the user to a message. The user approves each reaction first. React only when the user asks you to.',
    inputSchema: {
      type: 'object',
      properties: {
        messageId: { type: 'string', description: 'The message id.' },
        emoji: { type: 'string', description: 'The emoji, like :thumbsup:.' },
      },
      required: ['messageId', 'emoji'],
    },
  },
];

/** A gate tool that changes the workspace, so it always waits for the user's answer. */
export const isWriteTool = (name: unknown): boolean =>
  WRITE_TOOLS.some((tool) => tool.name === name);

export type RawMessage = {
  _id: string;
  ts?: string | { $date: number };
  msg?: string;
  u?: { username?: string; name?: string };
  tmid?: string;
  tcount?: number;
  t?: string;
  attachments?: { title?: string; description?: string }[];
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
};

const timestampOf = (ts: RawMessage['ts']): string => {
  if (typeof ts === 'string') return ts;
  if (ts && typeof ts === 'object') return new Date(ts.$date).toISOString();
  return '';
};

export const compactMessage = (message: RawMessage): CompactMessage => {
  const attachments = (message.attachments ?? [])
    .map((attachment) => attachment.title ?? attachment.description ?? '')
    .filter(Boolean);
  return {
    id: message._id,
    ts: timestampOf(message.ts),
    user: message.u?.username ?? message.u?.name ?? 'unknown',
    text: message.msg ?? '',
    ...(message.tmid && { threadId: message.tmid }),
    ...(message.tcount && { replies: message.tcount }),
    ...(message.t && { type: message.t }),
    ...(attachments.length > 0 && { attachments }),
  };
};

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
  const path = url.pathname.startsWith(basePath)
    ? url.pathname.slice(basePath.length)
    : url.pathname;
  const match = ROOM_PATH.exec(path);
  if (!match) {
    return { error: 'This link does not point to a room, message or thread.' };
  }
  return {
    roomType: match[1] as ParsedLink['roomType'],
    room: decodeURIComponent(match[2]),
    threadId: match[3],
    messageId: url.searchParams.get('msg') ?? undefined,
  };
};

const ABSOLUTE_URL = /https?:\/\/[^\s"'<>\\)\]]+/g;
// Rocket.Chat keeps uploads and avatars as paths on the workspace. Tool results
// hold JSON inside JSON, so a path can end with an escaped quote.
const WORKSPACE_PATH = /"(\/(?:file-upload|avatar|ufs)\/[^"\\]+)\\?"/g;

/** Lists the distinct absolute URLs in a piece of workspace data. */
export const collectUrls = (text: string, workspaceUrl: string): string[] => {
  const urls = new Set<string>();
  const add = (candidate: string, base?: string) => {
    try {
      urls.add(new URL(candidate, base).href);
    } catch {
      // Not a URL.
    }
  };
  for (const [url] of text.matchAll(ABSOLUTE_URL)) add(url);
  for (const [, path] of text.matchAll(WORKSPACE_PATH)) add(path, workspaceUrl);
  return [...urls];
};

const HISTORY_TOOL_BY_ROOM_TYPE: Record<string, string> = {
  c: 'get_channels_history',
  p: 'get_groups_history',
  d: 'get_dm_history',
};

const CONTEXT_BEFORE = 10;
const CONTEXT_AFTER = 5;
// History can include thread replies, which the context leaves out, so each read takes a wider page.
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

// Claude Code moves a larger result to a local file, and this agent has no tool that reads files.
export const MAX_RESULT_CHARS = 40_000;

/** Keeps a tool result small enough to stay in the conversation, with a note to narrow the call. */
export const capResult = (
  response: JsonRpcResponse | null
): JsonRpcResponse | null => {
  const result = response?.result as
    | { content?: { type?: string; text?: unknown }[]; isError?: boolean }
    | undefined;
  const blocks = result?.content ?? [];
  const size = (block: { text?: unknown }) =>
    typeof block.text === 'string' ? block.text.length : 0;
  const total = blocks.reduce((sum, block) => sum + size(block), 0);
  if (!response || total <= MAX_RESULT_CHARS) return response;
  let left = MAX_RESULT_CHARS;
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
          text: `[Result cut: the workspace returned ${total} characters, and only the first ${MAX_RESULT_CHARS} are shown. For the rest, call the tool again with a smaller count, an offset or a narrower query.]`,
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
  allowWrites = false,
}: {
  upstream: Upstream;
  workspaceUrl: string;
  /** Offers the write tools; the agent's own permission prompt guards each call. */
  allowWrites?: boolean;
  onCall?: (call: GateCall) => void;
  /** Gets the URLs found in each tool result, so images from workspace data can be told apart. */
  onSeenUrls?: (urls: string[]) => void;
  /** Reads room history from REST when the server's MCP has no history tool yet. */
  readHistoryOverRest?: RestHistoryReader;
}): Gate => {
  let nextId = 0;

  // Calls a core tool and returns its JSON payload, or throws its error text.
  const read = async (
    tool: string,
    args: Record<string, unknown>
  ): Promise<any> => {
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
      throw new Error(response?.error?.message ?? text ?? `${tool} failed`);
    }
    return JSON.parse(text);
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
        ...window,
      });
      return messages;
    } catch {
      return (
        (await readHistoryOverRest?.(roomType, roomId, count, window)) ?? []
      );
    }
  };

  const byTime = (a: RawMessage, b: RawMessage) =>
    timestampOf(a.ts).localeCompare(timestampOf(b.ts));

  const readThread = async (threadId: string) => {
    const [parent, replies] = await Promise.all([
      read('get_chat_getMessage', { msgId: threadId }),
      read('get_chat_getThreadMessages', { tmid: threadId, count: 100 }),
    ]);
    return {
      parent: compactMessage(parent.message),
      replies: (replies.messages as RawMessage[]).map(compactMessage),
    };
  };

  // The conversation around a top-level message, like a reader scrolled to it.
  const readAround = async (
    room: { _id: string; t?: string },
    target: RawMessage
  ) => {
    const ts = timestampOf(target.ts);
    if (!ts) return undefined;
    const [before, after] = await Promise.all([
      readHistory(room.t, room._id, CONTEXT_PAGE, { latest: ts }),
      readHistory(room.t, room._id, CONTEXT_PAGE, { oldest: ts }),
    ]);
    const main = (messages: RawMessage[]) =>
      messages.filter((message) => !message.tmid).sort(byTime);
    return {
      before: main(before).slice(-CONTEXT_BEFORE).map(compactMessage),
      after: main(after).slice(0, CONTEXT_AFTER).map(compactMessage),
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
      threadId ? readThread(threadId) : undefined,
      target && !threadId && room?._id ? readAround(room, target) : undefined,
    ]);
    return toolText({
      room: {
        id: room?._id,
        name: room?.fname ?? room?.name,
        type: room?.t,
        topic: room?.topic,
      },
      ...(target && { message: compactMessage(target) }),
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
    let messages = await readHistory(room?.t, roomId, limit);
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
      .filter((message) => !message.tmid)
      .sort(byTime)
      .slice(-limit)
      .map(compactMessage);
    return toolText({
      roomId,
      room: { name: room?.fname ?? room?.name, type: room?.t },
      messages: newestLast,
    });
  };

  const sendMessage = async ({ roomId, text, threadId }: any) => {
    if (
      typeof roomId !== 'string' ||
      typeof text !== 'string' ||
      !text.trim()
    ) {
      return toolError('`roomId` and `text` are required.');
    }
    const { message } = await read('post_chat_sendMessage', {
      message: {
        rid: roomId,
        msg: text,
        ...(typeof threadId === 'string' && threadId && { tmid: threadId }),
      },
    });
    return toolText({ sent: compactMessage(message) });
  };

  const addReaction = async ({ messageId, emoji }: any) => {
    if (typeof messageId !== 'string' || typeof emoji !== 'string') {
      return toolError('`messageId` and `emoji` are required.');
    }
    await read('post_chat_react_by_emoji_messageId', {
      messageId,
      emoji,
      shouldReact: true,
    });
    return toolText({ reacted: { messageId, emoji } });
  };

  const helpers: Record<
    string,
    (args: Record<string, unknown>) => Promise<unknown>
  > = {
    open_url: openUrl,
    recent_messages: recentMessages,
    ...(allowWrites && {
      send_message: sendMessage,
      add_reaction: addReaction,
    }),
  };

  /** The name a permission prompt shows for a room: "general", or "@alice" for a DM. */
  const roomName = async (roomId: string): Promise<string | undefined> => {
    try {
      const { room } = await read('get_rooms_info', { roomId });
      const usernames = (room?.usernames ?? []) as string[];
      return (
        room?.fname ??
        room?.name ??
        ([...new Set(usernames)].map((name) => `@${name}`).join(', ') ||
          undefined)
      );
    } catch {
      return undefined;
    }
  };

  const noteUrls = (result: unknown) => {
    if (!onSeenUrls || result === undefined) return;
    const urls = collectUrls(JSON.stringify(result), workspaceUrl);
    if (urls.length > 0) onSeenUrls(urls);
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
      const tools = ((response?.result as { tools?: McpTool[] })?.tools ??
        []) as McpTool[];
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: [
            ...HELPER_TOOLS,
            ...(allowWrites ? WRITE_TOOLS : []),
            ...tools.filter((tool) => isReadTool(tool.name)),
          ],
        },
      };
    }

    if (message.method === 'tools/call') {
      const name = message.params?.name;
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
      const helper = typeof name === 'string' ? helpers[name] : undefined;
      if (helper) {
        onCall?.({ tool: name as string, allowed: true });
        try {
          const result = await helper(args);
          noteUrls(result);
          return { jsonrpc: '2.0', id, result };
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
      if (!isReadTool(name) || writesDespiteGet(name, args)) {
        onCall?.({ tool: String(name), allowed: false });
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: INVALID_PARAMS,
            message: `Tool ${String(name)} is not available: the desktop agent can only read the workspace.`,
          },
        };
      }
      onCall?.({ tool: name, allowed: true });
      const response = capResult(await upstream(message));
      noteUrls(response?.result);
      return response;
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

  return { handle, roomName };
};

const HISTORY_ROUTE_BY_ROOM_TYPE: Record<string, string> = {
  c: 'channels.history',
  p: 'groups.history',
  d: 'im.history',
};

/** Reads the latest messages of a room from the REST API with a personal access token. */
export const createRestHistoryReader =
  ({
    workspaceUrl,
    userId,
    token,
    fetchImpl = fetch,
  }: {
    workspaceUrl: string;
    userId: string;
    token: string;
    fetchImpl?: typeof fetch;
  }): RestHistoryReader =>
  async (roomType, roomId, count, window = {}) => {
    const route = roomType ? HISTORY_ROUTE_BY_ROOM_TYPE[roomType] : undefined;
    if (!route) return null;
    const url = new URL(`api/v1/${route}`, workspaceUrl.replace(/\/?$/, '/'));
    url.searchParams.set('roomId', roomId);
    url.searchParams.set('count', String(count));
    if (window.latest) url.searchParams.set('latest', window.latest);
    if (window.oldest) url.searchParams.set('oldest', window.oldest);
    // A redirect could carry the token to another host, so none is followed.
    const response = await fetchImpl(url, {
      headers: { 'x-user-id': userId, 'x-auth-token': token },
      redirect: 'error',
    });
    if (!response.ok) return null;
    const { messages } = (await response.json()) as { messages?: RawMessage[] };
    return messages ?? null;
  };

/** Sends JSON-RPC messages to a workspace's core MCP with a personal access token. */
export const createCoreMcpUpstream = ({
  workspaceUrl,
  userId,
  token,
  fetchImpl = fetch,
  onRejected,
}: {
  workspaceUrl: string;
  userId: string;
  token: string;
  fetchImpl?: typeof fetch;
  /** The workspace refused the token, with the text it answered. */
  onRejected?: (detail: string) => void;
}): Upstream => {
  const endpoint = new URL('api/v1/mcp', workspaceUrl.replace(/\/?$/, '/'))
    .href;
  return async (message) => {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json, text/event-stream',
        'x-user-id': userId,
        'x-auth-token': token,
      },
      body: JSON.stringify(message),
      // A redirect could carry the token to another host, so none is followed.
      redirect: 'error',
    });
    const text = await response.text();
    if (response.status === 401 || response.status === 403) {
      onRejected?.(`HTTP ${response.status} ${text}`.trim());
    }
    if (response.status === 202 || !text) return null;
    // The server answers with plain JSON or with one SSE `data:` event.
    const json = text.trimStart().startsWith('{')
      ? text
      : text.split('data:').pop() ?? '';
    return JSON.parse(json) as JsonRpcResponse;
  };
};

export type GateServer = {
  url: string;
  token: string;
  close: () => Promise<void>;
};

/** Serves a gate on localhost; only a caller with the session token gets through. */
export const startGateServer = async (
  gate: Pick<Gate, 'handle'>
): Promise<GateServer> => {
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
          id: message.id ?? null,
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
