import type { ChildProcess } from 'node:child_process';
import readline from 'node:readline';

import type {
  ContentBlock,
  McpServer,
  PermissionOption,
  PlanEntryStatus,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionNotification,
  StopReason,
  ToolCallStatus,
  ToolKind,
} from '@agentclientprotocol/sdk/unstable';
import { app } from 'electron';

import type { AgentRuntimeMode } from '../common';
import type { AgentConnection, ConnectionHandlers } from './connection';
import { SEND_TOOL } from './messages';

type RpcError = { code: number; message: string };

type Message = {
  id?: number | string;
  method?: string;
  params?: any;
  result?: unknown;
  error?: RpcError;
};

type CodexModel = {
  model: string;
  displayName: string;
  description: string;
  hidden: boolean;
  isDefault: boolean;
  defaultReasoningEffort: string;
  supportedReasoningEfforts: { reasoningEffort: string; description: string }[];
};

type ThreadResponse = {
  thread: { id: string };
  model: string;
  reasoningEffort: string | null;
};

type ThreadItem = { id: string; type: string; [key: string]: any };

type Turn = {
  turnId?: string;
  interruptRequested: boolean;
  questions: AbortController;
  resolve: (stopReason: StopReason) => void;
  reject: (error: Error) => void;
};

type Session = { model: string; effort: string | null };

type Decision = 'accept' | 'acceptForSession' | 'decline' | 'cancel';

const MODE_PARAMS: Record<AgentRuntimeMode, Record<string, unknown>> = {
  'approval-required': {
    approvalPolicy: 'untrusted',
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'readOnly' },
  },
  'auto-accept-edits': {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'user',
    sandboxPolicy: { type: 'workspaceWrite' },
  },
  'auto': {
    approvalPolicy: 'on-request',
    approvalsReviewer: 'auto_review',
    sandboxPolicy: { type: 'workspaceWrite' },
  },
  'full-access': {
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
  },
};

const PERMISSION_OPTIONS: PermissionOption[] = [
  { optionId: 'accept', name: 'Allow', kind: 'allow_once' },
  {
    optionId: 'acceptForSession',
    name: 'Allow for this session',
    kind: 'allow_always',
  },
  { optionId: 'decline', name: 'Decline', kind: 'reject_once' },
];

const decisionOf = ({ outcome }: RequestPermissionResponse): Decision => {
  if (outcome.outcome === 'cancelled') return 'cancel';
  return PERMISSION_OPTIONS.some(
    ({ optionId }) => optionId === outcome.optionId
  )
    ? (outcome.optionId as Decision)
    : 'decline';
};

const TOOL_STATUS: Record<string, ToolCallStatus> = {
  inProgress: 'in_progress',
  completed: 'completed',
  failed: 'failed',
  declined: 'failed',
};

const PLAN_STEP_STATUS: Record<string, PlanEntryStatus> = {
  inProgress: 'in_progress',
  completed: 'completed',
};

const textContent = (texts: string[]) =>
  texts
    .filter((text) => text.trim() !== '')
    .map((text) => ({
      type: 'content' as const,
      content: { type: 'text' as const, text },
    }));

