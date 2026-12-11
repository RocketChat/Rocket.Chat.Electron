import type { Reducer } from 'redux';

import type { ActionOf } from '../../store/actions';
import {
  SETTINGS_WINDOW_OPEN_STATE_CHANGED,
  SETTINGS_WINDOW_SECTION_REQUESTED,
} from '../actions';

// The section that a link from another place asked the Settings window to
// show. It holds until the window closes. Each request is a new object, so
// the window can tell two requests of the same section apart.
export const settingsWindowRequestedSection: Reducer<
  { id: string } | null,
  ActionOf<
    | typeof SETTINGS_WINDOW_SECTION_REQUESTED
    | typeof SETTINGS_WINDOW_OPEN_STATE_CHANGED
  >
> = (state = null, action) => {
  switch (action.type) {
    case SETTINGS_WINDOW_SECTION_REQUESTED:
      return { id: action.payload };

    case SETTINGS_WINDOW_OPEN_STATE_CHANGED:
      return action.payload ? state : null;

    default:
      return state;
  }
};
