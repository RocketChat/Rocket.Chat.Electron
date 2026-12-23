import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { connectCodex } from './codex';
import type { AgentConnection, ConnectionHandlers } from './connection';
import type { AgentNotice } from './errors';
import { noticeRow } from './errors';

// Answers like `codex app-server` and logs each message it receives, one JSON per line.
const FAKE_APP_SERVER = `
const fs = require('fs');
const readline = require('readline');
const log = process.argv[2];
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
const notify = (method, params) => send({ method, params });
const completeTurn = (status, error = null, id = 'turn-1') =>
  notify('turn/completed', { threadId: 'thread-1', turn: { id, status, error } });
const failTurn = () =>
  notify('error', { threadId: 'thread-1', turnId: 'turn-1', willRetry: false, error: { message: 'Context window full' } });
const MODELS = [
  { model: 'gpt-a', displayName: 'GPT A', description: 'A', hidden: false, isDefault: true,
    defaultReasoningEffort: 'low',
    supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Low' }, { reasoningEffort: 'medium', description: 'Medium' }] },
  { model: 'gpt-b', displayName: 'GPT B', description: 'B', hidden: false, isDefault: false,
    defaultReasoningEffort: 'medium',
    supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Low' }, { reasoningEffort: 'medium', description: 'Medium' }, { reasoningEffort: 'high', description: 'High' }] },
];
let afterReply = () => undefined;
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  fs.appendFileSync(log, line + '\\n');
  const message = JSON.parse(line);
  if (!message.method) {
    afterReply();
    return;
  }
  const reply = (result) => send({ id: message.id, result });
  switch (message.method) {
    case 'initialize':
      return reply({ userAgent: 'fake' });
    case 'config/read':
      if (message.params.cwd.endsWith('old')) {
        return send({ id: message.id, error: { code: -32600, message: 'unknown method' } });
      }
      return reply({ config: { model: 'gpt-b', mcp_servers: { deploy: { command: 'deploy-mcp' }, rocketchat: { url: 'http://elsewhere' } } } });
    case 'model/list':
      return reply({ data: MODELS, nextCursor: null });
    case 'thread/start':
    case 'thread/resume':
      if (message.params.threadId === 'lost') {
        return send({ id: message.id, error: { code: -32600, message: 'no rollout found' } });
      }
      if (message.params.cwd.endsWith('down')) {
        notify('mcpServer/startupStatus/updated', { threadId: null, name: 'rocketchat', environmentId: null,
          status: 'failed', error: 'connection refused', failureReason: null });
      }
      return reply({ thread: { id: 'thread-1' }, model: 'gpt-b', reasoningEffort: 'high' });
    case 'turn/interrupt':
      reply({});
      return completeTurn('interrupted');
    case 'thread/compact/start':
      // The late ends of the turn before, with the ID of this one still unknown and then known.
      completeTurn('failed', { message: 'Context window full' });
      reply({});
      notify('turn/started', { threadId: 'thread-1', turn: { id: 'turn-2', status: 'inProgress' } });
      failTurn();
      completeTurn('failed', { message: 'Context window full' });
      return setTimeout(() => {
        fs.appendFileSync(log, JSON.stringify({ method: 'compacted' }) + '\\n');
        completeTurn('completed', null, 'turn-2');
      }, 50);
    case 'turn/start': {
      reply({ turn: { id: 'turn-1', status: 'inProgress', error: null } });
      notify('turn/started', { threadId: 'thread-1', turn: { id: 'turn-1', status: 'inProgress' } });
      const text = message.params.input.map((item) => item.text ?? '').join(' ');
      const item = { type: 'commandExecution', id: 'cmd-1', command: 'ls', status: 'inProgress', aggregatedOutput: null };
      if (text.includes('stream')) {
        notify('item/reasoning/summaryTextDelta', { threadId: 'thread-1', turnId: 'turn-1', itemId: 'r-1', delta: 'thinking' });
        notify('item/agentMessage/delta', { threadId: 'thread-1', turnId: 'turn-1', itemId: 'm-1', delta: 'hi' });
        notify('item/started', { threadId: 'thread-1', turnId: 'turn-1', item });
        notify('item/completed', { threadId: 'thread-1', turnId: 'turn-1', item: { ...item, status: 'completed', aggregatedOutput: 'a.txt' } });
        notify('thread/tokenUsage/updated', { threadId: 'thread-1' });
        return completeTurn('completed');
      }
      if (text.includes('overflow')) return failTurn();
      if (text.includes('plan')) {
        notify('turn/plan/updated', { threadId: 'thread-1', turnId: 'turn-1', explanation: null,
          plan: [{ step: 'Read', status: 'completed' }, { step: 'Sum up', status: 'inProgress' }, { step: 'Send', status: 'pending' }] });
        return completeTurn('completed');
      }
      if (text.includes('search')) {
        const search = { type: 'webSearch', id: 'search-1', query: 'rocket' };
        notify('item/started', { threadId: 'thread-1', turnId: 'turn-1', item: search });
        notify('item/completed', { threadId: 'thread-1', turnId: 'turn-1', item: search });
        return completeTurn('completed');
      }
      if (text.includes('approve')) {
        afterReply = () => completeTurn('completed');
        return send({ id: 'srv-1', method: 'item/commandExecution/requestApproval',
          params: { threadId: 'thread-1', turnId: 'turn-1', itemId: 'cmd-1', command: 'rm -rf build' } });
      }
      if (text.includes('workspace')) {
        afterReply = () => completeTurn('completed');
        return send({ id: 'srv-2', method: 'mcpServer/elicitation/request',
          params: { threadId: 'thread-1', turnId: 'turn-1', serverName: 'rocketchat', mode: 'form',
            message: 'Allow the rocketchat MCP server to run tool "recent_messages"?', requestedSchema: { type: 'object', properties: {} },
            _meta: { codex_approval_kind: 'mcp_tool_call', persist: ['session', 'always'], tool_name: 'recent_messages' } } });
      }
      if (text.includes('unnamed')) {
        afterReply = () => completeTurn('completed');
        return send({ id: 'srv-4', method: 'mcpServer/elicitation/request',
          params: { threadId: 'thread-1', turnId: 'turn-1', serverName: 'rocketchat', mode: 'form',
            message: 'Allow the rocketchat MCP server to run tool "send_message"?', requestedSchema: { type: 'object', properties: {} },
            _meta: { codex_approval_kind: 'mcp_tool_call', persist: ['session', 'always'] } } });
      }
      if (text.includes('unknown')) {
        afterReply = () => completeTurn('completed');
        return send({ id: 'srv-3', method: 'item/tool/call', params: { threadId: 'thread-1' } });
      }
      if (text.includes('fail')) {
        notify('error', { threadId: 'thread-1', turnId: 'turn-1', willRetry: true, error: { message: 'Reconnecting' } });
        return completeTurn('failed', { message: 'Quota exceeded' });
      }
      return undefined;
    }
    default:
      return undefined;
  }
});
`;

