import type { Reducer } from 'redux';

import type { AgentSettings } from '../../agent/common';
import {
  AGENT_SETTINGS_CHANGED,
  DEFAULT_AGENT_SETTINGS,
} from '../../agent/common';
import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { ActionOf } from '../../store/actions';

type AgentSettingsAction =
  | ActionOf<typeof AGENT_SETTINGS_CHANGED>
  | ActionOf<typeof APP_SETTINGS_LOADED>;

/** The Developer Mode switches that give the agent more than the workspace. */
export const agentSettings: Reducer<AgentSettings, AgentSettingsAction> = (
  state = DEFAULT_AGENT_SETTINGS,
  action
) => {
  switch (action.type) {
    case AGENT_SETTINGS_CHANGED:
      return { ...state, ...action.payload };

    case APP_SETTINGS_LOADED:
      return { ...state, ...action.payload.agentSettings };

    default:
      return state;
  }
};