/** How a Codex item reads as a tool call in the transcript; `null` for items that are not tools. */
const toolOf = (
  item: ThreadItem
): {
  title: string;
  kind: ToolKind;
  name?: string;
  rawInput?: unknown;
  output: string[];
} | null => {
  switch (item.type) {
    case 'commandExecution':
      return {
        title: item.command,
        kind: 'execute',
        rawInput: { command: item.command },
        output: item.aggregatedOutput ? [item.aggregatedOutput] : [],
      };
    case 'fileChange': {
      const paths = (item.changes as { path: string }[]).map(
        ({ path }) => path
      );
      return {
        title: `Edit ${paths.join(', ')}`,
        kind: 'edit',
        rawInput: { paths },
        output: [],
      };
    }
    case 'mcpToolCall':
      return {
        // The transcript labels workspace reads by this title.
        title: `${item.server}: ${item.tool}`,
        name: `mcp__${item.server}__${item.tool}`,
        kind: 'other',
        rawInput: item.arguments,
        output: item.error
          ? [item.error.message]
          : (
              (item.result?.content ?? []) as { type?: string; text?: string }[]
            ).flatMap((block) =>
              block.type === 'text' && block.text ? [block.text] : []
            ),
      };
    case 'dynamicToolCall':
      return {
        title: item.tool,
        kind: 'other',
        rawInput: item.arguments,
        output: [],
      };
    case 'webSearch':
      return {
        title: `Search the web: ${item.query}`,
        kind: 'fetch',
        rawInput: { query: item.query },
        output: [],
      };
    case 'imageView':
      return { title: `View ${item.path}`, kind: 'read', output: [] };
    default:
      return null;
  }
};

type UserInput =
  | { type: 'text'; text: string; text_elements: [] }
  | { type: 'image'; url: string };

const userInput = (blocks: ContentBlock[]) =>
  blocks.flatMap((block): UserInput[] => {
    switch (block.type) {
      case 'text':
        return [{ type: 'text', text: block.text, text_elements: [] }];
      case 'image':
        return [
          { type: 'image', url: `data:${block.mimeType};base64,${block.data}` },
        ];
      case 'resource_link':
        return [{ type: 'text', text: block.uri, text_elements: [] }];
      default:
        return [];
    }
  });

const threadConfig = (mcpServers: McpServer[]) => ({
  mcp_servers: Object.fromEntries(
    mcpServers.flatMap((server) =>
      'type' in server && server.type === 'http'
        ? [
            [
              server.name,
              {
                url: server.url,
                http_headers: Object.fromEntries(
                  server.headers.map(({ name, value }) => [name, value])
                ),
                // A send goes out as the user, also when their own Codex setup approves it.
                tools: { [SEND_TOOL.name]: { approval_mode: 'prompt' } },
              },
            ],
          ]
        : []
    )
  ),
});

/**
 * What keeps the user's own setup out of a thread: their other MCP servers, their hooks and
 * plugins, and the shell, whose saved rules let a command run with no question. The answer
 * then comes from the workspace tools alone.
 */
const withoutUserConfig = (userServers: string[]) => ({
  mcp_servers: Object.fromEntries(
    userServers.map((name) => [name, { enabled: false }])
  ),
  web_search: 'cached',
  agents: { enabled: false },
  features: { shell_tool: false, hooks: false, plugins: false, apps: false },
});

