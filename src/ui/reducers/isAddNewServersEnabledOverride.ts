import type { Reducer } from 'redux';

import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { ActionOf } from '../../store/actions';

// Admin value from overridden-settings.json; null when no admin set it.
export const isAddNewServersEnabledOverride: Reducer<
  boolean | null,
  ActionOf<typeof APP_SETTINGS_LOADED>
> = (state = null, action) => {
  switch (action.type) {
    case APP_SETTINGS_LOADED: {
      const { isAddNewServersEnabledOverride = state } = action.payload;
      return isAddNewServersEnabledOverride ?? null;
    }

    default:
      return state;
  }
};
