import type { Reducer } from 'redux';

import type { AgentSettings } from '../../agent/common';
import {
  AGENT_PROVIDERS,
  AGENT_SETTINGS_CHANGED,
  DEFAULT_AGENT_SETTINGS,
} from '../../agent/common';
import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { ActionOf } from '../../store/actions';

type AgentSettingsAction =
  | ActionOf<typeof AGENT_SETTINGS_CHANGED>
  | ActionOf<typeof APP_SETTINGS_LOADED>;

/** Settings saved by a version that ran only one agent, with its two switches. */
type SavedAgentSettings = Partial<AgentSettings> & {
  claudeCodeTools?: boolean;
  claudeAiConnectors?: boolean;
};

/** Saved settings completed with the defaults of each agent they do not name. */
const restore = (
  state: AgentSettings,
  {
    claudeCodeTools: _tools,
    claudeAiConnectors: _connectors,
    ...saved
  }: SavedAgentSettings
): AgentSettings => ({
  ...state,
  ...saved,
  providers: Object.fromEntries(
    AGENT_PROVIDERS.map((provider) => [
      provider,
      {
        ...DEFAULT_AGENT_SETTINGS.providers[provider],
        ...saved.providers?.[provider],
      },
    ])
  ) as AgentSettings['providers'],
});

/** The agents, their access and what a new conversation starts with. */
export const agentSettings: Reducer<AgentSettings, AgentSettingsAction> = (
  state = DEFAULT_AGENT_SETTINGS,
  action
) => {
  switch (action.type) {
    case AGENT_SETTINGS_CHANGED:
      return { ...state, ...action.payload };

    case APP_SETTINGS_LOADED:
      return action.payload.agentSettings
        ? restore(state, action.payload.agentSettings)
        : state;

    default:
      return state;
  }
};
