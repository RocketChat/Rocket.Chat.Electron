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

/**
 * Follows a status change of one conversation: a running turn marks it working, and
 * a turn that ends marks it unread unless an open view shows it.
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
  if (RUNNING.has(status)) {
    return activity[conversationId]?.state === 'working'
      ? activity
      : { ...activity, [conversationId]: { workspaceUrl, state: 'working' } };
  }
  // "ready" after "starting" only means the agent process is up; the turn goes on.
  const endsTurn =
    previous === 'working' || (previous === 'starting' && status !== 'ready');
  if (!endsTurn) return activity;
  return isViewed
    ? withoutConversation(activity, conversationId)
    : { ...activity, [conversationId]: { workspaceUrl, state: 'unread' } };
};
