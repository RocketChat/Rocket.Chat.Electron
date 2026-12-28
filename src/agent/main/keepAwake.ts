import type { AgentStatus } from '../common';

type Blocker = {
  start: () => number;
  stop: (id: number) => void;
};

/**
 * Keeps the computer from sleeping while at least one turn runs. A turn that waits for the user
 * does not count, so an unanswered question never keeps the computer awake.
 */
export const createKeepAwake = (blocker: Blocker, isEnabled: () => boolean) => {
  const running = new Set<string>();
  let blockerId: number | undefined;

  const apply = () => {
    const shouldBlock = running.size > 0 && isEnabled();
    if (shouldBlock && blockerId === undefined) {
      blockerId = blocker.start();
    } else if (!shouldBlock && blockerId !== undefined) {
      blocker.stop(blockerId);
      blockerId = undefined;
    }
  };

  return {
    track: (conversationId: string, status: AgentStatus) => {
      if (status === 'starting' || status === 'working') {
        running.add(conversationId);
      } else {
        running.delete(conversationId);
      }
      apply();
    },
    /** Applies a change of the switch at once. */
    refresh: apply,
    release: () => {
      running.clear();
      apply();
    },
  };
};
