import type { Reducer } from 'redux';

import { AGENT_WATCH_UNREADABLE_CHANGED } from '../../agent/common';
import type { ActionOf } from '../../store/actions';

/** The ids of the watches whose room the agent cannot read now. Not saved: a restart starts with none. */
export const agentWatchesUnreadable: Reducer<
  string[],
  ActionOf<typeof AGENT_WATCH_UNREADABLE_CHANGED>
> = (state = [], action) => {
  switch (action.type) {
    case AGENT_WATCH_UNREADABLE_CHANGED: {
      const { watchId, unreadable } = action.payload;
      const others = state.filter((id) => id !== watchId);
      return unreadable ? [...others, watchId] : others;
    }

    default:
      return state;
  }
};
