import type { AgentActivity, AgentStatus } from '../common';

const RUNNING = new Set<AgentStatus>(['starting', 'working']);

export const withoutConversation = (
  activity: AgentActivity,
  conversationId: string
): AgentActivity => {
  if (!(conversationId in activity)) return activity;
  const { [conversationId]: _removed, ...rest } = activity;
  return rest;
};

// "ready" after "starting" only means the agent process is up; the turn goes on.
const endsTurn = (previous: AgentStatus | undefined, status: AgentStatus) =>
  previous === 'working' ||
  previous === 'waiting' ||
  (previous === 'starting' && status !== 'ready');

export type AgentTurnNotice = 'answered' | 'waiting' | 'failed';

/** What the user should hear about a status change: an answer, a question or a failure. */
export const turnNotice = (
  previous: AgentStatus | undefined,
  status: AgentStatus
): AgentTurnNotice | null => {
  if (status === 'waiting') return previous === 'waiting' ? null : 'waiting';
  if (RUNNING.has(status) || !endsTurn(previous, status)) return null;
  return status === 'ready' ? 'answered' : 'failed';
};

/**
 * Follows a status change of one conversation: a running turn marks it working, a
 * permission request marks it waiting, and a turn that ends marks it unread unless an
 * open view shows it.
 */
export const nextAgentActivity = (
  activity: AgentActivity,
  {
    conversationId,
    workspaceUrl,
    previous,
    status,
    isViewed,
  }: {
    conversationId: string;
    workspaceUrl: string;
    previous: AgentStatus | undefined;
    status: AgentStatus;
    isViewed: boolean;
  }
): AgentActivity => {
  if (RUNNING.has(status) || status === 'waiting') {
    const state = status === 'waiting' ? 'waiting' : 'working';
    return activity[conversationId]?.state === state
      ? activity
      : { ...activity, [conversationId]: { workspaceUrl, state } };
  }
  if (!endsTurn(previous, status)) return activity;
  return isViewed
    ? withoutConversation(activity, conversationId)
    : { ...activity, [conversationId]: { workspaceUrl, state: 'unread' } };
};
