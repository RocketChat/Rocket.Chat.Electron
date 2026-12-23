import type { Reducer } from 'redux';

import {
  DEEP_LINKS_SERVER_ADDED,
  DEEP_LINKS_SERVER_FOCUSED,
} from '../../deepLinks/actions';
import type { ActionOf } from '../../store/actions';
import type { RootState } from '../../store/rootReducer';
import {
  ADD_SERVER_VIEW_SERVER_ADDED,
  AGENT_PANEL_EXPANDED_SET,
  MENU_BAR_ADD_NEW_SERVER_CLICKED,
  MENU_BAR_SELECT_SERVER_CLICKED,
  SIDE_BAR_ADD_NEW_SERVER_CLICKED,
  SIDE_BAR_SERVER_SELECTED,
  TOUCH_BAR_SELECT_SERVER_TOUCHED,
  WEBVIEW_FOCUS_REQUESTED,
} from '../actions';
import { selectIsDeveloperModeEnabled } from '../selectors';

type IsAgentPanelExpandedAction =
  | ActionOf<typeof ADD_SERVER_VIEW_SERVER_ADDED>
  | ActionOf<typeof AGENT_PANEL_EXPANDED_SET>
  | ActionOf<typeof DEEP_LINKS_SERVER_ADDED>
  | ActionOf<typeof DEEP_LINKS_SERVER_FOCUSED>
  | ActionOf<typeof MENU_BAR_ADD_NEW_SERVER_CLICKED>
  | ActionOf<typeof MENU_BAR_SELECT_SERVER_CLICKED>
  | ActionOf<typeof SIDE_BAR_ADD_NEW_SERVER_CLICKED>
  | ActionOf<typeof SIDE_BAR_SERVER_SELECTED>
  | ActionOf<typeof TOUCH_BAR_SELECT_SERVER_TOUCHED>
  | ActionOf<typeof WEBVIEW_FOCUS_REQUESTED>;

/**
 * Whether the open agent fills the workspace area instead of a side panel. Each action
 * that shows a view of the workspace area (a workspace, a notification's room, the
 * add-server page) shows it again, with the agent as a side panel next to it.
 */
export const isAgentPanelExpanded: Reducer<
  boolean,
  IsAgentPanelExpandedAction
> = (state = false, action) => {
  switch (action.type) {
    case AGENT_PANEL_EXPANDED_SET:
      return action.payload;

    case ADD_SERVER_VIEW_SERVER_ADDED:
    case DEEP_LINKS_SERVER_ADDED:
    case DEEP_LINKS_SERVER_FOCUSED:
    case MENU_BAR_ADD_NEW_SERVER_CLICKED:
    case MENU_BAR_SELECT_SERVER_CLICKED:
    case SIDE_BAR_ADD_NEW_SERVER_CLICKED:
    case SIDE_BAR_SERVER_SELECTED:
    case TOUCH_BAR_SELECT_SERVER_TOUCHED:
    case WEBVIEW_FOCUS_REQUESTED:
      return false;

    default:
      return state;
  }
};

/** The agent fills the workspace area of the main window now. */
export const selectIsAgentFullView = (
  state: Pick<
    RootState,
    | 'isDeveloperModeEnabled'
    | 'isDeveloperModeEnabledOverride'
    | 'isAgentPanelOpen'
    | 'isAgentPanelExpanded'
  >
): boolean =>
  selectIsDeveloperModeEnabled(state) &&
  state.isAgentPanelOpen &&
  state.isAgentPanelExpanded;
