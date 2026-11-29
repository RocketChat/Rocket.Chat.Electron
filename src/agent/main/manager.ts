import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';

import type {
  NewSessionResponse,
  PromptResponse,
} from '@agentclientprotocol/sdk';
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
} from '@agentclientprotocol/sdk';

import type { GateServer } from './gate';
import {
  createCoreMcpUpstream,
  createGate,
  createRestHistoryReader,
  startGateServer,
} from './gate';
import type { AgentStore } from './store';
import type { EntryPatch, PromptInput, SessionUpdate } from './transcript';
import { buildPrompt, createTranscriptBuilder } from './transcript';

export type WorkspaceCredentials = {
  workspaceUrl: string;
  userId: string;
  token: string;
};

export type AgentCommand = { command: string; args: string[] };

export type PermissionOption = {
  optionId: string;
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
  name: string;
};

export type AgentEvent =
  | { type: 'entry'; conversationId: string; patch: EntryPatch }
  | {
      type: 'permission';
      conversationId: string;
      requestId: string;
      title: string;
      options: PermissionOption[];
    }
  | {
      type: 'status';
      conversationId: string;
      status: 'starting' | 'ready' | 'working' | 'stopped' | 'error';
      message?: string;
    };

// shortcut: Claude through the ACP adapter from npm, which needs Node on PATH; ship an agent registry later.
export const DEFAULT_AGENT_COMMAND: AgentCommand = {
  command: process.platform === 'win32' ? 'npx.cmd' : 'npx',
  args: ['-y', '@agentclientprotocol/claude-agent-acp@0.113.0'],
};

const MCP_SERVER_NAME = 'rocketchat';

// Claude Code adapter option: skip the user's own Claude settings (Remote Control,
// hooks, plugins, personal MCP servers), so the session sees only this workspace.
const ISOLATED_SESSION_META = {
  claudeCode: { options: { settingSources: [] } },
};

type Running = {
  process: ChildProcess;
  gate: GateServer;
  sessionId: string;
  firstTurn: boolean;
  busy: boolean;
  close: () => void;
  prompt: (input: PromptInput, turnId: string) => Promise<string>;
  cancel: () => Promise<void>;
  permissions: Map<string, (optionId: string | null) => void>;
};

