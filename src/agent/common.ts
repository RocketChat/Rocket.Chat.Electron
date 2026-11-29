import type { Server } from '../servers/common';

/** A personal access token; `token` is encrypted with the OS keychain when it can be. */
export type AgentCredentials = {
  userId: string;
  token: string;
  encrypted: boolean;
};

export const AGENT_CREDENTIALS_SAVED = 'agent/credentials-saved';

export type AgentActionTypeToPayloadMap = {
  [AGENT_CREDENTIALS_SAVED]: {
    url: Server['url'];
    agentCredentials: AgentCredentials | undefined;
  };
};

export type AgentConversation = {
  id: string;
  workspaceUrl: string;
  title: string;
  agent: string;
  createdAt: number;
  updatedAt: number;
};

export type AgentEntryKind =
  | 'user'
  | 'agent'
  | 'thought'
  | 'tool'
  | 'permission';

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
  | 'stopped'
  | 'error';

/** What the main process tells the panel while an agent works. */
export type AgentPanelEvent =
  | {
      type: 'entry';
      conversationId: string;
      patch: {
        kind: AgentEntryKind;
        ref: string;
        text: string;
        data?: unknown;
        mode: 'append' | 'replace';
      };
    }
  | {
      type: 'permission';
      conversationId: string;
      requestId: string;
      title: string;
      options: AgentPermissionOption[];
    }
  | {
      type: 'status';
      conversationId: string;
      status: AgentStatus;
      message?: string;
    };

/** What "Send to agent" hands to the panel. */
export type AgentHandOff = {
  workspaceUrl: string;
  links: string[];
  quote?: string;
};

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