/** Talks the Codex app-server protocol with `codex app-server` over its stdio. */
export const connectCodex = (
  child: ChildProcess,
  handlers: ConnectionHandlers,
  {
    initialMode,
    withoutUserSetup = false,
  }: {
    initialMode: AgentRuntimeMode;
    /** For a run that nobody watches: nothing of the user's own setup can act there. */
    withoutUserSetup?: boolean;
  }
): AgentConnection => {
  let mode = initialMode;
  let closed = false;
  let nextId = 0;
  const pending = new Map<
    number | string,
    { resolve: (result: any) => void; reject: (error: Error) => void }
  >();
  const sessions = new Map<string, Session>();
  const turns = new Map<string, Turn>();
  const endedTurnIds = new Set<string>();
  const stopped = new AbortController();
  let models: Promise<CodexModel[]> | undefined;

  const write = (message: Message) => {
    if (!closed) child.stdin?.write(`${JSON.stringify(message)}\n`);
  };

  const request = <T>(method: string, params: unknown) =>
    new Promise<T>((resolve, reject) => {
      if (closed) {
        reject(new Error('The agent connection is closed.'));
        return;
      }
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      write({ id, method, params });
    });

  const configFor = async (cwd: string, mcpServers: McpServer[]) => {
    const config = threadConfig(mcpServers);
    if (!withoutUserSetup) return config;
    // Codex merges a thread's servers into the user's own, so each one is turned off by its name.
    const answer = await request<{
      config: { mcp_servers?: Record<string, unknown> | null };
    }>('config/read', { cwd, includeLayers: false }).catch((error: Error) => {
      throw new Error(
        `Codex could not list the MCP servers of your own setup, so it does not run while nobody watches (${error.message}). Update Codex, then try again.`
      );
    });
    const own = withoutUserConfig(Object.keys(answer.config.mcp_servers ?? {}));
    return {
      ...own,
      mcp_servers: { ...own.mcp_servers, ...config.mcp_servers },
    };
  };

  const endTurn = (
    threadId: string,
    end: { stopReason: StopReason } | { error: Error }
  ) => {
    const turn = turns.get(threadId);
    if (!turn) return;
    turns.delete(threadId);
    turn.questions.abort();
    if ('error' in end) turn.reject(end.error);
    else turn.resolve(end.stopReason);
  };

  const interrupt = (threadId: string, turn: Turn) => {
    if (!turn.turnId) return;
    // The turn may have ended on its own meanwhile; then there is nothing to stop.
    request('turn/interrupt', { threadId, turnId: turn.turnId }).catch(
      () => undefined
    );
  };

  const nameTurn = (threadId: string, turnId: string) => {
    const turn = turns.get(threadId);
    if (!turn || turn.turnId || endedTurnIds.has(turnId)) return;
    turn.turnId = turnId;
    if (turn.interruptRequested) interrupt(threadId, turn);
  };

  /** Ends the turn that Codex names; it can report the end of a turn twice, the second time during the next one. */
  const endNamedTurn = (
    threadId: string,
    turnId: string,
    end: Parameters<typeof endTurn>[1]
  ) => {
    const current = turns.get(threadId)?.turnId ?? turnId;
    if (current !== turnId || endedTurnIds.has(turnId)) return;
    endedTurnIds.add(turnId);
    endTurn(threadId, end);
  };

  const shutDown = (error: Error) => {
    if (closed) return;
    closed = true;
    stopped.abort();
    for (const { reject } of pending.values()) reject(error);
    pending.clear();
    for (const threadId of [...turns.keys()]) endTurn(threadId, { error });
  };

  const listModels = () => {
    models ??= (async () => {
      const all: CodexModel[] = [];
      let cursor: string | null = null;
      do {
        const page: { data: CodexModel[]; nextCursor: string | null } =
          // eslint-disable-next-line no-await-in-loop -- each page names the next one
          await request('model/list', { cursor });
        all.push(...page.data);
        cursor = page.nextCursor;
      } while (cursor);
      return all;
    })();
    models.catch(() => {
      models = undefined;
    });
    return models;
  };

  const effortsOf = (model: CodexModel | undefined) =>
    model?.supportedReasoningEfforts.map(
      ({ reasoningEffort }) => reasoningEffort
    ) ?? [];

  const configOptions = async (
    session: Session
  ): Promise<SessionConfigOption[]> => {
    const all = await listModels();
    const current = all.find(({ model }) => model === session.model);
    const shown = all.filter(
      ({ hidden, model }) => !hidden || model === session.model
    );
    const options: SessionConfigOption[] = [
      {
        id: 'model',
        name: 'Model',
        category: 'model',
        type: 'select',
        currentValue: session.model,
        options: [
          ...shown.map(({ model, displayName, description }) => ({
            value: model,
            name: displayName,
            description,
          })),
          ...(current ? [] : [{ value: session.model, name: session.model }]),
        ],
      },
    ];
    if (current && session.effort) {
      options.push({
        id: 'reasoning_effort',
        name: 'Effort',
        category: 'thought_level',
        type: 'select',
        currentValue: session.effort,
        options: current.supportedReasoningEfforts.map(
          ({ reasoningEffort, description }) => ({
            value: reasoningEffort,
            name: reasoningEffort,
            description,
          })
        ),
      });
    }
    return options;
  };

  const openSession = async ({
    thread,
    model,
    reasoningEffort,
  }: ThreadResponse) => {
    const all = await listModels();
    const chosen =
      all.find((item) => item.model === model) ??
      all.find(({ isDefault }) => isDefault);
    const effort =
      reasoningEffort && effortsOf(chosen).includes(reasoningEffort)
        ? reasoningEffort
        : chosen?.defaultReasoningEffort ?? reasoningEffort;
    const session = { model: model || chosen?.model || '', effort };
    sessions.set(thread.id, session);
    return {
      sessionId: thread.id,
      configOptions: await configOptions(session),
    };
  };

  const sessionOf = (sessionId: string) => {
    const session = sessions.get(sessionId);
    if (!session) throw new Error('This session is not open.');
    return session;
  };

  const ask = async (
    threadId: string,
    toolCall: { toolCallId: string; title: string; name?: string },
    options: PermissionOption[]
  ) => {
    const signals = [stopped.signal];
    const turn = turns.get(threadId);
    if (turn) signals.push(turn.questions.signal);
    const signal = AbortSignal.any(signals);
    if (signal.aborted) return { outcome: { outcome: 'cancelled' as const } };
    return handlers.requestPermission(
      { sessionId: threadId, toolCall, options },
      signal
    );
  };

  const answerRequest = async ({
    id,
    method,
    params,
  }: Message): Promise<unknown> => {
    switch (method) {
      case 'item/commandExecution/requestApproval':
        return {
          decision: decisionOf(
            await ask(
              params.threadId,
              {
                toolCallId: params.itemId,
                title: params.command ?? params.reason ?? 'Run a command',
              },
              PERMISSION_OPTIONS
            )
          ),
        };
      case 'item/fileChange/requestApproval':
        return {
          decision: decisionOf(
            await ask(
              params.threadId,
              {
                toolCallId: params.itemId,
                title: params.reason ?? 'Edit files',
              },
              PERMISSION_OPTIONS
            )
          ),
        };
      case 'item/permissions/requestApproval': {
        const decision = decisionOf(
          await ask(
            params.threadId,
            {
              toolCallId: params.itemId,
              title: params.reason ?? 'Allow more access',
            },
            PERMISSION_OPTIONS
          )
        );
        if (decision !== 'accept' && decision !== 'acceptForSession') {
          return { permissions: {}, scope: 'turn' };
        }
        const { network, fileSystem } = params.permissions ?? {};
        return {
          permissions: {
            ...(network && { network }),
            ...(fileSystem && { fileSystem }),
          },
          scope: decision === 'accept' ? 'turn' : 'session',
        };
      }
      case 'mcpServer/elicitation/request': {
        const meta = params._meta ?? {};
        if (meta.codex_approval_kind !== 'mcp_tool_call') {
          return { action: 'decline', content: null, _meta: null };
        }
        // Codex before 2026-10-29 sends no tool name; then the user answers, as the call can be a send.
        const tool =
          typeof meta.tool_name === 'string' ? meta.tool_name : undefined;
        const canPersist =
          tool !== undefined &&
          Array.isArray(meta.persist) &&
          meta.persist.includes('session');
        const decision = decisionOf(
          await ask(
            params.threadId,
            {
              toolCallId: `elicitation:${id}`,
              title: params.message,
              ...(tool && { name: `mcp__${params.serverName}__${tool}` }),
              rawInput: meta.tool_params,
            },
            canPersist
              ? PERMISSION_OPTIONS
              : PERMISSION_OPTIONS.filter(({ kind }) => kind !== 'allow_always')
          )
        );
        if (decision === 'accept' || decision === 'acceptForSession') {
          return {
            action: 'accept',
            content: {},
            _meta:
              decision === 'acceptForSession' ? { persist: 'session' } : null,
          };
        }
        return { action: decision, content: null, _meta: null };
      }
      default:
        throw Object.assign(
          new Error(`${method} is not supported by Rocket.Chat Desktop.`),
          { code: -32601 }
        );
    }
  };

  const onUpdate = (
    threadId: string,
    update: SessionNotification['update']
  ) => {
    // Updates outside a prompt, such as a resumed thread's history, are not shown.
    if (turns.has(threadId)) handlers.onUpdate(update);
  };

  const onNotification = ({ method, params }: Message) => {
    switch (method) {
      case 'turn/started':
        nameTurn(params.threadId, params.turn.id);
        return;
      case 'turn/completed': {
        const { id, status, error } = params.turn;
        endNamedTurn(
          params.threadId,
          id,
          status === 'failed'
            ? { error: new Error(error?.message ?? 'The turn failed.') }
            : {
                stopReason: status === 'interrupted' ? 'cancelled' : 'end_turn',
              }
        );
        return;
      }
      case 'error':
        if (!params.willRetry) {
          endNamedTurn(params.threadId, params.turnId, {
            error: new Error(params.error.message),
          });
        }
        return;
      case 'thread/tokenUsage/updated': {
        const { last, modelContextWindow } = params.tokenUsage ?? {};
        // Also outside a prompt: a compaction changes what the session holds.
        if (last && modelContextWindow) {
          handlers.onUpdate({
            sessionUpdate: 'usage_update',
            used: last.totalTokens,
            size: modelContextWindow,
          });
        }
        return;
      }
      case 'item/agentMessage/delta':
        onUpdate(params.threadId, {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: params.delta },
        });
        return;
      case 'turn/plan/updated':
        onUpdate(params.threadId, {
          sessionUpdate: 'plan',
          entries: (params.plan as { step: string; status: string }[]).map(
            ({ step, status }) => ({
              content: step,
              priority: 'medium',
              status: PLAN_STEP_STATUS[status] ?? 'pending',
            })
          ),
        });
        return;
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
        onUpdate(params.threadId, {
          sessionUpdate: 'agent_thought_chunk',
          content: { type: 'text', text: params.delta },
        });
        return;
      case 'item/started':
      case 'item/completed': {
        const item = params.item as ThreadItem;
        const tool = toolOf(item);
        if (!tool) return;
        const { output, ...fields } = tool;
        // Some items, such as a web search, have no status of their own.
        const status =
          TOOL_STATUS[item.status] ??
          (method === 'item/completed' ? 'completed' : 'in_progress');
        onUpdate(
          params.threadId,
          method === 'item/started'
            ? {
                sessionUpdate: 'tool_call',
                toolCallId: item.id,
                ...fields,
                status,
              }
            : {
                sessionUpdate: 'tool_call_update',
                toolCallId: item.id,
                ...fields,
                status,
                content: textContent(output),
              }
        );
        return;
      }
      case 'mcpServer/startupStatus/updated':
        // Also outside a prompt: without its workspace server the agent must not answer.
        if (params.status === 'failed') {
          handlers.onUpdate({
            sessionUpdate: 'notice',
            severity: 'warning',
            title: `MCP server "${params.name}" failed to start`,
            ...(params.error ?? params.failureReason
              ? { description: params.error ?? params.failureReason }
              : {}),
          } as SessionNotification['update']);
        }

      // Codex sends many more notifications; the panel shows none of them.
    }
  };

  const onMessage = (message: Message) => {
    if (message.method === undefined) {
      const waiting = pending.get(message.id!);
      if (!waiting) return;
      pending.delete(message.id!);
      if (message.error) waiting.reject(new Error(message.error.message));
      else waiting.resolve(message.result);
      return;
    }
    if (message.id === undefined) {
      onNotification(message);
      return;
    }
    // A request can wait for the user, so it must not stop the reading.
    answerRequest(message).then(
      (result) => write({ id: message.id, result }),
      (error: Error & { code?: number }) =>
        write({
          id: message.id,
          error: { code: error.code ?? -32603, message: error.message },
        })
    );
  };

  const lines = readline.createInterface({ input: child.stdout! });
  lines.on('line', (line) => {
    if (closed) return;
    let message: Message;
    try {
      message = JSON.parse(line);
    } catch {
      // Not a protocol message.
      return;
    }
    onMessage(message);
  });
  lines.on('close', () => shutDown(new Error('The agent stopped.')));
  child.stdin?.on('error', () => shutDown(new Error('The agent stopped.')));

  return {
    initialize: async () => {
      await request('initialize', {
        clientInfo: {
          name: 'rocketchat_desktop',
          title: 'Rocket.Chat Desktop',
          version: app?.getVersion?.() ?? '0',
        },
        capabilities: { experimentalApi: true },
      });
      write({ method: 'initialized' });
      return { loadSession: true, images: true };
    },
    newSession: async ({ cwd, mcpServers }) => ({
      ...(await openSession(
        await request<ThreadResponse>('thread/start', {
          cwd,
          config: await configFor(cwd, mcpServers),
        })
      )),
      modes: null,
    }),
    loadSession: async ({ sessionId, cwd, mcpServers }) => ({
      configOptions: (
        await openSession(
          await request<ThreadResponse>('thread/resume', {
            threadId: sessionId,
            cwd,
            config: await configFor(cwd, mcpServers),
          })
        )
      ).configOptions,
      modes: null,
    }),
    applyRuntimeMode: async (sessionId, nextMode) => {
      mode = nextMode;
      return turns.has(sessionId) ? 'next-turn' : 'applied';
    },
    setConfigOption: async (sessionId, configId, value) => {
      const session = sessionOf(sessionId);
      const all = await listModels();
      if (configId === 'model') {
        const model = all.find((item) => item.model === value);
        if (!model) throw new Error(`Codex does not offer the model ${value}.`);
        session.model = value;
        if (!session.effort || !effortsOf(model).includes(session.effort)) {
          session.effort = model.defaultReasoningEffort;
        }
      } else if (configId === 'reasoning_effort') {
        const model = all.find((item) => item.model === session.model);
        if (!effortsOf(model).includes(value)) {
          throw new Error(`This model does not offer the effort ${value}.`);
        }
        session.effort = value;
      } else {
        throw new Error(`Codex has no option ${configId}.`);
      }
      return configOptions(session);
    },
    compact: async (sessionId) => {
      if (turns.has(sessionId)) throw new Error('A turn is already running.');
      // Codex compacts in a turn of its own, which ends with turn/completed.
      const done = new Promise<StopReason>((resolve, reject) => {
        turns.set(sessionId, {
          interruptRequested: false,
          questions: new AbortController(),
          resolve,
          reject,
        });
      });
      done.catch(() => undefined);
      try {
        await request('thread/compact/start', { threadId: sessionId });
      } catch (error) {
        endTurn(sessionId, { error: error as Error });
      }
      await done;
      return true;
    },
    prompt: async (sessionId, blocks) => {
      const session = sessionOf(sessionId);
      if (turns.has(sessionId)) throw new Error('A turn is already running.');
      const done = new Promise<StopReason>((resolve, reject) => {
        turns.set(sessionId, {
          interruptRequested: false,
          questions: new AbortController(),
          resolve,
          reject,
        });
      });
      // The turn can fail before the caller awaits it.
      done.catch(() => undefined);
      try {
        const { turn } = await request<{ turn: { id: string } }>('turn/start', {
          threadId: sessionId,
          input: userInput(blocks),
          model: session.model,
          effort: session.effort,
          summary: 'auto',
          ...MODE_PARAMS[mode],
        });
        nameTurn(sessionId, turn.id);
      } catch (error) {
        endTurn(sessionId, { error: error as Error });
      }
      return done;
    },
    cancel: async (sessionId) => {
      const turn = turns.get(sessionId);
      if (!turn) return;
      turn.interruptRequested = true;
      interrupt(sessionId, turn);
    },
    close: () => {
      shutDown(new Error('The agent connection is closed.'));
      lines.close();
    },
  };
};
