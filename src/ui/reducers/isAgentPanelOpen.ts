import type { Reducer } from 'redux';

import type { ActionOf } from '../../store/actions';
import {
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
  MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
  SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
} from '../actions';

type IsAgentPanelOpenAction =
  | ActionOf<typeof SIDE_BAR_AGENT_BUTTON_CLICKED>
  | ActionOf<typeof AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED>
  | ActionOf<typeof AGENT_VIEW_OPEN_IN_WINDOW_CLICKED>
  | ActionOf<typeof MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED>
  | ActionOf<typeof SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED>;

/**
 * Whether the agent shows as a panel next to the workspace in the main window. The
 * workspace stays selected and visible beside it. Each launch starts with the panel closed.
 */
export const isAgentPanelOpen: Reducer<boolean, IsAgentPanelOpenAction> = (
  state = false,
  action
) => {
  switch (action.type) {
    case SIDE_BAR_AGENT_BUTTON_CLICKED:
      return !state;

    case AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED:
      return true;

    // The agent lives in one place at a time.
    case AGENT_VIEW_OPEN_IN_WINDOW_CLICKED:
      return false;

    // The agent is a Developer Mode feature.
    case MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED:
    case SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED:
      return action.payload && state;

    default:
      return state;
  }
};
