import type { Reducer } from 'redux';

import type { ActionOf } from '../../store/actions';
import { E2EE_SEARCH_SETTINGS_VIEW_CHANGED } from '../actions';

// Goes up each time the local search settings change. The settings stay in
// the main process: the Settings window asks for them again when it changes.
export const e2eeSearchSettingsRevision: Reducer<
  number,
  ActionOf<typeof E2EE_SEARCH_SETTINGS_VIEW_CHANGED>
> = (state = 0, action) => {
  switch (action.type) {
    case E2EE_SEARCH_SETTINGS_VIEW_CHANGED:
      return state + 1;

    default:
      return state;
  }
};
