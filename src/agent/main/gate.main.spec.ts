import type {
  JsonRpcRequest,
  JsonRpcResponse,
  McpTool,
  Upstream,
} from './gate';
import {
  MAX_RESULT_CHARS,
  checkMcpAccess,
  collectPeople,
  collectUrls,
  compactMessage,
  createCoreMcpUpstream,
  createRestHistoryReader,
  createGate,
  isReadTool,
  mcpRefusal,
  startGateServer,
  TURN_READ_BUDGET,
} from './gate';
import { KNOWN_TOOL_SCHEMAS } from './toolSchemas';

const WORKSPACE = 'https://chat.example.com';

const textResult = (id: JsonRpcRequest['id'], value: unknown) => ({
  jsonrpc: '2.0' as const,
  id: id ?? null,
  result: { content: [{ type: 'text', text: JSON.stringify(value) }] },
});

const message = (id: string, ts: string, extra: object = {}) => ({
  _id: id,
  ts,
  msg: `text ${id}`,
  u: { username: 'alice' },
  ...extra,
});

// A fake core MCP: answers a few read tools, lists `listed` too, and records every call it receives.
const fakeCore = (
  overrides: Record<string, (args: any) => unknown> = {},
  listed: McpTool[] = []
) => {
  const calls: { name: string; args: any }[] = [];
  const tools: Record<string, (args: any) => unknown> = {
    get_rooms_info: (args) => ({
      room: { _id: 'RID', name: args.roomName ?? 'general', t: 'c' },
    }),
    get_chat_getMessage: (args) => ({
      message: message(args.msgId, '2026-11-20T10:00:00.000Z'),
    }),
    get_chat_getThreadMessages: () => ({
      messages: [message('r1', '2026-11-20T10:01:00.000Z', { tmid: 'T1' })],
    }),
    ...overrides,
  };
  const upstream: Upstream = jest.fn(
    async (request: JsonRpcRequest): Promise<JsonRpcResponse | null> => {
      if (request.method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id: request.id ?? null,
          result: {
            tools: [
              { name: 'get_chat_getMessage', inputSchema: { type: 'object' } },
              {
                name: 'post_chat_sendMessage',
                inputSchema: { type: 'object' },
              },
              { name: 'delete_chat_delete', inputSchema: { type: 'object' } },
              ...listed,
            ],
          },
        };
      }
      if (request.method === 'tools/call') {
        const name = request.params?.name as string;
        const args = request.params?.arguments;
        calls.push({ name, args });
        const tool = tools[name];
        if (!tool) {
          return {
            jsonrpc: '2.0',
            id: request.id ?? null,
            error: { code: -1, message: 'unknown' },
          };
        }
        return textResult(request.id, tool(args));
      }
      return null;
    }
  );
  return { upstream, calls };
};

const call = (name: string, args: object = {}): JsonRpcRequest => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
});

const payload = (response: JsonRpcResponse | null) =>
  JSON.parse(
    (response?.result as { content: { text: string }[] }).content[0].text
  );

