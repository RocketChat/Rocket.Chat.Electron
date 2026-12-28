import type { Todo, TodoNudge } from '../common';

/** The newest reply in the thread of an item's message, after a time. */
export type LastReply = { mine: boolean; at: number };

/**
 * Runs in the workspace page: finds the thread of the message, which can be its
 * first message or a reply in it, and gives the newest reply after `since`.
 */
export const LAST_REPLY = `async (get, me, messageId, since) => {
  const { message } = await get('chat.getMessage?msgId=' + encodeURIComponent(messageId));
  const root = message && (message.tmid || (message.tcount ? message._id : null));
  if (!root) return null;
  const { messages } = await get(
    'chat.syncThreadMessages?tmid=' + encodeURIComponent(root) + '&updatedSince=' + new Date(since).toISOString()
  );
  let last = null;
  for (const reply of (messages && messages.update) || []) {
    const at = Date.parse(reply.ts);
    // A system line, such as a user who joined, is not an answer; an encrypted reply is.
    if ((reply.t && reply.t !== 'e2e') || reply._id === messageId || !(at > since)) continue;
    if (!last || at > last.at) last = { mine: !!reply.u && reply.u._id === me, at };
  }
  return last;
}`;

// shortcut: this time is from this computer's clock, and a reply has the time of the
// workspace's clock. When the two differ, a reply just before the change can count as
// new and one just after it can be missed; shift `since` by the difference if users
// report wrong marks.
/** Only replies after the user last set the item aside, or else added it, say something new. */
export const watchedSince = (todo: Todo) => todo.parkedAt ?? todo.createdAt;

/**
 * What the thread says about an item: the mark the item gets, null to clear its
 * mark, or undefined for no change. The user's own reply offers the item as done,
 * and a reply of another person brings a waiting item back.
 */
export const verdictFor = (
  todo: Todo,
  last: LastReply | null
): TodoNudge | null | undefined => {
  if (!last) return undefined;
  if (last.mine) return todo.nudge === 'answered' ? undefined : 'answered';
  if (todo.waitingFor !== undefined) return 'reply';
  // Someone wrote after the user's reply, so the item is not answered any more.
  return todo.nudge === 'answered' ? null : undefined;
};
