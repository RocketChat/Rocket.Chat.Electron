import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';

import type {
  LoadSessionResponse,
  NewSessionResponse,
  PromptResponse,
  SessionConfigOption,
  SetSessionConfigOptionResponse,
} from '@agentclientprotocol/sdk';
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
} from '@agentclientprotocol/sdk';

import type {
  AgentConfigOption,
  AgentErrorKind,
  AgentEntryPatch as EntryPatch,
  AgentPanelEvent,
  AgentPermissionOption,
  AgentSettings,
} from '../common';
import { DEFAULT_AGENT_SETTINGS } from '../common';
import { claudeCodeCommand } from './claudeCode';
import { agentErrorKind, noticeRow } from './errors';
import type { GateServer } from './gate';
import {
  createCoreMcpUpstream,
  createGate,
  createRestHistoryReader,
  startGateServer,
} from './gate';
import type { AgentStore } from './store';
import type { PromptInput, SessionUpdate } from './transcript';
import {
  buildPrompt,
  createTranscriptBuilder,
  promptImages,
} from './transcript';

export type WorkspaceCredentials = {
  workspaceUrl: string;
  userId: string;
  token: string;
};

export type AgentCommand = {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
};

export type AgentEvent = Exclude<
  AgentPanelEvent,
  { type: 'deleted' | 'updated' | 'rename' }
>;

const MCP_SERVER_NAME = 'rocketchat';

/**
 * What a new session may use besides the workspace, from the Developer Mode agent
 * settings. The user's own Claude settings (Remote Control, hooks, plugins, personal
 * MCP servers) never load. With every switch off the session sees only this workspace.
 */
export const sessionAccess = (settings: AgentSettings, agentFolder: string) => {
  const folder = settings.workingFolder.trim();
  return {
    cwd: settings.claudeCodeTools && folder ? folder : agentFolder,
    meta: {
      claudeCode: {
        options: {
          settingSources: [],
          // An empty list removes every built-in tool: shell, files, web and subagents.
          ...(settings.claudeCodeTools ? {} : { tools: [] }),
        },
      },
    },
    // The claude.ai connectors (calendar, docs and others) can write outside this workspace.
    env: settings.claudeAiConnectors
      ? {}
      : { ENABLE_CLAUDEAI_MCP_SERVERS: 'false' },
  };
};

// The picker offers the model and its effort. The mode stays "ask first", and
// workflows that start many agents stay off: this assistant only reads the workspace.
const SHOWN_CONFIG_CATEGORIES = new Set(['model', 'thought_level']);

const shownConfig = (
  options: SessionConfigOption[] | null | undefined
): AgentConfigOption[] =>
  (options ?? []).flatMap((option) =>
    option.type === 'select' &&
    SHOWN_CONFIG_CATEGORIES.has(option.category ?? '')
      ? [
          {
            id: option.id,
            name: option.name,
            category: option.category ?? '',
            currentValue: option.currentValue,
            options: option.options
              .flatMap((item) => ('group' in item ? item.options : [item]))
              .map(({ value, name, description }) => ({
                value,
                name,
                description,
              })),
          },
        ]
      : []
  );

const isOffered = (option: AgentConfigOption | undefined, value: string) =>
  Boolean(option?.options.some((item) => item.value === value));

// The default entry names the model it stands for in its description.
const modelName = (config: AgentConfigOption[]) => {
  const option = config.find(({ category }) => category === 'model');
  const item = option?.options.find(
    ({ value }) => value === option.currentValue
  );
  if (!item) return null;
  return (item.value === 'default' && item.description) || item.name;
};

const CONFIG_CHOICES = 'agent.config';
const CONFIG_OPTIONS = 'agent.configOptions';

type Running = {
  firstTurn: boolean;
  close: () => void;
  prompt: (input: PromptInput, turnId: string) => Promise<string>;
  cancel: () => Promise<void>;
  applyChoices: () => Promise<void>;
  permissions: Map<string, (optionId: string | null) => void>;
};

