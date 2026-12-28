import type { ChildProcess } from 'node:child_process';
import { Readable, Writable } from 'node:stream';

import type {
  ContentBlock,
  LoadSessionResponse,
  McpServer,
  NewSessionResponse,
  PromptResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionConfigOption,
  SessionModeState,
  SessionNotification,
  SetSessionConfigOptionResponse,
  StopReason,
} from '@agentclientprotocol/sdk/unstable';
// The stable entry refuses an update that is not in the stable protocol, such as a suggestion.
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  // eslint-disable-next-line import/no-unresolved -- the resolver does not read "exports"
} from '@agentclientprotocol/sdk/unstable';

import type { AgentRuntimeMode } from '../common';
import { askFormQuestions } from './questions';

export type SessionParams = {
  cwd: string;
  mcpServers: McpServer[];
  _meta?: Record<string, unknown>;
};

export type SessionSetup = {
  configOptions?: SessionConfigOption[] | null;
  modes?: SessionModeState | null;
};

/** What the manager needs from an agent, in the shapes of the Agent Client Protocol. */
export type AgentConnection = {
  /**
   * `suggestReplies` asks for the user's next message after each answer, from an agent that can.
   * `askQuestions` lets the agent ask a question with options, which the user answers on a card.
   */
  initialize: (options?: {
    suggestReplies?: boolean;
    askQuestions?: boolean;
  }) => Promise<{ loadSession: boolean; images: boolean }>;
  newSession: (
    params: SessionParams
  ) => Promise<SessionSetup & { sessionId: string }>;
  /** Rejects when the agent lost the session. */
  loadSession: (
    params: SessionParams & { sessionId: string }
  ) => Promise<SessionSetup>;
  /**
   * Makes the session ask as the mode says. `restart` means the agent takes the mode
   * only when it starts, so the manager starts a new session with it. `next-turn` means
   * the running turn keeps the mode it started with.
   */
  applyRuntimeMode: (
    sessionId: string,
    mode: AgentRuntimeMode,
    setup: SessionSetup
  ) => Promise<'applied' | 'next-turn' | 'restart'>;
  setConfigOption: (
    sessionId: string,
    configId: string,
    value: string
  ) => Promise<SessionConfigOption[] | null | undefined>;
  prompt: (sessionId: string, prompt: ContentBlock[]) => Promise<StopReason>;
  /** Shortens the session's context in place. False when the agent cannot compact. */
  compact: (sessionId: string) => Promise<boolean>;
  cancel: (sessionId: string) => Promise<void>;
  close: () => void;
};

export type ConnectionHandlers = {
  onUpdate: (update: SessionNotification['update']) => void;
  requestPermission: (
    params: RequestPermissionRequest,
    signal: AbortSignal
  ) => Promise<RequestPermissionResponse>;
};

export type AcpModes =
  /** The agent's session mode for each runtime mode. */
  | { kind: 'session'; ids: Record<AgentRuntimeMode, string> }
  /** The agent took its mode from its launch arguments. */
  | { kind: 'launch'; mode: AgentRuntimeMode };

/** Talks the Agent Client Protocol with an agent process over its stdio. */
export const connectAcp = (
  child: ChildProcess,
  handlers: ConnectionHandlers,
  modes?: AcpModes,
  /** Extra `_meta` that an agent reads on these requests. */
  meta: {
    initialize?: Record<string, unknown>;
    cancel?: Record<string, unknown>;
  } = {}
): AgentConnection => {
  // The slash commands the agent offers; `/compact` is sent only when it is one of them.
  const commands = new Set<string>();
  const app = client({ name: 'Rocket.Chat Desktop' })
    .onNotification(methods.client.session.update, ({ params }) => {
      if (params.update.sessionUpdate === 'available_commands_update') {
        commands.clear();
        for (const { name } of params.update.availableCommands) {
          commands.add(name);
        }
      }
      handlers.onUpdate(params.update);
    })
    .onRequest(methods.client.session.requestPermission, ({ params, signal }) =>
      handlers.requestPermission(params, signal)
    )
    .onRequest(methods.client.elicitation.create, ({ params, signal }) =>
      askFormQuestions(params, handlers.requestPermission, signal)
    );
  const connection = app.connect(
    ndJsonStream(
      Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>,
      Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>
    )
  );
  const { agent } = connection;
  return {
    initialize: async ({
      suggestReplies = false,
      askQuestions = false,
    } = {}) => {
      const init = await agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          // Without it, the adapter writes its notices into the answer as markdown.
          session: {
            notices: {},
            ...(suggestReplies && { promptSuggestions: {} }),
          },
          // Without it, the agent asks its questions in the answer text.
          ...(askQuestions && { elicitation: { form: {} } }),
        },
        ...(meta.initialize && { _meta: meta.initialize }),
      });
      return {
        loadSession: Boolean(init.agentCapabilities?.loadSession),
        images: Boolean(init.agentCapabilities?.promptCapabilities?.image),
      };
    },
    newSession: (params) =>
      agent.request<NewSessionResponse>(methods.agent.session.new, params),
    loadSession: (params) =>
      agent.request<LoadSessionResponse>(methods.agent.session.load, params),
    applyRuntimeMode: async (sessionId, mode, setup) => {
      if (modes?.kind === 'launch') {
        return modes.mode === mode ? 'applied' : 'restart';
      }
      const modeId = modes?.ids[mode];
      // An agent without this mode keeps its own; a custom agent has no mapping.
      if (
        modeId &&
        setup.modes?.availableModes.some(({ id }) => id === modeId)
      ) {
        await agent.request(methods.agent.session.setMode, {
          sessionId,
          modeId,
        });
      }
      return 'applied';
    },
    setConfigOption: async (sessionId, configId, value) =>
      (
        await agent.request<SetSessionConfigOptionResponse>(
          methods.agent.session.setConfigOption,
          { sessionId, configId, value }
        )
      ).configOptions,
    prompt: async (sessionId, prompt) =>
      (
        await agent.request<PromptResponse>(methods.agent.session.prompt, {
          sessionId,
          prompt,
        })
      ).stopReason,
    compact: async (sessionId) => {
      if (!commands.has('compact')) return false;
      await agent.request<PromptResponse>(methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: 'text', text: '/compact' }],
      });
      return true;
    },
    cancel: (sessionId) =>
      agent.notify(methods.agent.session.cancel, {
        sessionId,
        ...(meta.cancel && { _meta: meta.cancel }),
      }),
    close: () => connection.close(),
  };
};
