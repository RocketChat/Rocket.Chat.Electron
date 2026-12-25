import type { Reducer } from 'redux';

import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { ActionOf } from '../../store/actions';
import { AGENT_PANEL_RESIZED } from '../actions';

type AgentPanelWidthAction =
  | ActionOf<typeof AGENT_PANEL_RESIZED>
  | ActionOf<typeof APP_SETTINGS_LOADED>;

export const DEFAULT_AGENT_PANEL_WIDTH = 440;

/** The width the user gave the agent side panel, kept across launches. */
export const agentPanelWidth: Reducer<number, AgentPanelWidthAction> = (
  state = DEFAULT_AGENT_PANEL_WIDTH,
  action
) => {
  switch (action.type) {
    case AGENT_PANEL_RESIZED:
      return Number.isFinite(action.payload) ? action.payload : state;

    case APP_SETTINGS_LOADED: {
      const { agentPanelWidth = state } = action.payload;
      return agentPanelWidth;
    }

    default:
      return state;
  }
};
