import type { Server } from '../servers/common';

/** A personal access token; `token` is encrypted with the OS keychain, in base64. */
export type AgentCredentials = {
  userId: string;
  token: string;
};

export const AGENT_CREDENTIALS_SAVED = 'agent/credentials-saved';
export const AGENT_ACTIVITY_CHANGED = 'agent/activity-changed';
export const AGENT_SETTINGS_CHANGED = 'agent/settings-changed';

/** The coding agents that the panel can run, each one installed by the user. */
export const AGENT_PROVIDERS = ['claude', 'codex', 'grok', 'opencode'] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];

export const AGENT_PROVIDER_NAMES: Record<AgentProvider, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  grok: 'Grok',
  opencode: 'OpenCode',
};

/** How much the agent may do before it asks the user, from the strictest to the freest. */
export const AGENT_RUNTIME_MODES = [
  'approval-required',
  'auto-accept-edits',
  'auto',
  'full-access',
] as const;
export type AgentRuntimeMode = (typeof AGENT_RUNTIME_MODES)[number];

/** The modes each agent can run in. Grok has no mode that only accepts edits. */
export const PROVIDER_RUNTIME_MODES: Record<
  AgentProvider,
  readonly AgentRuntimeMode[]
> = {
  claude: AGENT_RUNTIME_MODES,
  codex: AGENT_RUNTIME_MODES,
  grok: ['approval-required', 'auto', 'full-access'],
  opencode: AGENT_RUNTIME_MODES,
};

export type AgentProviderSettings = {
  enabled: boolean;
  /** The agent's executable; empty means the one found on PATH. */
  binaryPath: string;
  /** The agent's own configuration folder (CLAUDE_CONFIG_DIR, CODEX_HOME); empty means its default. Grok and OpenCode have none. */
  homePath: string;
  /** More arguments for the agent, as the user types them in a terminal. Grok and OpenCode have none. */
  launchArgs: string;
  /** Claude Code only: load the user's own setup (CLAUDE.md, settings, hooks, skills, plugins). Off when absent. */
  userSetup?: boolean;
};

/** A folder of code on this computer that the agent can read, with what it holds in the user's words. */
export type AgentCodeFolder = { path: string; about: string };

export type AgentSettings = {
  /** The folder where the agent runs; empty means the agent's own folder. */
  workingFolder: string;
  /** The folders of code that the agent checks for questions about their projects. */
  codeFolders: AgentCodeFolder[];
  /** The prompts a new conversation offers, one per entry; absent means the translated defaults. */
  starterPrompts?: string[];
  providers: Record<AgentProvider, AgentProviderSettings>;
  /** The agent and the mode of a new conversation. */
  defaultProvider: AgentProvider;
  defaultRuntimeMode: AgentRuntimeMode;
  /** The models the user starred in the model picker, by agent and model value. */
  favoriteModels?: { provider: AgentProvider; model: string }[];
};

const providerDefaults = (enabled: boolean): AgentProviderSettings => ({
  enabled,
  binaryPath: '',
  homePath: '',
  launchArgs: '',
});

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  workingFolder: '',
  codeFolders: [],
  providers: {
    claude: providerDefaults(true),
    codex: providerDefaults(true),
    grok: providerDefaults(false),
    opencode: providerDefaults(false),
  },
  defaultProvider: 'claude',
  // Workspace messages from other people reach the agent, so it asks before it acts.
  defaultRuntimeMode: 'approval-required',
};

/** One limit of the agent's plan, such as its 5-hour session or its week. */
export type AgentUsageWindow = {
  kind: 'session' | 'weekly' | 'monthly';
  /** The model that this limit covers alone, by the agent's own name for it. */
  model?: string;
  usedPercent: number;
  /** Epoch milliseconds, or null when the agent does not say. */
  resetsAt: number | null;
};

/** What Settings shows about an agent besides whether it can start. */
export type AgentProviderDetails = {
  provider: AgentProvider;
  /** The newer version that the user can install, or null when the installed one is current or unknown. */
  update: { version: string; command: string } | null;
  /** Null when this login reports no limits or the check failed. */
  usage: AgentUsageWindow[] | null;
};

/** Whether an agent can start, from its version and login checks. */
export type AgentProviderStatus = {
  provider: AgentProvider;
  state: 'ready' | 'disabled' | 'not-installed' | 'not-authenticated' | 'error';
  version: string | null;
  /** How the agent logs in, by product name, such as "Claude Team Subscription"; null when unknown. */
  authLabel: string | null;
  /** What the user must do, in English, for a state other than ready. */
  message: string | null;
  /** For an agent that is turned off: true when its program is on this computer. */
  installed?: boolean;
};