/** Runs one local agent per open conversation and records what it does. */
export const createAgentManager = ({
  store,
  workingDirectory,
  getCredentials,
  emit,
  getCommand = claudeCodeCommand,
  getSettings = () => DEFAULT_AGENT_SETTINGS,
}: {
  store: AgentStore;
  workingDirectory: string;
  getCredentials: (workspaceUrl: string) => Promise<WorkspaceCredentials>;
  emit: (event: AgentEvent) => void;
  getCommand?: () => Promise<AgentCommand>;
  getSettings?: () => AgentSettings;
}) => {
  const running = new Map<string, Promise<Running>>();
  // Conversations with a turn in progress, from the user's message to the answer's end.
  const turns = new Set<string>();
  // Conversations whose session ends when its turn ends, because it started with old settings.
  const retiring = new Set<string>();

  // The user's choices apply to every session; the last options an agent offered let the
  // picker show before a session starts.
  const choices = () =>
    store.getSetting<Record<string, string>>(CONFIG_CHOICES) ?? {};
  const publishConfig = (options: AgentConfigOption[]) => {
    store.setSetting(CONFIG_OPTIONS, options);
    emit({ type: 'config', options });
  };

  const currentConfig = (): AgentConfigOption[] => {
    const saved = choices();
    return (store.getSetting<AgentConfigOption[]>(CONFIG_OPTIONS) ?? []).map(
      (option) =>
        isOffered(option, saved[option.id])
          ? { ...option, currentValue: saved[option.id] }
          : option
    );
  };

  const record = (conversationId: string, patch: EntryPatch) => {
    store.putEntry({ conversationId, ...patch });
    emit({ type: 'entry', conversationId, patch });
  };

  // `isCurrent` tells whether this session is still the conversation's one: a closed
  // or replaced session reports nothing more.
  const start = async (
    conversationId: string,
    isCurrent: () => boolean
  ): Promise<Running> => {
    const conversation = store.getConversation(conversationId);
    if (!conversation) throw new Error('Conversation not found');
    emit({ type: 'status', conversationId, status: 'starting' });
    // The status marks the conversation; the transcript row says what failed and keeps the raw text.
    const report = (errorKind: AgentErrorKind, message: string) => {
      if (!isCurrent()) return;
      emit({
        type: 'status',
        conversationId,
        status: 'error',
        message,
        errorKind,
      });
      record(conversationId, {
        kind: 'error',
        ref: `error:${randomUUID()}`,
        text: message,
        data: { errorKind },
        mode: 'replace',
      });
    };
    // Without the workspace tools, Claude would answer from its own knowledge, so the
    // turn stops and the next prompt starts a new session that checks the workspace again.
    let workspaceDown: Error | undefined;
    let stopTurn: () => void = () => undefined;
    const dropWorkspace = (errorKind: AgentErrorKind, detail: string) => {
      if (workspaceDown) return;
      workspaceDown = new Error(detail);
      report(errorKind, detail);
      if (isCurrent()) running.delete(conversationId);
      stopTurn();
    };
    const fail = (error: unknown, detail?: string) => {
      if (workspaceDown && error === workspaceDown) return;
      const kind = agentErrorKind(error);
      report(
        kind === 'other' && detail ? agentErrorKind(detail) : kind,
        detail || (error instanceof Error ? error.message : String(error))
      );
    };

    let gate: GateServer;
    let command: AgentCommand;
    let userId: string;
    const access = sessionAccess(getSettings(), workingDirectory);
    try {
      command = await getCommand();
      const credentials = await getCredentials(conversation.workspaceUrl);
      ({ userId } = credentials);
      if (access.cwd === workingDirectory) {
        mkdirSync(workingDirectory, { recursive: true });
      } else if (
        !path.isAbsolute(access.cwd) ||
        !statSync(access.cwd, { throwIfNoEntry: false })?.isDirectory()
      ) {
        throw new Error(
          `The agent's working folder "${access.cwd}" is not a folder on this computer. Change it in Settings > Agent.`
        );
      }
      // Each read asks for the credentials again and reads with them, so a logout or
      // another user in the workspace stops the session's reads, and a new token applies.
      const checkAccount = async () => {
        const current = await getCredentials(conversation.workspaceUrl);
        if (current.userId !== userId) {
          throw new Error('This conversation belongs to another user.');
        }
        return current;
      };
      gate = await startGateServer(
        createGate({
          upstream: async (request) =>
            createCoreMcpUpstream({
              ...(await checkAccount()),
              onRejected: (detail) => dropWorkspace('token', detail),
            })(request),
          workspaceUrl: conversation.workspaceUrl,
          onSeenUrls: (urls) => store.addSeenUrls(conversationId, urls),
          onSeenPeople: (people) => store.addSeenPeople(conversationId, people),
          readHistoryOverRest: async (...args) =>
            createRestHistoryReader(await checkAccount())(...args),
        })
      );
    } catch (error) {
      fail(error);
      throw error;
    }

    const child = spawn(command.command, command.args, {
      cwd: access.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...(command.env ?? process.env), ...access.env },
      shell: process.platform === 'win32',
      windowsHide: true,
    });
    let stderrTail = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-2000);
    });
    // A missing command emits only `error`; unhandled, it would end the main process. On
    // Windows the command runs in a shell, which reports a missing command and exits.
    const spawnFailed = new Promise<never>((_, reject) => {
      child.once('error', reject);
      child.once('close', (code) =>
        reject(
          new Error(
            stderrTail.trim().replace(/\s+/g, ' ') ||
              `The agent stopped before it started (exit code ${code}).`
          )
        )
      );
    });
    spawnFailed.catch(() => undefined);

    const permissions = new Map<string, (optionId: string | null) => void>();
    let onUpdate: (update: SessionUpdate) => void = () => undefined;

    const app = client({ name: 'Rocket.Chat Desktop' })
      .onNotification(methods.client.session.update, ({ params }) => {
        if (params.update.sessionUpdate === 'config_option_update') {
          publishConfig(shownConfig(params.update.configOptions));
          return;
        }
        if (params.update.sessionUpdate === 'notice') {
          const { errorKind, text } = noticeRow(params.update, MCP_SERVER_NAME);
          if (errorKind === 'workspace') {
            dropWorkspace(errorKind, text);
          } else if (isCurrent()) {
            record(conversationId, {
              kind: 'error',
              ref: `notice:${randomUUID()}`,
              text,
              data: { errorKind },
              mode: 'replace',
            });
          }
          return;
        }
        onUpdate(params.update as SessionUpdate);
      })
      .onRequest(
        methods.client.session.requestPermission,
        async ({ params, signal }) => {
          const requestId = randomUUID();
          const title = params.toolCall?.title ?? 'The agent wants to act';
          const options = params.options as AgentPermissionOption[];
          // The gate itself refuses every write, so reads through it need no extra approval.
          // Only the tool name proves that a call goes through the gate: the agent writes
          // the title, and the title of a shell command is the command text.
          const toolName = (params.toolCall as { name?: unknown } | undefined)
            ?.name;
          const gateRead =
            typeof toolName === 'string' &&
            toolName.startsWith(`mcp__${MCP_SERVER_NAME}__`)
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
          emit({ type: 'status', conversationId, status: 'waiting' });
          const optionId = await new Promise<string | null>((resolve) => {
            permissions.set(requestId, resolve);
            // The agent withdraws the question when its turn ends.
            signal.addEventListener('abort', () => resolve(null), {
              once: true,
            });
          });
          permissions.delete(requestId);
          // The turn goes on once the user has answered every request; a withdrawn
          // question means the turn ends instead.
          if (permissions.size === 0 && optionId !== null) {
            emit({ type: 'status', conversationId, status: 'working' });
          }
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
      const init = await Promise.race([
        agent.request(methods.agent.initialize, {
          protocolVersion: PROTOCOL_VERSION,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
            // Without it, the adapter writes its notices into Claude's answer as markdown.
            session: { notices: {} },
          },
        }),
        spawnFailed,
      ]);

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
          ({ configOptions } = await agent.request<LoadSessionResponse>(
            methods.agent.session.load,
            {
              sessionId,
              cwd: access.cwd,
              mcpServers,
              _meta: access.meta,
            }
          ));
          return true;
        } catch {
          // The agent lost this session (for example its files were removed); start a new one.
          return false;
        }
      };

      let sessionId = conversation.acpSessionId;
      let configOptions: SessionConfigOption[] | null | undefined;
      const resumed = Boolean(
        sessionId &&
          init.agentCapabilities?.loadSession &&
          (await loaded(sessionId))
      );
      if (!resumed) {
        const created = await agent.request<NewSessionResponse>(
          methods.agent.session.new,
          {
            cwd: access.cwd,
            mcpServers,
            _meta: access.meta,
          }
        );
        sessionId = created.sessionId;
        configOptions = created.configOptions;
        store.setSessionId(conversationId, sessionId);
      }

      // The user's own agent settings may skip approvals; this session always asks first.
      await agent.request(methods.agent.session.setMode, {
        sessionId,
        modeId: 'default',
      });

      const activeSessionId = sessionId as string;
      // Saved choices win over the agent's own values, also after a model change resets
      // the effort. They go in the agent's order, so the model comes before its effort.
      const setOption = (configId: string, value: string) =>
        agent.request<SetSessionConfigOptionResponse>(
          methods.agent.session.setConfigOption,
          { sessionId: activeSessionId, configId, value }
        );
      const applyChoices = async () => {
        const saved = choices();
        for (const { id } of shownConfig(configOptions)) {
          const option = shownConfig(configOptions).find(
            (item) => item.id === id
          );
          const value = saved[id];
          if (option?.currentValue === value || !isOffered(option, value))
            continue;
          try {
            // eslint-disable-next-line no-await-in-loop -- each choice changes the options the next one checks
            configOptions = (await setOption(id, value)).configOptions;
          } catch {
            // The agent refused this choice; it keeps its own value.
          }
        }
        // shortcut: fast mode stays off, also when the user's own agent settings turn it on; offer it in the picker when the product wants it.
        const speed = configOptions?.find(
          (option) => option.category === 'speed'
        );
        if (speed?.type === 'select' && speed.currentValue !== 'off') {
          try {
            configOptions = (await setOption(speed.id, 'off')).configOptions;
          } catch {
            // The agent refused; it keeps its own speed.
          }
        }
        if (configOptions) publishConfig(shownConfig(configOptions));
      };
      await applyChoices();

      const state: Running = {
        // A new session has not seen the instructions yet.
        firstTurn: !resumed,
        permissions,
        close,
        cancel: async () => {
          await agent.notify(methods.agent.session.cancel, {
            sessionId: activeSessionId,
          });
          // A question that waits for the user would keep the turn open.
          for (const resolve of permissions.values()) resolve(null);
        },
        applyChoices,
        prompt: async (input, turnId) => {
          if (
            input.images?.length &&
            !init.agentCapabilities?.promptCapabilities?.image
          ) {
            emit({
              type: 'status',
              conversationId,
              status: 'error',
              message: 'This agent cannot read images.',
            });
            return 'refusal';
          }
          // After the saved choices apply, so the first prompt records its model too.
          const model = modelName(currentConfig());
          if (model) store.setModel(conversationId, model);
          if (workspaceDown) throw workspaceDown;
          const build = createTranscriptBuilder(turnId);
          onUpdate = (update) => {
            const patch = build(update);
            if (patch) record(conversationId, patch);
          };
          stopTurn = () => {
            onUpdate = () => undefined;
            void state.cancel();
          };
          emit({ type: 'status', conversationId, status: 'working' });
          try {
            const response = await agent.request<PromptResponse>(
              methods.agent.session.prompt,
              {
                sessionId: activeSessionId,
                prompt: buildPrompt(input, {
                  workspaceUrl: conversation.workspaceUrl,
                  userId,
                  firstTurn: state.firstTurn,
                }),
              }
            );
            state.firstTurn = false;
            if (workspaceDown) throw workspaceDown;
            if (isCurrent()) {
              emit({ type: 'status', conversationId, status: 'ready' });
            }
            return response.stopReason;
          } catch (error) {
            fail(error);
            throw error;
          } finally {
            onUpdate = () => undefined;
            stopTurn = close;
            if (workspaceDown) close();
          }
        },
      };

      child.once('exit', (code) => {
        // Questions that wait for the user end with the process.
        for (const resolve of permissions.values()) resolve(null);
        void gate.close();
        // The workspace row already says why this session ended.
        if (workspaceDown) return;
        const current = isCurrent();
        if (current) running.delete(conversationId);
        // A newer session of this conversation reports its own status.
        if (!current && running.has(conversationId)) return;
        emit({
          type: 'status',
          conversationId,
          status: code === 0 || code === null ? 'stopped' : 'error',
          message: code ? stderrTail.trim().split('\n').pop() : undefined,
        });
      });

      if (workspaceDown) throw workspaceDown;
      // Between turns, a lost workspace ends the session at once.
      stopTurn = close;
      emit({ type: 'status', conversationId, status: 'ready' });
      return state;
    } catch (error) {
      close();
      fail(error, stderrTail.trim().split('\n').pop());
      throw error;
    }
  };

  // Each agent process holds hundreds of MB; keep only the ones still answering.
  const closeIdleExcept = async (conversationId?: string) => {
    await Promise.all(
      [...running].map(async ([id, session]) => {
        if (id === conversationId) return;
        const state = await session.catch(() => null);
        if (state && !turns.has(id) && running.get(id) === session) {
          running.delete(id);
          state.close();
        }
      })
    );
  };

  const get = (conversationId: string) => {
    const existing = running.get(conversationId);
    if (existing) return existing;
    void closeIdleExcept(conversationId);
    const session: Promise<Running> = start(
      conversationId,
      () => running.get(conversationId) === session
    );
    session.catch(() => {
      if (running.get(conversationId) === session) {
        running.delete(conversationId);
      }
    });
    running.set(conversationId, session);
    return session;
  };

  const close = async (conversationId: string) => {
    const session = running.get(conversationId);
    running.delete(conversationId);
    (await session?.catch(() => null))?.close();
  };

  const runTurn = async (conversationId: string, input: PromptInput) => {
    // The message shows at once, while the agent process may still be starting.
    const turnId = randomUUID();
    const { links = [], images = [] } = input;
    record(conversationId, {
      kind: 'user',
      ref: `user:${turnId}`,
      text: input.text,
      data:
        links.length || images.length
          ? {
              ...(links.length && { links }),
              ...(images.length && { images }),
            }
          : undefined,
      mode: 'replace',
    });
    return (await get(conversationId)).prompt(input, turnId);
  };

  return {
    prompt: async (conversationId: string, input: PromptInput) => {
      // Refuse an image Claude cannot read before the turn shows.
      promptImages(input.images ?? []);
      // A second turn would take over the updates of the one in progress.
      if (turns.has(conversationId)) {
        throw new Error('The agent is still answering in this conversation.');
      }
      turns.add(conversationId);
      try {
        return await runTurn(conversationId, input);
      } finally {
        turns.delete(conversationId);
        if (retiring.delete(conversationId)) await close(conversationId);
      }
    },
    /** The options for the picker, with the user's choices, before or during a session. */
    getConfig: currentConfig,
    setConfig: async (configId: string, value: string) => {
      store.setSetting(CONFIG_CHOICES, { ...choices(), [configId]: value });
      const sessions = await Promise.all(
        [...running.values()].map((session) => session.catch(() => null))
      );
      await Promise.all(sessions.map((session) => session?.applyChoices()));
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
    close,
    /**
     * Ends the sessions with no turn in progress now, and the others when their turn
     * ends; each starts again on the next prompt.
     */
    closeIdle: () => {
      for (const conversationId of turns) retiring.add(conversationId);
      return closeIdleExcept();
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