/** Runs one local agent per open conversation and records what it does. */
export const createAgentManager = ({
  store,
  workingDirectory,
  getCredentials,
  emit,
  command = DEFAULT_AGENT_COMMAND,
}: {
  store: AgentStore;
  workingDirectory: string;
  getCredentials: (workspaceUrl: string) => Promise<WorkspaceCredentials>;
  emit: (event: AgentEvent) => void;
  command?: AgentCommand;
}) => {
  const running = new Map<string, Promise<Running>>();

  const record = (conversationId: string, patch: EntryPatch) => {
    store.putEntry({ conversationId, ...patch });
    emit({ type: 'entry', conversationId, patch });
  };

  const start = async (conversationId: string): Promise<Running> => {
    const conversation = store.getConversation(conversationId);
    if (!conversation) throw new Error('Conversation not found');
    emit({ type: 'status', conversationId, status: 'starting' });

    const credentials = await getCredentials(conversation.workspaceUrl);
    const gate = await startGateServer(
      createGate({
        upstream: createCoreMcpUpstream(credentials),
        workspaceUrl: conversation.workspaceUrl,
        onSeenUrls: (urls) => store.addSeenUrls(conversationId, urls),
        readHistoryOverRest: createRestHistoryReader(credentials),
      })
    );

    mkdirSync(workingDirectory, { recursive: true });
    const child = spawn(command.command, command.args, {
      cwd: workingDirectory,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      windowsHide: true,
    });
    let stderrTail = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-2000);
    });

    const permissions = new Map<string, (optionId: string | null) => void>();
    let onUpdate: (update: SessionUpdate) => void = () => undefined;

    const app = client({ name: 'Rocket.Chat Desktop' })
      .onNotification(methods.client.session.update, ({ params }) => {
        onUpdate(params.update as SessionUpdate);
      })
      .onRequest(
        methods.client.session.requestPermission,
        async ({ params }) => {
          const requestId = randomUUID();
          const title = params.toolCall?.title ?? 'The agent wants to act';
          const options = params.options as PermissionOption[];
          // The gate itself refuses every write, so reads through it need no extra approval.
          const gateRead = title.startsWith(`${MCP_SERVER_NAME}: `)
            ? options.find((option) => option.kind === 'allow_once')
            : undefined;
          if (gateRead) {
            return {
              outcome: {
                outcome: 'selected' as const,
                optionId: gateRead.optionId,
              },
            };
          }
          record(conversationId, {
            kind: 'permission',
            ref: `permission:${requestId}`,
            text: title,
            data: { status: 'waiting', options },
            mode: 'replace',
          });
          emit({
            type: 'permission',
            conversationId,
            requestId,
            title,
            options,
          });
          const optionId = await new Promise<string | null>((resolve) =>
            permissions.set(requestId, resolve)
          );
          permissions.delete(requestId);
          const chosen = options.find((option) => option.optionId === optionId);
          record(conversationId, {
            kind: 'permission',
            ref: `permission:${requestId}`,
            text: title,
            data: { status: chosen?.kind ?? 'cancelled', options },
            mode: 'replace',
          });
          return optionId
            ? { outcome: { outcome: 'selected' as const, optionId } }
            : { outcome: { outcome: 'cancelled' as const } };
        }
      );

    const connection = app.connect(
      ndJsonStream(
        Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>,
        Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>
      )
    );
    const { agent } = connection;

    const close = () => {
      for (const resolve of permissions.values()) resolve(null);
      connection.close();
      // On Windows the child is a shell; kill its tree, or the agent outlives the app.
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          windowsHide: true,
        });
      } else {
        child.kill();
      }
      void gate.close();
    };

    try {
      const init = await agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
        },
      });

      const mcpServers = [
        {
          type: 'http' as const,
          name: MCP_SERVER_NAME,
          url: gate.url,
          headers: [{ name: 'Authorization', value: `Bearer ${gate.token}` }],
        },
      ];

      // Replayed history is already in the store; updates are ignored while loading.
      const loaded = async (sessionId: string) => {
        try {
          await agent.request(methods.agent.session.load, {
            sessionId,
            cwd: workingDirectory,
            mcpServers,
            _meta: ISOLATED_SESSION_META,
          });
          return true;
        } catch {
          // The agent lost this session (for example its files were removed); start a new one.
          return false;
        }
      };

      let sessionId = conversation.acpSessionId;
      const resumed = Boolean(
        sessionId &&
          init.agentCapabilities?.loadSession &&
          (await loaded(sessionId))
      );
      if (!resumed) {
        const created = await agent.request<NewSessionResponse>(
          methods.agent.session.new,
          {
            cwd: workingDirectory,
            mcpServers,
            _meta: ISOLATED_SESSION_META,
          }
        );
        sessionId = created.sessionId;
        store.setSessionId(conversationId, sessionId);
      }

      // The user's own agent settings may skip approvals; this session always asks first.
      await agent.request(methods.agent.session.setMode, {
        sessionId,
        modeId: 'default',
      });

      const activeSessionId = sessionId as string;
      const state: Running = {
        process: child,
        gate,
        sessionId: activeSessionId,
        // A new session has not seen the instructions yet.
        firstTurn: !resumed,
        busy: false,
        permissions,
        close,
        cancel: async () => {
          await agent.notify(methods.agent.session.cancel, {
            sessionId: activeSessionId,
          });
        },
        prompt: async (input, turnId) => {
          const build = createTranscriptBuilder(turnId);
          onUpdate = (update) => {
            const patch = build(update);
            if (patch) record(conversationId, patch);
          };
          state.busy = true;
          emit({ type: 'status', conversationId, status: 'working' });
          try {
            const response = await agent.request<PromptResponse>(
              methods.agent.session.prompt,
              {
                sessionId: activeSessionId,
                prompt: buildPrompt(input, {
                  workspaceUrl: conversation.workspaceUrl,
                  firstTurn: state.firstTurn,
                }),
              }
            );
            state.firstTurn = false;
            return response.stopReason;
          } finally {
            state.busy = false;
            onUpdate = () => undefined;
            emit({ type: 'status', conversationId, status: 'ready' });
          }
        },
      };

      child.once('exit', (code) => {
        running.delete(conversationId);
        void gate.close();
        emit({
          type: 'status',
          conversationId,
          status: code === 0 || code === null ? 'stopped' : 'error',
          message: code ? stderrTail.trim().split('\n').pop() : undefined,
        });
      });

      emit({ type: 'status', conversationId, status: 'ready' });
      return state;
    } catch (error) {
      close();
      const message = error instanceof Error ? error.message : String(error);
      emit({
        type: 'status',
        conversationId,
        status: 'error',
        message: stderrTail.trim().split('\n').pop() || message,
      });
      throw error;
    }
  };

  // Each agent process holds hundreds of MB; keep only the ones still answering.
  const closeIdleExcept = async (conversationId: string) => {
    await Promise.all(
      [...running].map(async ([id, session]) => {
        if (id === conversationId) return;
        const state = await session.catch(() => null);
        if (state && !state.busy && running.get(id) === session) {
          running.delete(id);
          state.close();
        }
      })
    );
  };

  const get = (conversationId: string) => {
    let session = running.get(conversationId);
    if (!session) {
      void closeIdleExcept(conversationId);
      session = start(conversationId);
      session.catch(() => running.delete(conversationId));
      running.set(conversationId, session);
    }
    return session;
  };

  return {
    prompt: async (conversationId: string, input: PromptInput) => {
      // The message shows at once, while the agent process may still be starting.
      const turnId = randomUUID();
      record(conversationId, {
        kind: 'user',
        ref: `user:${turnId}`,
        text: input.text,
        data: input.links?.length ? { links: input.links } : undefined,
        mode: 'replace',
      });
      return (await get(conversationId)).prompt(input, turnId);
    },
    cancel: async (conversationId: string) => {
      const session = running.get(conversationId);
      if (session) await (await session).cancel();
    },
    respondToPermission: async (
      conversationId: string,
      requestId: string,
      optionId: string | null
    ) => {
      const session = running.get(conversationId);
      (await session)?.permissions.get(requestId)?.(optionId);
    },
    close: async (conversationId: string) => {
      const session = running.get(conversationId);
      running.delete(conversationId);
      (await session?.catch(() => null))?.close();
    },
    closeAll: async () => {
      const sessions = [...running.values()];
      running.clear();
      await Promise.all(
        sessions.map(async (session) =>
          (await session.catch(() => null))?.close()
        )
      );
    },
  };
};

export type AgentManager = ReturnType<typeof createAgentManager>;