/**
 * The conversations that need a mark in the UI, by id: a turn still running, a turn
 * that waits for the user's permission, or an answer that ended while no open view
 * showed its conversation.
 */
export type AgentActivity = Record<
  string,
  { workspaceUrl: Server['url']; state: 'working' | 'waiting' | 'unread' }
>;

export type AgentActionTypeToPayloadMap = {
  [AGENT_CREDENTIALS_SAVED]: {
    url: Server['url'];
    agentCredentials: AgentCredentials | undefined;
  };
  [AGENT_ACTIVITY_CHANGED]: AgentActivity;
  [AGENT_SETTINGS_CHANGED]: Partial<AgentSettings>;
};

export type AgentConversation = {
  id: string;
  workspaceUrl: string;
  title: string;
  agent: AgentProvider;
  runtimeMode: AgentRuntimeMode;
  /** The model of the last prompt, as the agent names it. */
  model: string | null;
  /** When the user pinned the conversation to the top of the list, or null. */
  pinnedAt: number | null;
  /** The room or thread open in the workspace view at the first prompt. */
  place: AgentPromptView | null;
  createdAt: number;
  updatedAt: number;
};

/** A conversation whose prompts or answers contain a search term. */
export type AgentConversationMatch = {
  conversationId: string;
  /** The text around the first match, on one line. */
  snippet: string;
};

export type AgentEntryKind =
  | 'user'
  | 'agent'
  | 'thought'
  | 'tool'
  | 'permission'
  | 'error';

/** What went wrong with the agent, for a message that says what to do. */
export type AgentErrorKind =
  | 'login'
  | 'model'
  | 'token'
  | 'access'
  | 'mcpOff'
  | 'network'
  | 'rateLimit'
  | 'tooLong'
  | 'folder'
  | 'workspace'
  | 'notice'
  | 'other';

/** Why the workspace refuses the agent: its token, the user's `access-mcp` permission, or MCP itself. */
export type AgentWorkspaceRefusal = Extract<
  AgentErrorKind,
  'token' | 'access' | 'mcpOff'
>;

export type AgentEntry = {
  kind: AgentEntryKind;
  ref: string | null;
  text: string;
  data: unknown;
  createdAt: number;
};

export type AgentPermissionOption = {
  optionId: string;
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
  name: string;
};

export type AgentStatus =
  | 'starting'
  | 'ready'
  | 'working'
  | 'waiting'
  | 'stopped'
  | 'error';

/** A user or a room the user picked with `@` or `#` in the composer. */
export type AgentPresence = 'online' | 'away' | 'busy' | 'offline';

export type AgentMention =
  | {
      kind: 'user';
      id: string;
      username: string;
      name?: string;
      status?: AgentPresence;
    }
  | {
      kind: 'room';
      id: string;
      name: string;
      fname?: string;
      /** `c` for a public room, `p` for a private one. */
      type: 'c' | 'p';
      team?: boolean;
    };

/** What the card of a person named in an answer shows. */
export type AgentUserCard = {
  username: string;
  name?: string;
  status?: AgentPresence;
  statusText?: string;
  /** Hours from UTC of the person's clock. */
  utcOffset?: number;
  /** The avatar as a data URL; null when it does not load. */
  avatar: string | null;
  /** Opens the direct message with the person in the workspace view; absent when the user cannot open one. */
  directMessageUrl?: string;
};

/** One message from the composer. */
export type AgentPromptInput = {
  text: string;
  links: string[];
  /** Data URLs of the images the user attached. */
  images: string[];
  mentions: AgentMention[];
  /** The room or thread open in the workspace view, which "this thread" or "here" means. */
  view?: AgentPromptView;
};

export type AgentPromptView = {
  /** A link that `viewLinkOf` made. */
  link: string;
  /** What the panel shows for it, such as "#general"; the agent does not get it. */
  label: string;
};

/** The most images one message can carry. */
export const MAX_PROMPT_IMAGES = 10;

/** A choice the agent offers for its sessions, such as the model or its effort. */
export type AgentConfigOption = {
  id: string;
  name: string;
  /** ACP category, such as `model`, `thought_level` or `speed`. */
  category: string;
  /** Why the option is limited, such as Fast mode on a plan that does not have it. */
  description?: string | null;
  currentValue: string;
  options: { value: string; name: string; description?: string | null }[];
};

