import type { Server } from '../servers/common';

/** A personal access token; `token` is encrypted with the OS keychain, in base64. */
export type AgentCredentials = {
  userId: string;
  token: string;
};

export const AGENT_CREDENTIALS_SAVED = 'agent/credentials-saved';
export const AGENT_ACTIVITY_CHANGED = 'agent/activity-changed';
export const AGENT_SETTINGS_CHANGED = 'agent/settings-changed';

/** What the agent may use beyond the workspace; everything is off until a developer turns it on. */
export type AgentSettings = {
  /** Claude Code's built-in tools: shell, files, web and subagents. */
  claudeCodeTools: boolean;
  /** The connectors of the user's claude.ai account. */
  claudeAiConnectors: boolean;
  /** The folder where the built-in tools run; empty means the agent's own folder. */
  workingFolder: string;
  /** The prompts a new conversation offers, one per entry; absent means the translated defaults. */
  starterPrompts?: string[];
};

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  claudeCodeTools: false,
  claudeAiConnectors: false,
  workingFolder: '',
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
  agent: string;
  /** The model of the last prompt, as the agent names it. */
  model: string | null;
  /** When the user pinned the conversation to the top of the list, or null. */
  pinnedAt: number | null;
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
  | 'network'
  | 'rateLimit'
  | 'folder'
  | 'workspace'
  | 'notice'
  | 'other';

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
};

/** The most images one message can carry. */
export const MAX_PROMPT_IMAGES = 10;

/** A choice the agent offers for its sessions, such as the model or its effort. */
export type AgentConfigOption = {
  id: string;
  name: string;
  /** ACP category, such as `model`, `thought_level` or `speed`. */
  category: string;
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

/** What the main process tells the panel while an agent works. */
/** What the user must install or do before the agent can start. */
export type AgentSetupProblem = 'claude' | 'claude-broken' | 'node' | 'login';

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
  | { type: 'config'; options: AgentConfigOption[] };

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
