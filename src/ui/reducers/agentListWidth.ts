import type { Reducer } from 'redux';

import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { ActionOf } from '../../store/actions';
import { AGENT_LIST_RESIZED } from '../actions';

type AgentListWidthAction =
  | ActionOf<typeof AGENT_LIST_RESIZED>
  | ActionOf<typeof APP_SETTINGS_LOADED>;

export const DEFAULT_AGENT_LIST_WIDTH = 300;

/** The width the user gave the agent's conversation list, kept across launches. */
export const agentListWidth: Reducer<number, AgentListWidthAction> = (
  state = DEFAULT_AGENT_LIST_WIDTH,
  action
) => {
  switch (action.type) {
    case AGENT_LIST_RESIZED:
      return Number.isFinite(action.payload) ? action.payload : state;

    case APP_SETTINGS_LOADED: {
      const { agentListWidth = state } = action.payload;
      return agentListWidth;
    }

    default:
      return state;
  }
};
