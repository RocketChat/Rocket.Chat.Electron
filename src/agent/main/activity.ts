import type { AgentActivity, AgentSettings, AgentStatus } from '../common';

const RUNNING = new Set<AgentStatus>(['starting', 'working']);

export const withoutConversation = (
  activity: AgentActivity,
  conversationId: string
): AgentActivity => {
  if (!(conversationId in activity)) return activity;
  const { [conversationId]: _removed, ...rest } = activity;
  return rest;
};

/** Only the marks of `own` conversations in this workspace, as a user there could never clear another user's mark. */
export const withOwnMarks = (
  activity: AgentActivity,
  workspaceUrl: string,
  own: Set<string>
): AgentActivity => {
  const kept = Object.entries(activity).filter(
    ([id, entry]) => entry.workspaceUrl !== workspaceUrl || own.has(id)
  );
  return kept.length === Object.keys(activity).length
    ? activity
    : Object.fromEntries(kept);
};

/** The marks that outlive the app: a turn that runs or waits ends with the app, an unread or cut answer stays. */
export const lastingMarks = (activity: AgentActivity): AgentActivity =>
  Object.fromEntries(
    Object.entries(activity).filter(
      ([, entry]) => entry.state === 'unread' || entry.state === 'cut'
    )
  );

// "ready" after "starting" only means the agent process is up; the turn goes on.
const endsTurn = (previous: AgentStatus | undefined, status: AgentStatus) =>
  previous === 'working' ||
  previous === 'waiting' ||
  (previous === 'starting' && status !== 'ready');

/** `urgent` is the answer of a check-in that found something urgent; `notSent` is a scheduled message that did not go out. */
export type AgentTurnNotice =
  | 'answered'
  | 'waiting'
  | 'failed'
  | 'urgent'
  | 'notSent';

/** What the user should hear about a status change: an answer, a question or a failure. */
export const turnNotice = (
  previous: AgentStatus | undefined,
  status: AgentStatus
): AgentTurnNotice | null => {
  if (status === 'waiting') return previous === 'waiting' ? null : 'waiting';
  if (RUNNING.has(status) || !endsTurn(previous, status)) return null;
  return status === 'ready' ? 'answered' : 'failed';
};

/** Whether the user wants a notice: "Only when it needs me" keeps a plain answer quiet. */
export const wantsTurnNotice = (
  notice: AgentTurnNotice,
  {
    notificationChoice,
    notifyOnlyWhenNeeded,
  }: Pick<AgentSettings, 'notificationChoice' | 'notifyOnlyWhenNeeded'>
) =>
  notice !== 'answered' ||
  notificationChoice === false ||
  !notifyOnlyWhenNeeded;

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