/** A change to one transcript row, for the store and the panel. */
export type AgentEntryPatch = {
  kind: AgentEntryKind;
  ref: string;
  text: string;
  data?: unknown;
  mode: 'append' | 'replace';
};

/** What the user must install or do before the agent can start. */
export type AgentSetupProblem = 'claude' | 'claude-broken' | 'node' | 'login';

/** What the main process tells the panel while an agent works. */
export type AgentPanelEvent =
  | { type: 'deleted'; conversationId: string }
  /** The user changed the title or the pin of a conversation. */
  | { type: 'updated'; conversationId: string }
  /** The user chose Rename in the conversation menu of this view. */
  | { type: 'rename'; conversationId: string }
  | { type: 'entry'; conversationId: string; patch: AgentEntryPatch }
  | {
      type: 'status';
      conversationId: string;
      status: AgentStatus;
      message?: string;
      errorKind?: AgentErrorKind;
    }
  | { type: 'config'; provider: AgentProvider; options: AgentConfigOption[] };

/** What "Send to agent" hands to the panel. */
export type AgentHandOff = {
  workspaceUrl: string;
  links: string[];
  quote?: string;
  /** Opens this conversation, for example from a notification, and leaves the composer as it is. */
  conversationId?: string;
};

/** The added workspace that a link points into, if any. The longest path wins when several match. */
export const findWorkspaceOf = (link: URL, workspaceUrls: string[]) =>
  [...workspaceUrls]
    .sort((a, b) => new URL(b).pathname.length - new URL(a).pathname.length)
    .find((workspaceUrl) => {
      const workspace = new URL(workspaceUrl);
      const base = workspace.pathname.endsWith('/')
        ? workspace.pathname
        : `${workspace.pathname}/`;
      return (
        link.origin === workspace.origin && `${link.pathname}/`.startsWith(base)
      );
    });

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
  let room: string;
  try {
    room = decodeURIComponent(match[2]);
  } catch {
    // A lone `%` in a room name makes decodeURIComponent throw URIError.
    return { error: 'This is not a valid link.' };
  }
  return {
    roomType: match[1] as ParsedLink['roomType'],
    room,
    threadId: match[3],
    messageId: url.searchParams.get('msg') ?? undefined,
  };
};

/**
 * The room or thread that a page of the workspace shows, as a link the agent can open.
 * Undefined for a page that is not a room, such as Home or Administration.
 */
export const viewLinkOf = (
  pageUrl: string | undefined,
  workspaceUrl: string
): string | undefined => {
  if (!pageUrl) return undefined;
  const link = parseWorkspaceLink(pageUrl, workspaceUrl);
  if ('error' in link) return undefined;
  const thread = link.threadId
    ? `/thread/${encodeURIComponent(link.threadId)}`
    : '';
  return new URL(
    `${link.roomType}/${encodeURIComponent(link.room)}${thread}`,
    workspaceUrl.replace(/\/?$/, '/')
  ).href;
};

/**
 * The message element of the web client. An image in a message carries the file ID in
 * its own `data-id`, so a plain `[data-id]` can name the file instead of the message.
 */
export const MESSAGE_ELEMENT = '[role="listitem"][data-id]';

/**
 * The link for what the user right-clicked: the message under the cursor when there is
 * one, else a workspace link under the cursor, else the room that is open.
 */
export const linkForContextMenu = ({
  pageUrl,
  messageId,
  linkUrl,
}: {
  pageUrl: string;
  messageId?: string | null;
  linkUrl?: string;
}): string => {
  const page = new URL(pageUrl);
  if (messageId) {
    const link = new URL(page.pathname, page.origin);
    link.searchParams.set('msg', messageId);
    return link.href;
  }
  if (linkUrl) {
    try {
      if (new URL(linkUrl).origin === page.origin) return linkUrl;
    } catch {
      // Not a URL: fall back to the open room.
    }
  }
  return new URL(page.pathname, page.origin).href;
};

export type AgentImageResolution =
  | {
      kind: 'loaded';
      dataUrl: string;
      url: string;
      /** The image is not on the workspace, so the user approved its URL. */
      external: boolean;
      seen: boolean;
    }
  | { kind: 'ask'; url: string; seen: boolean }
  | { kind: 'failed'; url: string; reason: string };
