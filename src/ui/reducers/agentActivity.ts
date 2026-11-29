import type { Reducer } from 'redux';

import type { AgentActivity } from '../../agent/common';
import { AGENT_ACTIVITY_CHANGED } from '../../agent/common';
import type { ActionOf } from '../../store/actions';

// The main process owns this state; it lives only while the app runs.
export const agentActivity: Reducer<
  AgentActivity,
  ActionOf<typeof AGENT_ACTIVITY_CHANGED>
> = (state = {}, action) =>
  action.type === AGENT_ACTIVITY_CHANGED ? action.payload : state;