const MCP_SERVERS = [
  {
    type: 'http' as const,
    name: 'rocketchat',
    url: 'http://127.0.0.1:4000/mcp',
    headers: [{ name: 'Authorization', value: 'Bearer secret' }],
  },
];

type Logged = {
  id?: number | string;
  method?: string;
  params?: any;
  result?: any;
  error?: any;
};

describe('connectCodex', () => {
  let dir: string;
  let log: string;
  let child: ChildProcess;
  let connection: AgentConnection;
  let updates: unknown[];
  let permission: jest.Mock;

  const received = (): Logged[] =>
    readFileSync(log, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const sent = (method: string) =>
    received().filter((message) => message.method === method);
  const replyTo = (id: string) =>
    received().find((message) => message.id === id && !message.method);

  const connect = (
    mode: 'approval-required' | 'full-access',
    withoutUserSetup?: boolean
  ) => {
    child = spawn('node', [path.join(dir, 'fake.js'), log], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const handlers: ConnectionHandlers = {
      onUpdate: (update) => updates.push(update),
      requestPermission: permission,
    };
    connection = connectCodex(child, handlers, {
      initialMode: mode,
      withoutUserSetup,
    });
    return connection;
  };

  const startSession = async (
    mode: 'approval-required' | 'full-access' = 'approval-required'
  ) => {
    const agent = connect(mode);
    await agent.initialize();
    return (await agent.newSession({ cwd: dir, mcpServers: MCP_SERVERS }))
      .sessionId;
  };

  const choose = (kind: string) =>
    permission.mockImplementation(async ({ options }) => ({
      outcome: {
        outcome: 'selected',
        optionId: options.find((option: any) => option.kind === kind).optionId,
      },
    }));

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-codex-'));
    log = path.join(dir, 'received.jsonl');
    writeFileSync(log, '');
    writeFileSync(path.join(dir, 'fake.js'), FAKE_APP_SERVER);
    updates = [];
    permission = jest.fn();
  });

  afterEach(() => {
    connection.close();
    child.kill();
    // Windows keeps the folder locked for a moment after the process exits.
    rmSync(dir, {
      recursive: true,
      force: true,
      maxRetries: 20,
      retryDelay: 100,
    });
  });

  it('initializes, then starts a thread with the workspace server and its token', async () => {
    const agent = connect('approval-required');
    await expect(agent.initialize()).resolves.toEqual({
      loadSession: true,
      images: true,
    });
    const session = await agent.newSession({
      cwd: dir,
      mcpServers: MCP_SERVERS,
    });

    expect(received().map(({ method }) => method)).toEqual([
      'initialize',
      'initialized',
      'thread/start',
      'model/list',
    ]);
    expect(sent('initialize')[0].params).toMatchObject({
      clientInfo: { name: 'rocketchat_desktop', title: 'Rocket.Chat Desktop' },
      capabilities: { experimentalApi: true },
    });
    expect(sent('thread/start')[0].params).toEqual({
      cwd: dir,
      config: {
        mcp_servers: {
          rocketchat: {
            url: 'http://127.0.0.1:4000/mcp',
            http_headers: { Authorization: 'Bearer secret' },
            // The user's own Codex setup must not let a send go out without a question.
            tools: { send_message: { approval_mode: 'prompt' } },
          },
        },
      },
    });
    expect(session).toMatchObject({ sessionId: 'thread-1', modes: null });
    expect(session.configOptions).toEqual([
      expect.objectContaining({
        id: 'model',
        category: 'model',
        currentValue: 'gpt-b',
        options: [
          { value: 'gpt-a', name: 'GPT A', description: 'A' },
          { value: 'gpt-b', name: 'GPT B', description: 'B' },
        ],
      }),
      expect.objectContaining({
        id: 'reasoning_effort',
        category: 'thought_level',
        currentValue: 'high',
        options: [
          expect.objectContaining({ value: 'low' }),
          expect.objectContaining({ value: 'medium' }),
          expect.objectContaining({ value: 'high' }),
        ],
      }),
    ]);
  });

  it.each(['thread/start', 'thread/resume'])(
    "leaves the user's own servers, rules, hooks and shell out of a run that nobody watches: %s",
    async (method) => {
      const agent = connect('approval-required', true);
      await agent.initialize();
      const options = { cwd: dir, mcpServers: MCP_SERVERS };
      await (method === 'thread/start'
        ? agent.newSession(options)
        : agent.loadSession({ ...options, sessionId: 'thread-1' }));

      expect(sent('config/read')[0].params).toEqual({
        cwd: dir,
        includeLayers: false,
      });
      expect(sent(method)[0].params.config).toEqual({
        mcp_servers: {
          deploy: { enabled: false },
          rocketchat: expect.objectContaining({
            url: 'http://127.0.0.1:4000/mcp',
          }),
        },
        web_search: 'cached',
        agents: { enabled: false },
        features: {
          shell_tool: false,
          hooks: false,
          plugins: false,
          apps: false,
        },
      });
    }
  );

  it("does not run unwatched when Codex cannot list the user's own servers", async () => {
    const agent = connect('approval-required', true);
    await agent.initialize();
    await expect(
      agent.newSession({
        cwd: path.join(dir, 'old'),
        mcpServers: MCP_SERVERS,
      })
    ).rejects.toThrow('does not run while nobody watches');
    expect(sent('thread/start')).toEqual([]);
  });

  it('rejects a thread that Codex cannot resume', async () => {
    const agent = connect('approval-required');
    await agent.initialize();
    await expect(
      agent.loadSession({
        sessionId: 'lost',
        cwd: dir,
        mcpServers: MCP_SERVERS,
      })
    ).rejects.toThrow('no rollout found');
  });

  it('resets the effort when the new model does not offer it', async () => {
    const sessionId = await startSession();
    const options = await connection.setConfigOption(
      sessionId,
      'model',
      'gpt-a'
    );
    expect(options?.map((option) => option.currentValue)).toEqual([
      'gpt-a',
      'low',
    ]);
  });

  it('asks first in approval-required mode', async () => {
    const sessionId = await startSession('approval-required');
    await connection.prompt(sessionId, [
      { type: 'image', mimeType: 'image/png', data: 'AAAA' },
      { type: 'text', text: 'stream' },
    ]);
    expect(sent('turn/start')[0].params).toEqual({
      threadId: 'thread-1',
      input: [
        { type: 'image', url: 'data:image/png;base64,AAAA' },
        { type: 'text', text: 'stream', text_elements: [] },
      ],
      model: 'gpt-b',
      effort: 'high',
      summary: 'auto',
      approvalPolicy: 'untrusted',
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'readOnly' },
    });
  });

  it('runs without sandbox or questions after a switch to full-access', async () => {
    const sessionId = await startSession('approval-required');
    await expect(
      connection.applyRuntimeMode(sessionId, 'full-access', {})
    ).resolves.toBe('applied');
    await connection.prompt(sessionId, [{ type: 'text', text: 'stream' }]);
    expect(sent('turn/start')[0].params).toMatchObject({
      approvalPolicy: {
        granular: {
          mcp_elicitations: true,
          request_permissions: false,
          rules: false,
          sandbox_approval: false,
          skill_approval: false,
        },
      },
      approvalsReviewer: 'user',
      sandboxPolicy: { type: 'dangerFullAccess' },
    });
  });

  it('streams the answer, the thinking and the tool calls as session updates', async () => {
    const sessionId = await startSession();
    await expect(
      connection.prompt(sessionId, [{ type: 'text', text: 'stream' }])
    ).resolves.toBe('end_turn');
    expect(updates).toEqual([
      {
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'thinking' },
      },
      {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'hi' },
      },
      expect.objectContaining({
        sessionUpdate: 'tool_call',
        toolCallId: 'cmd-1',
        title: 'ls',
        kind: 'execute',
        status: 'in_progress',
      }),
      expect.objectContaining({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'cmd-1',
        status: 'completed',
        content: [
          { type: 'content', content: { type: 'text', text: 'a.txt' } },
        ],
      }),
    ]);
  });

  it.each([
    ['allow_once', 'accept'],
    ['reject_once', 'decline'],
  ])('answers a command approval with %s as %s', async (kind, decision) => {
    choose(kind);
    const sessionId = await startSession();
    await expect(
      connection.prompt(sessionId, [{ type: 'text', text: 'approve' }])
    ).resolves.toBe('end_turn');
    expect(permission).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'thread-1',
        toolCall: expect.objectContaining({
          toolCallId: 'cmd-1',
          title: 'rm -rf build',
        }),
      }),
      expect.any(AbortSignal)
    );
    expect(replyTo('srv-1')?.result).toEqual({ decision });
  });

  it('names a workspace tool approval so the manager can recognize it', async () => {
    choose('allow_once');
    const sessionId = await startSession();
    await connection.prompt(sessionId, [{ type: 'text', text: 'workspace' }]);
    expect(permission.mock.calls[0][0].toolCall.name).toBe(
      'mcp__rocketchat__recent_messages'
    );
    expect(replyTo('srv-2')?.result).toEqual({
      action: 'accept',
      content: {},
      _meta: null,
    });
  });

  it('gives no name to an approval that does not name its tool, so the user answers it', async () => {
    // An older Codex sends no tool name, and the call can be a send as the user.
    choose('allow_once');
    const sessionId = await startSession();
    await connection.prompt(sessionId, [{ type: 'text', text: 'unnamed' }]);
    const { toolCall, options } = permission.mock.calls[0][0];
    expect(toolCall).not.toHaveProperty('name');
    // So "always" is not on offer either.
    expect(options.map(({ kind }: { kind: string }) => kind)).toEqual([
      'allow_once',
      'reject_once',
    ]);
  });

  it('reports a workspace server that fails to start, also outside a prompt', async () => {
    const agent = connect('approval-required');
    await agent.initialize();
    await agent.newSession({
      cwd: path.join(dir, 'down'),
      mcpServers: MCP_SERVERS,
    });
    expect(updates).toEqual([
      {
        sessionUpdate: 'notice',
        severity: 'warning',
        title: 'MCP server "rocketchat" failed to start',
        description: 'connection refused',
      },
    ]);
    expect(noticeRow(updates[0] as AgentNotice, 'rocketchat').errorKind).toBe(
      'workspace'
    );
  });

  it('interrupts the running turn and reports it cancelled', async () => {
    const sessionId = await startSession();
    const turn = connection.prompt(sessionId, [{ type: 'text', text: 'wait' }]);
    await connection.cancel(sessionId);
    await expect(turn).resolves.toBe('cancelled');
    expect(sent('turn/interrupt')[0].params).toEqual({
      threadId: 'thread-1',
      turnId: 'turn-1',
    });
  });

  it("rejects a failed turn with Codex's message and ignores errors it retries", async () => {
    const sessionId = await startSession();
    await expect(
      connection.prompt(sessionId, [{ type: 'text', text: 'fail' }])
    ).rejects.toThrow('Quota exceeded');
  });

  it('keeps a compaction that runs when the failed turn before it ends again', async () => {
    const sessionId = await startSession();
    await expect(
      connection.prompt(sessionId, [{ type: 'text', text: 'overflow' }])
    ).rejects.toThrow('Context window full');
    await expect(connection.compact(sessionId)).resolves.toBe(true);
    expect(sent('compacted')).toHaveLength(1);
  });

  it('completes a tool call whose item has no status', async () => {
    const sessionId = await startSession();
    await connection.prompt(sessionId, [{ type: 'text', text: 'search' }]);
    expect(updates).toMatchObject([
      { sessionUpdate: 'tool_call', status: 'in_progress' },
      { sessionUpdate: 'tool_call_update', status: 'completed' },
    ]);
  });

  it('passes on the steps of a plan update with their status', async () => {
    const sessionId = await startSession();
    await connection.prompt(sessionId, [{ type: 'text', text: 'plan' }]);
    expect(updates).toEqual([
      {
        sessionUpdate: 'plan',
        entries: [
          { content: 'Read', priority: 'medium', status: 'completed' },
          { content: 'Sum up', priority: 'medium', status: 'in_progress' },
          { content: 'Send', priority: 'medium', status: 'pending' },
        ],
      },
    ]);
  });

  it('says that a running turn keeps the access it started with', async () => {
    const sessionId = await startSession('full-access');
    const turn = connection.prompt(sessionId, [{ type: 'text', text: 'wait' }]);
    await expect(
      connection.applyRuntimeMode(sessionId, 'approval-required', {})
    ).resolves.toBe('next-turn');
    await connection.cancel(sessionId);
    await turn;
  });

  it('refuses a server request it does not support', async () => {
    const sessionId = await startSession();
    await connection.prompt(sessionId, [{ type: 'text', text: 'unknown' }]);
    expect(replyTo('srv-3')?.error).toEqual({
      code: -32601,
      message: 'item/tool/call is not supported by Rocket.Chat Desktop.',
    });
  });

  it('withdraws an open question and rejects the turn when it closes', async () => {
    permission.mockImplementation(
      (_params, signal: AbortSignal) =>
        new Promise((resolve) =>
          signal.addEventListener('abort', () =>
            resolve({ outcome: { outcome: 'cancelled' } })
          )
        )
    );
    const sessionId = await startSession();
    const turn = connection.prompt(sessionId, [
      { type: 'text', text: 'approve' },
    ]);
    while (permission.mock.calls.length === 0) {
      // eslint-disable-next-line no-await-in-loop -- waits for the question to arrive
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    connection.close();
    await expect(turn).rejects.toThrow('closed');
    expect(permission.mock.calls[0][1].aborted).toBe(true);
  });
});