describe('createGate', () => {
  it('lists only read tools plus the helper tools', async () => {
    const { upstream } = fakeCore();
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });

    const names = (response?.result as { tools: { name: string }[] }).tools.map(
      (tool) => tool.name
    );
    expect(names).toEqual([
      'open_url',
      'recent_messages',
      'get_chat_getMessage',
    ]);
  });

  it('marks each tool to load with its schema, also behind the tool search of Claude Code', async () => {
    const { upstream } = fakeCore({}, [
      {
        name: 'get_rooms_info',
        inputSchema: { type: 'object' },
        _meta: { 'example.org/kept': 1 },
      },
    ]);
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      localTools: {
        tools: [{ name: 'list_todos', inputSchema: { type: 'object' } }],
        call: jest.fn(),
      },
    });

    const response = await gate.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });

    const alwaysLoad = { 'anthropic/alwaysLoad': true };
    expect(
      (response?.result as { tools: McpTool[] }).tools.map(
        ({ name, _meta }) => [name, _meta]
      )
    ).toEqual([
      ['open_url', alwaysLoad],
      ['recent_messages', alwaysLoad],
      ['list_todos', alwaysLoad],
      ['get_chat_getMessage', alwaysLoad],
      ['get_rooms_info', { 'example.org/kept': 1, ...alwaysLoad }],
    ]);
  });

  it('offers local tools and runs them without the workspace or the reading budget', async () => {
    const { upstream, calls } = fakeCore();
    const localCall = jest.fn(async () => ({
      content: [{ type: 'text', text: 'x'.repeat(TURN_READ_BUDGET + 10) }],
    }));
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      localTools: {
        tools: [{ name: 'list_todos', inputSchema: { type: 'object' } }],
        call: localCall,
      },
    });

    const listed = await gate.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    expect(
      (listed?.result as { tools: { name: string }[] }).tools.map(
        ({ name }) => name
      )
    ).toContain('list_todos');

    const first = await gate.handle(call('list_todos', { status: 'open' }));
    expect(localCall).toHaveBeenCalledWith('list_todos', { status: 'open' });
    expect(calls).toEqual([]);
    // Not cut, and the next workspace read still has the whole budget.
    expect(
      (first?.result as { content: { text: string }[] }).content
    ).toHaveLength(1);
    const read = await gate.handle(
      call('get_chat_getMessage', { msgId: 'm1' })
    );
    expect(JSON.stringify(read?.result)).toContain(`characters left`);
    expect(read?.error).toBeUndefined();
  });

  it.each(['post_chat_sendMessage', 'delete_chat_delete', 'getx', undefined])(
    'refuses %s without contacting the workspace',
    async (name) => {
      const { upstream, calls } = fakeCore();
      const onCall = jest.fn();
      const gate = createGate({ upstream, workspaceUrl: WORKSPACE, onCall });

      const response = await gate.handle({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name, arguments: { message: { rid: 'x', msg: 'x' } } },
      });

      expect(response?.error?.message).toMatch(/can only read/);
      expect(calls).toEqual([]);
      expect(onCall).toHaveBeenCalledWith({
        tool: String(name),
        allowed: false,
      });
    }
  );

  // The workspace's room read of a DM that already exists.
  const dmRoom = (args: { roomId?: string }) => ({
    room: { _id: args.roomId, t: args.roomId === 'RID' ? 'd' : 'c' },
  });

  // The refusal tells the agent to retry with the room id, not that DMs are out of reach.
  const NEEDS_DM_ROOM_ID =
    /needs the roomId \(rid\) of an existing direct message/;

  it('refuses a read that would create a DM from a username', async () => {
    const { upstream, calls } = fakeCore({ get_rooms_info: dmRoom });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const refused = await gate.handle(
      call('get_dm_messages', { username: 'bob' })
    );
    // The im.* routes are aliases of the dm.* routes.
    const refusedAlias = await gate.handle(
      call('get_im_messages', { username: 'bob' })
    );
    await gate.handle(call('get_dm_messages', { roomId: 'RID' }));

    expect(refused?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(refusedAlias?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(calls).toEqual([
      { name: 'get_rooms_info', args: { roomId: 'RID' } },
      { name: 'get_dm_messages', args: { roomId: 'RID' } },
    ]);
  });

  it('refuses a DM read whose roomId is not a DM room, since the route would take it as a user', async () => {
    const { upstream, calls } = fakeCore({
      get_rooms_info: (args) =>
        args.roomId === 'RID'
          ? dmRoom(args)
          : { success: false, error: 'error-room-not-found' },
      get_dm_history: () => ({ messages: [] }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const byName = await gate.handle(
      call('get_dm_history', { roomId: 'alice' })
    );
    const noRoom = await gate.handle(call('get_im_counters', {}));
    const real = await gate.handle(call('get_dm_history', { roomId: 'RID' }));
    // The room read is not repeated for a room already shown to be a DM.
    await gate.handle(call('get_im_history', { roomId: 'RID' }));

    expect(byName?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(noRoom?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(real?.error).toBeUndefined();
    expect(calls.map(({ name }) => name)).toEqual([
      'get_rooms_info',
      'get_rooms_info',
      'get_dm_history',
      'get_im_history',
    ]);
    expect(calls[0].args).toEqual({ roomId: 'alice' });
  });

  it('refuses a DM read of a channel id', async () => {
    const { upstream, calls } = fakeCore();
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const refused = await gate.handle(
      call('get_dm_messages', { roomId: 'RID' })
    );

    expect(refused?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(calls.map(({ name }) => name)).toEqual(['get_rooms_info']);
  });

  it('asks to try again when the room of a DM read could not be checked', async () => {
    const { upstream, calls } = fakeCore({
      get_rooms_info: () => {
        throw new Error('the workspace is restarting');
      },
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const refused = await gate.handle(
      call('get_dm_messages', { roomId: 'RID' })
    );

    expect(refused?.error?.message).toMatch(
      /room RID could not be checked as a direct message .*Try again/
    );
    expect(refused?.error?.message).not.toMatch(/can only read/);
    expect(calls.map(({ name }) => name)).toEqual(['get_rooms_info']);
  });

  it('reads the DM messages of others by room id without the room check', async () => {
    // The workspace answers 403 to a room read of a DM the caller is not in.
    const { upstream, calls } = fakeCore({
      get_rooms_info: () => {
        throw new Error('forbidden');
      },
      get_dm_messages_others: () => ({ messages: [] }),
      get_im_messages_others: () => ({ messages: [] }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const dm = await gate.handle(
      call('get_dm_messages_others', { roomId: 'RID' })
    );
    const im = await gate.handle(
      call('get_im_messages_others', { roomId: 'RID' })
    );

    expect(dm?.error).toBeUndefined();
    expect(im?.error).toBeUndefined();
    expect(calls.map(({ name }) => name)).toEqual([
      'get_dm_messages_others',
      'get_im_messages_others',
    ]);
  });

  it('refuses a split DM read tool that would create a DM from a username', async () => {
    const { upstream, calls } = fakeCore({ get_rooms_info: dmRoom });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    // The server splits a route with several argument sets into `_by_<keys>` tools.
    for (const name of [
      'get_dm_messages_by_username',
      'get_dm_files_by_username',
      'get_im_members_by_username',
    ]) {
      // eslint-disable-next-line no-await-in-loop -- each call is checked alone
      const refused = await gate.handle(call(name, { username: 'bob' }));
      expect(refused?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    }
    await gate.handle(call('get_dm_messages_by_roomId', { roomId: 'RID' }));

    expect(calls).toEqual([
      { name: 'get_rooms_info', args: { roomId: 'RID' } },
      { name: 'get_dm_messages_by_roomId', args: { roomId: 'RID' } },
    ]);
  });

  it('checks a DM read with the room read that the workspace splits by argument', async () => {
    const { upstream, calls } = fakeCore(
      {
        get_rooms_info: () => {
          throw new Error('unknown tool');
        },
        get_rooms_info_by_roomId: dmRoom,
        get_dm_messages_by_roomId: () => ({ messages: [] }),
      },
      [
        {
          name: 'get_rooms_info_by_roomId',
          inputSchema: { type: 'object', properties: { roomId: {} } },
        },
        {
          name: 'get_rooms_info_by_roomName',
          inputSchema: { type: 'object', properties: { roomName: {} } },
        },
      ]
    );
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    const read = await gate.handle(
      call('get_dm_messages_by_roomId', { roomId: 'RID' })
    );

    expect(read?.error).toBeUndefined();
    expect(calls).toEqual([
      { name: 'get_rooms_info_by_roomId', args: { roomId: 'RID' } },
      { name: 'get_dm_messages_by_roomId', args: { roomId: 'RID' } },
    ]);
  });

  it('lists the split DM reads by room id only, and still checks their room', async () => {
    const schema = (key: string) => ({
      type: 'object',
      properties: { [key]: { type: 'string' } },
      required: [key],
    });
    const { upstream, calls } = fakeCore({}, [
      { name: 'get_dm_messages_by_roomId', inputSchema: schema('roomId') },
      // The files split by room id keeps the shared, optional username.
      {
        name: 'get_dm_files_by_roomId',
        inputSchema: {
          type: 'object',
          properties: {
            roomId: { type: 'string' },
            username: { type: 'string' },
          },
          required: ['roomId'],
        },
      },
      { name: 'get_dm_messages_by_username', inputSchema: schema('username') },
      { name: 'get_im_members_by_roomId', inputSchema: schema('roomId') },
      { name: 'get_im_members_by_username', inputSchema: schema('username') },
    ]);
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const listed = await gate.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    const refused = await gate.handle(
      call('get_im_members_by_roomId', { roomId: 'RID' })
    );
    const notAnObject = await gate.handle({
      ...call('get_dm_messages_by_roomId'),
      params: { name: 'get_dm_messages_by_roomId', arguments: 'bob' },
    });

    expect(
      (listed?.result as { tools: { name: string }[] }).tools.map(
        ({ name }) => name
      )
    ).toEqual([
      'open_url',
      'recent_messages',
      'get_chat_getMessage',
      'get_dm_messages_by_roomId',
      'get_dm_files_by_roomId',
      'get_im_members_by_roomId',
    ]);
    // The fake workspace reads RID as a channel.
    expect(refused?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(notAnObject?.error?.message).toMatch(NEEDS_DM_ROOM_ID);
    expect(calls).toEqual([
      { name: 'get_rooms_info', args: { roomId: 'RID' } },
    ]);
  });

  it('refuses a batch and every method that is not a read', async () => {
    const upstream = jest.fn<ReturnType<Upstream>, Parameters<Upstream>>(
      async () => null
    );
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    const batch = [call('post_chat_sendMessage', { rid: 'RID', msg: 'hi' })];

    const refusedBatch = await gate.handle(batch as unknown as JsonRpcRequest);
    const refusedMethod = await gate.handle({
      jsonrpc: '2.0',
      id: 7,
      method: 'resources/subscribe',
      params: { uri: 'x' },
    });
    await gate.handle({ jsonrpc: '2.0', id: 8, method: 'ping' });

    expect(refusedBatch?.error?.code).toBe(-32600);
    expect(refusedMethod?.error?.message).toMatch(/can only read/);
    expect(upstream.mock.calls.map(([request]) => request.method)).toEqual([
      'ping',
    ]);
  });

  it('forwards a read tool unchanged', async () => {
    const { upstream, calls } = fakeCore();
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('get_chat_getMessage', { msgId: 'M1' })
    );

    expect(calls).toEqual([
      { name: 'get_chat_getMessage', args: { msgId: 'M1' } },
    ]);
    expect(payload(response).message._id).toBe('M1');
  });

  // A workspace MCP that lists one read tool with the given input schema and records each call.
  const schemaCore = (inputSchema: Record<string, unknown>) => {
    const received: JsonRpcRequest[] = [];
    const upstream: Upstream = jest.fn(
      async (request: JsonRpcRequest): Promise<JsonRpcResponse | null> => {
        if (request.method === 'tools/list') {
          return {
            jsonrpc: '2.0',
            id: request.id ?? null,
            result: {
              tools: [{ name: 'get_subscriptions_get', inputSchema }],
            },
          };
        }
        received.push(request);
        return textResult(request.id, { update: [] });
      }
    );
    return { upstream, received };
  };

  it('drops the arguments that a read tool schema does not declare', async () => {
    const { upstream, received } = schemaCore({
      type: 'object',
      properties: { updatedSince: { type: 'string' } },
      additionalProperties: false,
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    await gate.handle(
      call('get_subscriptions_get', { count: 5, updatedSince: '2026-11-01' })
    );

    expect(received[0].params?.arguments).toEqual({
      updatedSince: '2026-11-01',
    });
  });

  it('passes the arguments unchanged when the tool schema is not known', async () => {
    const { upstream, received } = schemaCore({
      type: 'object',
      properties: {},
      additionalProperties: false,
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    await gate.handle(call('get_subscriptions_get', { count: 5 }));

    expect(received[0].params?.arguments).toEqual({ count: 5 });
  });

  it('passes the arguments unchanged when the tool schema does not close the object', async () => {
    const { upstream, received } = schemaCore({
      type: 'object',
      properties: { updatedSince: { type: 'string' } },
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    await gate.handle(call('get_subscriptions_get', { count: 5 }));

    expect(received[0].params?.arguments).toEqual({ count: 5 });
  });

  it('adds a permalink to each message in a core read result', async () => {
    const { upstream, calls } = fakeCore({
      get_rooms_info: () => ({ room: { _id: 'GRP', name: 'team', t: 'p' } }),
      get_chat_search: () => ({
        messages: [
          message('m1', '2026-11-20T10:00:00.000Z', { rid: 'GRP' }),
          message('m2', '2026-11-20T10:01:00.000Z', {
            rid: 'GRP',
            tmid: 'm1',
          }),
        ],
        subscription: { _id: 'S1', rid: 'GRP', u: { _id: 'U1' } },
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('get_chat_search', { roomId: 'GRP', searchText: 'release' })
    );

    const { messages, subscription } = payload(response);
    expect(messages.map((m: { link: string }) => m.link)).toEqual([
      `${WORKSPACE}/group/team?msg=m1`,
      `${WORKSPACE}/group/team/thread/m1?msg=m2`,
    ]);
    expect(subscription.link).toBeUndefined();
    // One room read serves every message of that room.
    expect(calls.map((c) => c.name)).toEqual([
      'get_chat_search',
      'get_rooms_info',
    ]);
  });

  it('gives the agent each message of a core read result in its compact form', async () => {
    const { upstream } = fakeCore({
      get_rooms_info: () => ({ room: { _id: 'GRP', name: 'team', t: 'p' } }),
      get_chat_getMentionedMessages: () => ({
        messages: [
          message('m1', '2026-11-20T10:00:00.000Z', {
            rid: 'GRP',
            u: { _id: 'U1', username: 'bob', name: 'Bob Stone' },
            md: [
              {
                type: 'PARAGRAPH',
                value: [{ type: 'PLAIN_TEXT', value: 'x'.repeat(2000) }],
              },
            ],
            mentions: [{ _id: 'U2', username: 'carol', name: 'Carol' }],
            urls: [],
            _updatedAt: '2026-11-20T10:00:00.000Z',
          }),
        ],
        total: 1,
      }),
    });
    const seen: { username: string; name?: string }[] = [];
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      onSeenPeople: (people) => seen.push(...people),
    });

    const response = await gate.handle(
      call('get_chat_getMentionedMessages', { roomId: 'GRP' })
    );

    expect(payload(response)).toEqual({
      messages: [
        {
          id: 'm1',
          ts: '2026-11-20T10:00:00.000Z',
          user: 'bob',
          text: 'text m1',
          link: `${WORKSPACE}/group/team?msg=m1`,
          roomId: 'GRP',
        },
      ],
      total: 1,
    });
    // The people of the full objects still reach the mention list.
    expect(seen).toEqual(
      expect.arrayContaining([
        { username: 'bob', name: 'Bob Stone' },
        { username: 'carol', name: 'Carol' },
      ])
    );
  });

  it('names the rooms whose messages a turn read, the most read first', async () => {
    const at = '2026-11-20T10:00:00.000Z';
    const { upstream } = fakeCore({
      get_chat_search: () => ({
        messages: ['m1', 'm2', 'm1'].map((id) =>
          message(id, at, { rid: 'TALK' })
        ),
        rooms: [{ _id: 'TALK', t: 'p', name: 'x7Yz', fname: 'Release talk' }],
      }),
      get_chat_getMessage: () => ({
        message: message('m3', at, { rid: 'DM' }),
      }),
      get_rooms_info: () => ({ room: { _id: 'DM', t: 'd', name: 'ignored' } }),
      get_channels_list_joined: () => ({
        channels: [
          {
            _id: 'A',
            t: 'c',
            name: 'listed-only',
            lastMessage: message('m4', at, { rid: 'A' }),
          },
        ],
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await gate.handle(call('get_chat_getMessage', { msgId: 'm3' }));
    await gate.handle(call('get_chat_search', { searchText: 'x' }));
    await gate.handle(call('get_channels_list_joined'));

    expect(gate.sources()).toEqual([
      {
        rid: 'TALK',
        link: `${WORKSPACE}/group/x7Yz`,
        name: 'Release talk',
        messages: 2,
      },
      {
        rid: 'DM',
        link: `${WORKSPACE}/direct/DM?msg=m3`,
        name: undefined,
        messages: 1,
      },
    ]);
    gate.startTurn();
    expect(gate.sources()).toEqual([]);
  });

  it('links messages of rooms in the same result without reading each room', async () => {
    const lastMessage = (rid: string) =>
      message(`last-${rid}`, '2026-11-20T10:00:00.000Z', { rid });
    const { upstream, calls } = fakeCore({
      get_channels_list_joined: () => ({
        channels: ['A', 'B', 'C', 'D'].map((id) => ({
          _id: id,
          t: 'c',
          name: `room-${id}`,
          lastMessage: lastMessage(id),
        })),
      }),
      get_chat_search: () => ({
        messages: ['X', 'Y', 'Z'].map((rid) => lastMessage(rid)),
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const joined = payload(await gate.handle(call('get_channels_list_joined')));
    expect(joined.channels[3].lastMessage.link).toBe(
      `${WORKSPACE}/channel/room-D?msg=last-D`
    );
    expect(calls.map((c) => c.name)).toEqual(['get_channels_list_joined']);

    // Unknown rooms cost a read each, so only the first two get one.
    const search = payload(
      await gate.handle(call('get_chat_search', { searchText: 'x' }))
    );
    expect(
      search.messages.map((m: { link?: string }) => Boolean(m.link))
    ).toEqual([true, true, false]);
    expect(calls.filter((c) => c.name === 'get_rooms_info')).toHaveLength(2);
  });

  it('cuts a read result too large for the conversation and says how to narrow it', async () => {
    const big = 'x'.repeat(MAX_RESULT_CHARS + 500);
    const { upstream } = fakeCore({ get_chat_search: () => ({ big }) });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('get_chat_search', { roomId: 'RID', searchText: 'release' })
    );

    const [text, note] = (response?.result as { content: { text: string }[] })
      .content;
    expect(text.text).toHaveLength(MAX_RESULT_CHARS);
    expect(note.text).toContain(
      `returned ${JSON.stringify({ big }).length} characters`
    );
    expect(note.text).toContain('narrower query');

    const small = await gate.handle(
      call('get_chat_getMessage', { msgId: 'M1' })
    );
    // A result under the limit passes unchanged, with the budget left after it.
    const [whole, budget] = (small?.result as { content: { text: string }[] })
      .content;
    expect(JSON.parse(whole.text).message._id).toBe('M1');
    expect(budget.text).toContain('Reading budget of this turn');
  });

  it('loads the newest messages that fit, and says that older ones are left out', async () => {
    const long = 'x'.repeat(MAX_RESULT_CHARS / 4);
    const { upstream } = fakeCore({
      get_channels_history: () => ({
        messages: ['m5', 'm4', 'm3', 'm2', 'm1'].map((id, index) =>
          message(id, `2026-11-20T10:0${5 - index}:00.000Z`, { msg: long })
        ),
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('recent_messages', { roomId: 'RID' })
    );

    const result = response?.result as {
      content: { text: string }[];
      isError?: boolean;
    };
    // The user sees a partly loaded read as a finished call, not as a failure.
    expect(result.isError).toBeUndefined();
    const loaded = JSON.parse(result.content[0].text).messages.map(
      ({ id }: { id: string }) => id
    );
    expect(loaded).toEqual(['m3', 'm4', 'm5']);
    expect(result.content[1].text).toMatch(
      /^\[Partly loaded: this read returned 5 items in \d+ characters, more than the 40000 characters that one result can show\. Only the newest 3 items are loaded\./
    );
  });

  it('opens an old message of a busy room with the messages right after it', async () => {
    const start = Date.parse('2026-11-20T10:00:00.000Z');
    const room = Array.from({ length: 20_000 }, (_, index) =>
      message(
        `a${index + 1}`,
        new Date(start + (index + 1) * 60_000).toISOString()
      )
    );
    const { upstream, calls } = fakeCore({
      get_channels_history: ({ oldest, latest, count }) => ({
        messages: oldest
          ? room
              .filter(({ ts }) => !latest || String(ts) < String(latest))
              .slice(-Number(count))
              .reverse()
          : [],
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('open_url', { url: `${WORKSPACE}/channel/general?msg=M1` })
    );

    expect(
      payload(response).around.after.map(({ id }: { id: string }) => id)
    ).toEqual(['a1', 'a2', 'a3', 'a4', 'a5']);
    expect(calls.length).toBeLessThan(13);
  });

  it('opens a message permalink with the messages around it', async () => {
    const { upstream, calls } = fakeCore({
      get_channels_history: (args) =>
        args.latest
          ? {
              messages: [
                message('b2', '2026-11-20T09:59:00.000Z'),
                message('reply', '2026-11-20T09:59:30.000Z', { tmid: 'X' }),
                message('shown', '2026-11-20T09:58:30.000Z', {
                  tmid: 'X',
                  tshow: true,
                }),
                message('b1', '2026-11-20T09:58:00.000Z'),
              ],
            }
          : {
              messages: [
                message('a2', '2026-11-20T10:02:00.000Z'),
                message('a1', '2026-11-20T10:01:00.000Z'),
              ],
            },
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('open_url', { url: `${WORKSPACE}/channel/general?msg=M1` })
    );

    const history = calls.filter((c) => c.name === 'get_channels_history');
    expect(history.map((c) => c.args)).toEqual([
      {
        roomId: 'RID',
        count: 50,
        showThreadMessages: 'false',
        latest: '2026-11-20T10:00:00.000Z',
      },
      {
        roomId: 'RID',
        count: 50,
        showThreadMessages: 'false',
        oldest: '2026-11-20T10:00:00.000Z',
      },
    ]);
    const { room, message: target, around } = payload(response);
    expect(room).toEqual({ id: 'RID', name: 'general', type: 'c' });
    expect(target).toEqual({
      id: 'M1',
      ts: '2026-11-20T10:00:00.000Z',
      user: 'alice',
      text: 'text M1',
      link: `${WORKSPACE}/channel/general?msg=M1`,
    });
    const ids = (list: { id: string }[]) => list.map((m) => m.id);
    expect(ids(around.before)).toEqual(['b1', 'shown', 'b2']);
    expect(ids(around.after)).toEqual(['a1', 'a2']);
  });

  it('says the messages around a permalink are unavailable when every history read fails', async () => {
    // The fake core has no history tool, and the REST read is refused.
    const { upstream } = fakeCore();
    const readHistoryOverRest = jest.fn(async () => null);
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      readHistoryOverRest,
    });

    const response = await gate.handle(
      call('open_url', { url: `${WORKSPACE}/channel/general?msg=M1` })
    );

    expect(readHistoryOverRest).toHaveBeenCalledTimes(2);
    const { message: target, around } = payload(response);
    expect(target.id).toBe('M1');
    expect(around).toEqual({
      unavailable: 'The messages around this one did not load: unknown',
    });
  });

  it('opens the whole thread for a permalink to a reply', async () => {
    const { upstream } = fakeCore({
      get_chat_getMessage: ({ msgId }) => ({
        message: message(String(msgId), '2026-11-20T10:00:00.000Z', {
          ...(msgId === 'M1' && { tmid: 'T1' }),
        }),
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('open_url', { url: `${WORKSPACE}/channel/general?msg=M1` })
    );

    const { thread, around } = payload(response);
    expect(thread.parent.id).toBe('T1');
    expect(around).toBeUndefined();
  });

  it('opens a thread link with its parent and replies', async () => {
    const { upstream } = fakeCore();
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('open_url', { url: `${WORKSPACE}/group/team/thread/T1` })
    );

    const { thread } = payload(response);
    expect(thread.parent.id).toBe('T1');
    expect(thread.replies).toEqual([
      expect.objectContaining({
        id: 'r1',
        threadId: 'T1',
        link: `${WORKSPACE}/channel/team/thread/T1?msg=r1`,
      }),
    ]);
  });

  it('refuses a link from another server', async () => {
    const { upstream, calls } = fakeCore();
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('open_url', { url: 'https://evil.example.com/channel/general' })
    );

    expect(response?.result).toMatchObject({ isError: true });
    expect(calls).toEqual([]);
  });

  describe('images', () => {
    // The attachment of an uploaded image in Rocket.Chat 8.x, and a link preview of another host.
    const withImages = () =>
      fakeCore({
        get_chat_getMessage: (args) => ({
          message: message(args.msgId, '2026-11-20T10:00:00.000Z', {
            attachments: [
              {
                title: 'shot.png',
                title_link: '/file-upload/ORIGINAL/shot.png',
                image_url: '/file-upload/THUMB/shot.png',
                image_type: 'image/png',
              },
              { title: 'Preview', image_url: 'https://cdn.example.org/x.png' },
            ],
          }),
        }),
      });

    it('lists the original of each uploaded image of a message', async () => {
      const { upstream } = withImages();
      const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

      const response = await gate.handle(
        call('open_url', { url: `${WORKSPACE}/channel/general?msg=M1` })
      );

      expect(payload(response).message.images).toEqual([
        `${WORKSPACE}/file-upload/ORIGINAL/shot.png`,
      ]);
    });

    it('offers read_image only when the session can load images', async () => {
      const { upstream } = fakeCore();
      const gate = createGate({
        upstream,
        workspaceUrl: WORKSPACE,
        readImage: jest.fn(),
      });

      const response = await gate.handle({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });

      expect(
        (response?.result as { tools: { name: string }[] }).tools.map(
          ({ name }) => name
        )
      ).toContain('read_image');
    });

    it('gives the agent every part of an uploaded image', async () => {
      const { upstream } = fakeCore();
      const readImage = jest.fn(async () => [
        { data: 'AAA', mimeType: 'image/png' },
        { data: 'BBB', mimeType: 'image/png' },
      ]);
      const gate = createGate({ upstream, workspaceUrl: WORKSPACE, readImage });

      const response = await gate.handle(
        call('read_image', { url: '/file-upload/ORIGINAL/shot.png' })
      );

      expect(readImage).toHaveBeenCalledWith(
        `${WORKSPACE}/file-upload/ORIGINAL/shot.png`
      );
      expect(response?.result).toEqual({
        content: [
          {
            type: 'text',
            text: `The image at ${WORKSPACE}/file-upload/ORIGINAL/shot.png, in 2 overlapping parts, from the start:`,
          },
          { type: 'image', data: 'AAA', mimeType: 'image/png' },
          { type: 'image', data: 'BBB', mimeType: 'image/png' },
          {
            type: 'text',
            text: expect.stringMatching(/^\[Reading budget of this turn: /),
          },
        ],
      });
    });

    it('links and reads uploaded images of a workspace served under a sub-path', async () => {
      const subPath = 'https://host.example.com/chat/';
      const original =
        'https://host.example.com/chat/file-upload/ORIGINAL/shot.png';
      const { upstream } = fakeCore();
      const readImage = jest.fn(async () => [
        { data: 'AAA', mimeType: 'image/png' },
      ]);
      const gate = createGate({ upstream, workspaceUrl: subPath, readImage });

      const { images } = compactMessage(
        message('M1', '2026-11-20T10:00:00.000Z', {
          attachments: [
            {
              title_link: '/file-upload/ORIGINAL/shot.png',
              image_type: 'image/png',
            },
            { image_url: '/chat/file-upload/THUMB/other.png' },
          ],
        }),
        undefined,
        subPath
      );
      const read = await gate.handle(
        call('read_image', { url: '/file-upload/ORIGINAL/shot.png' })
      );

      expect(images).toEqual([
        original,
        'https://host.example.com/chat/file-upload/THUMB/other.png',
      ]);
      expect(collectUrls('"/file-upload/ORIGINAL/shot.png"', subPath)).toEqual([
        original,
      ]);
      expect(read?.result).not.toMatchObject({ isError: true });
      expect(readImage).toHaveBeenCalledWith(original);
    });

    it.each([
      'https://cdn.example.org/file-upload/x.png',
      `${WORKSPACE}/api/v1/me`,
      `${WORKSPACE}/file-upload/../api/v1/me`,
      `${WORKSPACE}/avatar/alice`,
    ])('loads nothing for %s', async (url) => {
      const { upstream } = fakeCore();
      const readImage = jest.fn();
      const gate = createGate({ upstream, workspaceUrl: WORKSPACE, readImage });

      const response = await gate.handle(call('read_image', { url }));

      expect(response?.result).toMatchObject({ isError: true });
      expect(readImage).not.toHaveBeenCalled();
    });
  });

  describe('a read that the workspace refuses with no reason', () => {
    // Rocket.Chat 8.x answers chat.getMessage for an unknown ID with a bare {"success":false}.
    const refusing = (): Upstream => async (request) => {
      if (request.params?.name === 'get_rooms_info') {
        return textResult(request.id, { room: { _id: 'RID', t: 'd' } });
      }
      return {
        jsonrpc: '2.0',
        id: request.id ?? null,
        result: {
          content: [{ type: 'text', text: '{"success":false}' }],
          isError: true,
        },
      };
    };
    const errorText = (response: JsonRpcResponse | null) =>
      (response?.result as { content: { text: string }[] }).content[0].text;

    it.each([
      ['open_url', { url: `${WORKSPACE}/direct/RID?msg=FILE_ID` }],
      ['get_chat_getMessage', { msgId: 'FILE_ID' }],
    ])('says that %s found no message', async (tool, args) => {
      const gate = createGate({
        upstream: refusing(),
        workspaceUrl: WORKSPACE,
      });

      const response = await gate.handle(call(tool, args));

      expect(response?.result).toMatchObject({ isError: true });
      expect(errorText(response)).toMatch(/has no message with this ID/);
    });

    it('names the tool of another read', async () => {
      const gate = createGate({
        upstream: refusing(),
        workspaceUrl: WORKSPACE,
      });

      const response = await gate.handle(
        call('get_rooms_members', { roomId: 'RID' })
      );

      expect(errorText(response)).toBe(
        'The workspace refused get_rooms_members and gave no reason. Check the IDs in its arguments.'
      );
    });
  });

  it('reads a room through its history tool, oldest first, without thread replies', async () => {
    const messages = [
      message('m3', '2026-11-20T10:03:00.000Z'),
      message('reply', '2026-11-20T10:04:00.000Z', { tmid: 'm1' }),
      message('m2', '2026-11-20T10:02:00.000Z'),
      message('m1', '2026-11-20T10:01:00.000Z'),
    ];
    const { upstream, calls } = fakeCore({
      get_rooms_info: () => ({ room: { _id: 'RID', t: 'd', name: 'alice' } }),
      get_dm_history: () => ({ messages }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('recent_messages', { roomId: 'RID', count: 2 })
    );

    expect(payload(response).room).toEqual({ name: 'alice', type: 'd' });
    expect(payload(response).messages[0].link).toBe(
      `${WORKSPACE}/direct/RID?msg=m2`
    );
    expect(payload(response).messages.map((m: { id: string }) => m.id)).toEqual(
      ['m2', 'm3']
    );
    expect(calls.map((c) => c.name)).toEqual([
      'get_rooms_info',
      'get_dm_history',
    ]);
    expect(calls[1].args).toEqual({
      roomId: 'RID',
      count: 2,
      showThreadMessages: 'false',
    });
  });

  it('reads as many room messages as asked from a private room with busy threads', async () => {
    // Newest first, as groups.history answers: it returns thread replies unless the read says no.
    const history = [
      message('r2', '2026-11-20T10:05:00.000Z', { tmid: 'm1' }),
      message('r1', '2026-11-20T10:04:00.000Z', { tmid: 'm1' }),
      message('shown', '2026-11-20T10:03:00.000Z', { tmid: 'm1', tshow: true }),
      message('m1', '2026-11-20T10:01:00.000Z'),
    ];
    const { upstream } = fakeCore({
      get_rooms_info: () => ({ room: { _id: 'RID', t: 'p', name: 'team' } }),
      get_groups_history: ({ count, showThreadMessages }) => ({
        messages: history
          .filter(
            (item) =>
              showThreadMessages !== 'false' ||
              !('tmid' in item) ||
              'tshow' in item
          )
          .slice(0, count),
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('recent_messages', { roomId: 'RID', count: 2 })
    );

    expect(payload(response).messages.map((m: { id: string }) => m.id)).toEqual(
      ['m1', 'shown']
    );
  });

  it('reads history over REST when the server has no history tool for the room', async () => {
    const { upstream, calls } = fakeCore();
    const readHistoryOverRest = jest.fn(async () => [
      message('m1', '2026-11-20T10:01:00.000Z'),
    ]);
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      readHistoryOverRest,
    });

    const response = await gate.handle(
      call('recent_messages', { roomId: 'RID', count: 5 })
    );

    expect(readHistoryOverRest).toHaveBeenCalledWith('c', 'RID', 5, {});
    expect(calls.map((c) => c.name)).toEqual([
      'get_rooms_info',
      'get_channels_history',
    ]);
    expect(payload(response).messages).toHaveLength(1);
  });

  it('pages by last update when the server has no history tool for the room', async () => {
    const { upstream, calls } = fakeCore({
      get_chat_syncMessages: () => ({
        result: { updated: [message('m1', '2026-11-20T10:01:00.000Z')] },
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('recent_messages', { roomId: 'RID' })
    );

    expect(calls.map((c) => c.name)).toEqual([
      'get_rooms_info',
      'get_channels_history',
      'get_chat_syncMessages',
    ]);
    expect(calls[2].args).toMatchObject({
      roomId: 'RID',
      type: 'UPDATED',
      count: 100,
    });
    expect(payload(response).messages).toHaveLength(1);
  });
});

describe('createCoreMcpUpstream', () => {
  it('sends the token headers and reads an SSE answer', async () => {
    const fetchImpl = jest.fn(
      async () =>
        new Response(
          'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n'
        )
    );
    const upstream = createCoreMcpUpstream({
      workspaceUrl: `${WORKSPACE}/`,
      userId: 'U',
      token: 'T',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const response = await upstream({ jsonrpc: '2.0', id: 1, method: 'ping' });

    expect(response).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${WORKSPACE}/api/v1/mcp`);
    expect(init.headers).toMatchObject({
      authorization: 'Bearer T',
    });
    expect(init.redirect).toBe('error');
    // A workspace that does not answer must not hold the agent's turn.
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('reads the first SSE data line whole, with "data:" inside the message', async () => {
    const result = { content: [{ type: 'text', text: 'metadata: data:x' }] };
    const fetchImpl = async () =>
      new Response(
        `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result })}\n\n`
      );
    const upstream = createCoreMcpUpstream({
      workspaceUrl: WORKSPACE,
      userId: 'U',
      token: 'T',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(
      upstream({ jsonrpc: '2.0', id: 1, method: 'ping' })
    ).resolves.toEqual({ jsonrpc: '2.0', id: 1, result });
  });

  it('joins the data lines of one SSE event', async () => {
    const fetchImpl = async () =>
      new Response(
        'event: message\ndata: {"jsonrpc":"2.0",\ndata: "id":3,"result":{}}\n\n'
      );
    const upstream = createCoreMcpUpstream({
      workspaceUrl: WORKSPACE,
      userId: 'U',
      token: 'T',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(
      upstream({ jsonrpc: '2.0', id: 3, method: 'ping' })
    ).resolves.toEqual({ jsonrpc: '2.0', id: 3, result: {} });
  });

  it('takes the reply, not a notification sent before it on the stream', async () => {
    const fetchImpl = async () =>
      new Response(
        'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\n' +
          'event: message\ndata: {"jsonrpc":"2.0","id":7,"result":{"ok":true}}\n\n'
      );
    const upstream = createCoreMcpUpstream({
      workspaceUrl: WORKSPACE,
      userId: 'U',
      token: 'T',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await expect(
      upstream({ jsonrpc: '2.0', id: 7, method: 'tools/call' })
    ).resolves.toEqual({ jsonrpc: '2.0', id: 7, result: { ok: true } });
  });

  it('reports a token that the workspace refuses', async () => {
    // The reply of a real workspace to a revoked token.
    const body =
      '{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Invalid or expired credentials"}}';
    const onRejected = jest.fn();
    const upstream = createCoreMcpUpstream({
      workspaceUrl: WORKSPACE,
      userId: 'U',
      token: 'revoked',
      fetchImpl: (async () =>
        new Response(body, { status: 401 })) as unknown as typeof fetch,
      onRejected,
    });

    await upstream({ jsonrpc: '2.0', id: 1, method: 'initialize' });

    expect(onRejected).toHaveBeenCalledWith('token', `HTTP 401 ${body}`);
  });
});

describe('mcpRefusal', () => {
  it.each([
    // The answers of Rocket.Chat 8.8.0 to 9.0 on /api/v1/mcp.
    [401, '{"jsonrpc":"2.0","id":null,"error":{"code":-32001}}', 'token'],
    [
      403,
      '{"success":false,"error":"User does not have the permissions required for this action [error-unauthorized]","errorType":"error-forbidden"}',
      'access',
    ],
    // Rocket.Chat 9.1, for a user without access-mcp.
    [
      403,
      '{"success":false,"error":"User does not have the permissions required for this action","errorType":"error-forbidden"}',
      'access',
    ],
    [403, '<html>Forbidden by proxy</html>', 'token'],
    [
      404,
      '{"jsonrpc":"2.0","id":null,"error":{"code":-32601,"message":"MCP endpoint is disabled"}}',
      'mcpOff',
    ],
    // A workspace older than 8.8 has no such route.
    [404, '{"success":false,"error":"Not found"}', 'mcpOff'],
    [
      400,
      '{"success":false,"error":"This is an enterprise feature [error-action-not-allowed]"}',
      'mcpOff',
    ],
    [400, '{"jsonrpc":"2.0","error":{"code":-32600}}', null],
    [200, '{"jsonrpc":"2.0","id":0,"result":{}}', null],
  ])('reads HTTP %i %s as %s', (status, text, expected) => {
    expect(mcpRefusal(status, text)).toBe(expected);
  });
});

describe('checkMcpAccess', () => {
  const check = (fetchImpl: () => Promise<Response>) =>
    checkMcpAccess({
      workspaceUrl: WORKSPACE,
      userId: 'U',
      token: 'T',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

  it('names the refusal of the workspace', async () => {
    await expect(
      check(async () =>
        Response.json(
          {
            success: false,
            error:
              'User does not have the permissions required for this action',
          },
          { status: 403 }
        )
      )
    ).resolves.toBe('access');
  });

  it('lets the agent in when the workspace answers, or when it cannot be reached', async () => {
    await expect(
      check(async () => Response.json({ jsonrpc: '2.0', id: 0, result: {} }))
    ).resolves.toBeNull();
    await expect(
      check(async () => {
        throw new TypeError('fetch failed');
      })
    ).resolves.toBeNull();
  });
});

describe('createRestHistoryReader', () => {
  it('reads the history route of the room type with the token headers', async () => {
    const fetchImpl = jest.fn(
      async () => new Response(JSON.stringify({ messages: [{ _id: 'm1' }] }))
    );
    const read = createRestHistoryReader({
      workspaceUrl: WORKSPACE,
      userId: 'U',
      token: 'T',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(await read('p', 'RID', 20)).toEqual([{ _id: 'm1' }]);
    expect(await read('l', 'RID', 20)).toBeNull();
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      URL,
      RequestInit,
    ];
    expect(url.href).toBe(
      `${WORKSPACE}/api/v1/groups.history?roomId=RID&count=20&showThreadMessages=false`
    );
    expect(init.headers).toMatchObject({
      authorization: 'Bearer T',
    });
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);

    await read('c', 'RID', 10, { latest: '2026-11-20T10:00:00.000Z' });
    const [windowed] = fetchImpl.mock.calls[1] as unknown as [URL];
    expect(windowed.searchParams.get('latest')).toBe(
      '2026-11-20T10:00:00.000Z'
    );
  });
});

describe('turn read budget', () => {
  // A page of a room list with `count` rooms of about 1000 characters each.
  const rooms = (args: { count?: number }) => ({
    rooms: Array.from({ length: args.count ?? 30 }, (_, index) => ({
      _id: `R${index}`,
      description: 'x'.repeat(1_000),
    })),
    total: 100,
  });
  const text = (response: JsonRpcResponse | null) =>
    (response?.result as { content: { text: string }[] }).content
      .map((block) => block.text)
      .join('\n');
  const isError = (response: JsonRpcResponse | null) =>
    Boolean((response?.result as { isError?: boolean } | undefined)?.isError);
  const isLoaded = (response: JsonRpcResponse | null) =>
    !isError(response) && !text(response).startsWith('[Not loaded');
  const nextOffset = (answer: string) =>
    Number(/an offset of (\d+)/.exec(answer)?.[1]);
  const loadedRooms = (response: JsonRpcResponse | null) =>
    JSON.parse(text(response).split('\n')[0]).rooms as unknown[];
  const isPartial = (response: JsonRpcResponse | null) =>
    text(response).includes('[Partly loaded:');

  it('loads the part of a read that fits, and gives the offset of the rest', async () => {
    const { upstream } = fakeCore({ get_rooms_get: rooms });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    gate.startTurn();

    const first = await gate.handle(call('get_rooms_get'));
    expect(text(first)).toMatch(
      /\[Reading budget of this turn: \d+ of 300000 characters left\.\]$/
    );

    const answers: JsonRpcResponse[] = [];
    while (
      answers.length < 20 &&
      !isPartial(answers[answers.length - 1] ?? first)
    ) {
      // eslint-disable-next-line no-await-in-loop -- each read must see the reads before it
      answers.push((await gate.handle(call('get_rooms_get')))!);
    }
    const partial = answers[answers.length - 1];
    const report = text(partial);
    expect(report).toContain('[Partly loaded: this read returned 30 items in');
    expect(report).toContain('left in the reading budget of this turn');
    // The offset of the rest starts after the last loaded item.
    const count = loadedRooms(partial).length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(30);
    expect(nextOffset(report)).toBe(count);
  });

  it('loads only what fits when the first items are the largest, and continues the offset', async () => {
    const shrinking = (args: { count?: number }) => ({
      rooms: Array.from({ length: args.count ?? 60 }, (_, index) => ({
        _id: `R${index}`,
        description: 'x'.repeat(index < 30 ? 2_000 : 10),
      })),
    });
    const { upstream } = fakeCore({ get_rooms_get: shrinking });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(call('get_rooms_get', { offset: 10 }));

    const count = loadedRooms(response).length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(30);
    expect(nextOffset(text(response))).toBe(10 + count);
    expect(text(response).length).toBeLessThanOrEqual(MAX_RESULT_CHARS);
  });

  it('ends a turn whose budget is spent, and starts again on the next turn', async () => {
    const { upstream } = fakeCore({ get_rooms_get: rooms });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    gate.startTurn();

    let answer = '';
    for (
      let read = 0;
      read < 60 && !answer.includes('Answer with what you have read');
      read++
    ) {
      // eslint-disable-next-line no-await-in-loop -- each read must see the reads before it
      answer = text(await gate.handle(call('get_rooms_get')));
    }
    expect(answer).toMatch(/Not even one item fits|This turn already read/);
    expect(answer).toContain('Answer with what you have read');

    gate.startTurn();
    const next = await gate.handle(call('get_rooms_get'));
    expect(isLoaded(next)).toBe(true);
  });

  it('offers only the paging arguments that the tool declares', async () => {
    const upstream: Upstream = jest.fn(
      async (request: JsonRpcRequest): Promise<JsonRpcResponse | null> =>
        request.method === 'tools/list'
          ? {
              jsonrpc: '2.0',
              id: request.id ?? null,
              result: {
                tools: [
                  {
                    name: 'get_subscriptions_get',
                    inputSchema: {
                      type: 'object',
                      properties: { updatedSince: { type: 'string' } },
                    },
                  },
                ],
              },
            }
          : textResult(request.id, rooms({ count: 60 }))
    );
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    const report = text(await gate.handle(call('get_subscriptions_get')));

    expect(report).toContain('[Partly loaded: this read returned 60 items');
    expect(report).toContain(
      'For the rest, call the tool again with a narrower query or time.'
    );
    expect(report).not.toMatch(/count of|offset/);
  });

  it('shows the unread rooms first, without settings and room keys', async () => {
    const { upstream } = fakeCore({
      get_subscriptions_get: () => ({
        update: [
          { rid: 'old', t: 'c', unread: 0, _updatedAt: '2026-12-01' },
          { rid: 'new', t: 'c', unread: 0, _updatedAt: '2026-12-09' },
          { rid: 'muted', t: 'c', alert: true, hideUnreadStatus: true },
          { rid: 'channel', t: 'c', alert: true, E2EKey: 'a key' },
          { rid: 'thread', t: 'p', tunread: ['T1'], oldRoomKeys: ['a key'] },
          { rid: 'direct', t: 'd', alert: true, unread: 2 },
        ],
        remove: [],
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const answer = text(await gate.handle(call('get_subscriptions_get')));

    // The reading budget is on the next line.
    const { update } = JSON.parse(answer.split('\n')[0]);
    expect(update.map(({ rid }: { rid: string }) => rid)).toEqual([
      'direct',
      'thread',
      'channel',
      'new',
      'old',
      'muted',
    ]);
    expect(update[0]).toEqual({
      rid: 'direct',
      t: 'd',
      alert: true,
      unread: 2,
    });
    expect(answer).not.toContain('a key');
  });

  it('offers no offset for a tool that declares no arguments and does not page', async () => {
    // The workspace declares no arguments for subscriptions.get, and refuses an offset.
    const subscriptions = {
      update: Array.from({ length: 60 }, (_, index) => ({
        rid: `R${index}`,
        name: 'x'.repeat(1_000),
      })),
      remove: [],
    };
    const upstream: Upstream = jest.fn(
      async (request: JsonRpcRequest): Promise<JsonRpcResponse | null> =>
        request.method === 'tools/list'
          ? {
              jsonrpc: '2.0',
              id: request.id ?? null,
              result: {
                tools: [
                  {
                    name: 'get_subscriptions_get',
                    inputSchema: { type: 'object' },
                  },
                ],
              },
            }
          : textResult(request.id, subscriptions)
    );
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    const report = text(await gate.handle(call('get_subscriptions_get')));

    expect(report).toContain('[Partly loaded: this read returned 60 items');
    expect(report).toContain(
      'For the rest, call the tool again with a narrower query or time.'
    );
    expect(report).not.toMatch(/offset/);
  });

  it('reads no more than the context can still take, by the last usage report', async () => {
    const { upstream } = fakeCore({ get_rooms_get: rooms });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    gate.startTurn();
    // 80% of 200000 tokens is 160000; 150000 are used, so 10000 tokens (30000 characters) stay.
    gate.noteContext(150_000, 200_000);

    const first = await gate.handle(call('get_rooms_get', { count: 20 }));
    expect(isLoaded(first)).toBe(true);
    const second = await gate.handle(call('get_rooms_get', { count: 20 }));
    expect(text(second)).toContain("that the model's context can still take");
    expect(loadedRooms(second).length).toBeLessThan(20);

    // A compaction frees the context, and the next report says so.
    gate.noteContext(10_000, 200_000);
    const after = await gate.handle(call('get_rooms_get', { count: 20 }));
    expect(isLoaded(after)).toBe(true);
  });

  it('counts the whole read in the note when the budget left is under one result', async () => {
    const { upstream } = fakeCore({ get_rooms_get: rooms });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    gate.startTurn();
    // 30000 characters stay, less than the 40000 of one result.
    gate.noteContext(150_000, 200_000);

    const response = await gate.handle(call('get_rooms_get', { count: 100 }));

    expect(text(response)).toContain(
      '[Partly loaded: this read returned 100 items in'
    );
    expect(text(response)).toContain("that the model's context can still take");
    expect(nextOffset(text(response))).toBe(loadedRooms(response).length);
  });

  it('points a long thread of open_url to the thread tool for the other replies', async () => {
    const { upstream } = fakeCore({
      get_chat_getMessage: (args) => ({
        message: message(args.msgId, '2026-11-20T10:00:00.000Z', {
          tcount: 250,
        }),
      }),
      get_chat_getThreadMessages: () => ({
        messages: Array.from({ length: 100 }, (_, index) =>
          message(`r${index}`, '2026-11-20T10:01:00.000Z', {
            tmid: 'T1',
            msg: 'x'.repeat(1_000),
          })
        ),
      }),
    });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const response = await gate.handle(
      call('open_url', { url: `${WORKSPACE}/channel/general?msg=T1` })
    );

    const loaded = JSON.parse(text(response).split('\n')[0]).thread.replies;
    expect(loaded.length).toBeGreaterThan(0);
    expect(loaded.length).toBeLessThan(100);
    expect(text(response)).toContain(
      `For the other replies, call get_chat_getThreadMessages with tmid T1 and an offset of ${loaded.length}.`
    );
    // One note only, so the agent gets one offset.
    expect(text(response).match(/Partly loaded/g)).toHaveLength(1);
  });

  it('says how to read the replies that an opened thread leaves out', async () => {
    const openThread = (tcount: number) => {
      const { upstream } = fakeCore({
        get_chat_getMessage: (args) => ({
          message: message(args.msgId, '2026-11-20T10:00:00.000Z', { tcount }),
        }),
        get_chat_getThreadMessages: ({ count }) => ({
          messages: Array.from(
            { length: Math.min(count, tcount) },
            (_, index) =>
              message(`r${index}`, '2026-11-20T10:01:00.000Z', { tmid: 'T1' })
          ),
        }),
      });
      return createGate({ upstream, workspaceUrl: WORKSPACE }).handle(
        call('open_url', { url: `${WORKSPACE}/channel/general/thread/T1` })
      );
    };

    expect(text(await openThread(250))).toContain(
      '[Partly loaded: the thread has 250 replies, and only the first 100 are loaded. For the other replies, call get_chat_getThreadMessages with tmid T1 and an offset of 100.]'
    );
    expect(isPartial(await openThread(100))).toBe(false);
  });

  it('shares the budget between reads that run at the same time', async () => {
    const { upstream } = fakeCore({ get_rooms_get: rooms });
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    gate.startTurn();

    const answers = await Promise.all(
      Array.from({ length: 15 }, () => gate.handle(call('get_rooms_get')))
    );

    const loaded = answers.filter(isLoaded);
    expect(loaded.length).toBeLessThan(15);
    // The budget line that ends each result is not workspace text.
    const read = loaded
      .flatMap(
        (answer) => (answer?.result as { content: { text: string }[] }).content
      )
      .filter((block) => !block.text.startsWith('[Reading budget'))
      .reduce((sum, block) => sum + block.text.length, 0);
    expect(read).toBeLessThanOrEqual(TURN_READ_BUDGET);
  });
});

describe('read tools of a workspace that lists no arguments', () => {
  // A workspace refuses a key its route does not take, in this form.
  const refused = (id: JsonRpcRequest['id']): JsonRpcResponse => ({
    jsonrpc: '2.0',
    id: id ?? null,
    result: {
      isError: true,
      content: [
        {
          type: 'text',
          text: '{"success":false,"errorType":"error-invalid-params","error":"must NOT have additional properties"}',
        },
      ],
    },
  });
  const workspace = (
    tools: { name: string; inputSchema: object; description?: string }[]
  ) => {
    const calls: Record<string, unknown>[] = [];
    const upstream: Upstream = jest.fn(
      async (request: JsonRpcRequest): Promise<JsonRpcResponse | null> => {
        if (request.method === 'tools/list') {
          return { jsonrpc: '2.0', id: request.id ?? null, result: { tools } };
        }
        const args = (request.params?.arguments ?? {}) as Record<
          string,
          unknown
        >;
        calls.push(args);
        return 'fields' in args || 'count' in args
          ? refused(request.id)
          : textResult(request.id, { messages: [] });
      }
    );
    return { upstream, calls };
  };
  const listed = async (gate: ReturnType<typeof createGate>) =>
    (
      (await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
        ?.result as {
        tools: { name: string; description?: string; inputSchema: any }[];
      }
    ).tools;

  it('gives a tool listed with no arguments the arguments of its route', async () => {
    const { upstream } = workspace([
      {
        name: 'get_chat_getThreadMessages',
        description: 'GET /api/v1/chat.getThreadMessages (Chat)',
        inputSchema: { type: 'object' },
      },
    ]);
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const tool = (await listed(gate)).find(
      ({ name }) => name === 'get_chat_getThreadMessages'
    );

    expect(tool?.inputSchema.required).toEqual(['tmid']);
    expect(Object.keys(tool?.inputSchema.properties)).toEqual(
      expect.arrayContaining(['tmid', 'count', 'offset'])
    );
    expect(tool?.inputSchema.properties).not.toHaveProperty('fields');
    expect(tool?.description).toBe(
      `GET /api/v1/chat.getThreadMessages (Chat)\n\n${KNOWN_TOOL_SCHEMAS.get_chat_getThreadMessages.about}`
    );
  });

  it('keeps the arguments and description that the workspace lists', async () => {
    const inputSchema = {
      type: 'object',
      properties: { tmid: { type: 'string' } },
      required: ['tmid'],
    };
    const description =
      'GET /api/v1/chat.getThreadMessages (Chat)\n\nThe replies of a thread';
    const { upstream } = workspace([
      { name: 'get_chat_getThreadMessages', description, inputSchema },
    ]);
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });

    const [tool] = (await listed(gate)).filter(
      ({ name }) => name === 'get_chat_getThreadMessages'
    );

    expect(tool).toMatchObject({
      name: 'get_chat_getThreadMessages',
      description,
      inputSchema,
    });
  });

  it('reads again without the arguments that the route does not take', async () => {
    const { upstream, calls } = workspace([
      { name: 'get_chat_getThreadMessages', inputSchema: { type: 'object' } },
    ]);
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await listed(gate);

    const response = await gate.handle(
      call('get_chat_getThreadMessages', { tmid: 'T1', fields: '{"msg":1}' })
    );

    expect(calls).toEqual([
      { tmid: 'T1', fields: '{"msg":1}' },
      { tmid: 'T1' },
    ]);
    const result = response?.result as {
      isError?: boolean;
      content: { text: string }[];
    };
    expect(result.isError).toBeFalsy();
    expect(result.content.map(({ text }) => text).join('\n')).toContain(
      'The workspace does not take `fields` for this tool, so the read ran without them.'
    );
  });

  it('reads once when every argument is one that the route takes', async () => {
    const { upstream, calls } = workspace([
      { name: 'get_chat_getThreadMessages', inputSchema: { type: 'object' } },
    ]);
    const gate = createGate({ upstream, workspaceUrl: WORKSPACE });
    await listed(gate);

    // `count` is an argument of the route, so its refusal is the workspace's answer.
    const response = await gate.handle(
      call('get_chat_getThreadMessages', { tmid: 'T1', count: 5 })
    );

    expect(calls).toHaveLength(1);
    expect((response?.result as { isError?: boolean }).isError).toBe(true);
  });

  it('knows only tools that the gate lets the agent read', () => {
    const names = Object.keys(KNOWN_TOOL_SCHEMAS);

    expect(names.length).toBeGreaterThan(40);
    // A DM read from a username can create the DM, so the gate takes only a room id.
    for (const name of ['get_dm_files', 'get_dm_members', 'get_dm_messages']) {
      const { about = '', properties, required } = KNOWN_TOOL_SCHEMAS[name];
      expect(properties).not.toHaveProperty('username');
      expect(required).toEqual(['roomId']);
      expect(`${about} ${JSON.stringify(properties)}`).not.toMatch(
        /or `username`|user's `username`/
      );
    }
    expect(names.filter((name) => !isReadTool(name))).toEqual([]);
    for (const { properties, required = [] } of Object.values(
      KNOWN_TOOL_SCHEMAS
    )) {
      expect(required.filter((key) => !(key in properties))).toEqual([]);
    }
  });
});

describe('startGateServer', () => {
  it('accepts only POST requests that carry the session token', async () => {
    const handle = jest.fn(async (request: JsonRpcRequest) => ({
      jsonrpc: '2.0' as const,
      id: request.id ?? null,
      result: { ok: true },
    }));
    const server = await startGateServer({
      handle,
      startTurn: jest.fn(),
      sources: jest.fn(),
      noteContext: jest.fn(),
    });
    const post = (headers: Record<string, string>, method = 'POST') =>
      fetch(server.url, {
        method,
        headers,
        body:
          method === 'POST'
            ? JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
            : undefined,
      });

    try {
      expect((await post({})).status).toBe(401);
      expect((await post({ authorization: 'Bearer wrong' })).status).toBe(401);
      expect(
        (await post({ authorization: `Bearer ${server.token}` }, 'GET')).status
      ).toBe(405);
      const ok = await post({ authorization: `Bearer ${server.token}` });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toMatchObject({ result: { ok: true } });
      expect(handle).toHaveBeenCalledTimes(1);
    } finally {
      await server.close();
    }
  });

  it('answers 400 to a body that is not a JSON object', async () => {
    const handle = jest.fn(async () => null);
    const server = await startGateServer({
      handle,
      startTurn: jest.fn(),
      sources: jest.fn(),
      noteContext: jest.fn(),
    });

    try {
      for (const body of ['null', '7', '"x"']) {
        // eslint-disable-next-line no-await-in-loop -- each body is checked alone
        const response = await fetch(server.url, {
          method: 'POST',
          headers: { authorization: `Bearer ${server.token}` },
          body,
        });
        expect(response.status).toBe(400);
      }
      expect(handle).not.toHaveBeenCalled();
    } finally {
      await server.close();
    }
  });
});

describe('collectUrls', () => {
  it('finds absolute links and workspace upload paths in a tool result', () => {
    const inner = JSON.stringify({
      messages: [
        {
          msg: 'see https://example.org/a.png and https://example.org/a.png',
          attachments: [{ image_url: '/file-upload/F1/shot.png' }],
        },
      ],
    });
    const result = JSON.stringify({ content: [{ type: 'text', text: inner }] });

    expect(collectUrls(result, WORKSPACE).sort()).toEqual([
      `${WORKSPACE}/file-upload/F1/shot.png`,
      'https://example.org/a.png',
    ]);
  });
});

describe('collectPeople', () => {
  it('finds each user with a username, keeps a known name, and skips group mentions', () => {
    expect(
      collectPeople({
        messages: [
          {
            u: { _id: 'A', username: 'ann.b', name: 'Ann Brown' },
            mentions: [
              { _id: 'all', username: 'all' },
              { _id: 'C', username: 'carl' },
            ],
          },
          { u: { _id: 'A', username: 'ann.b' } },
        ],
      })
    ).toEqual([{ username: 'ann.b', name: 'Ann Brown' }, { username: 'carl' }]);
  });

  it('visits each element of nested arrays once', () => {
    const user = { username: 'ann.b' };
    let visits = 0;
    Object.defineProperty(user, 'name', {
      enumerable: true,
      get: () => {
        visits += 1;
        return 'Ann Brown';
      },
    });
    let nested: unknown = user;
    for (let depth = 0; depth < 10; depth += 1) nested = [nested];

    expect(collectPeople(nested)).toEqual([
      { username: 'ann.b', name: 'Ann Brown' },
    ]);
    // Each visit of the user object reads its name twice; 10 nested arrays add no visit.
    expect(visits).toBe(2);
  });
});

describe('createGate people', () => {
  it('reports the people of helper reads and of core tools that pass through', async () => {
    const { upstream } = fakeCore({
      get_chat_getMessage: (args) => ({
        message: message(args.msgId, '2026-11-20T10:00:00.000Z', {
          u: { username: 'ann.b', name: 'Ann Brown' },
        }),
      }),
    });
    const seen: unknown[] = [];
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      onSeenPeople: (people) => seen.push(...people),
    });
    await gate.handle(call('get_chat_getMessage', { msgId: 'M1' }));
    await gate.handle(
      call('open_url', { url: `${WORKSPACE}/channel/general?msg=M2` })
    );
    expect(seen).toEqual([
      { username: 'ann.b', name: 'Ann Brown' },
      { username: 'ann.b', name: 'Ann Brown' },
    ]);
  });
});
