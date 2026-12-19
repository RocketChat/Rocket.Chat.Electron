import type { Reducer } from 'redux';

import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { ActionOf } from '../../store/actions';

type IsDeveloperModeEnabledOverrideAction = ActionOf<
  typeof APP_SETTINGS_LOADED
>;

// Admin value from overridden-settings.json; null when no admin set it.
export const isDeveloperModeEnabledOverride: Reducer<
  boolean | null,
  IsDeveloperModeEnabledOverrideAction
> = (state = null, action) => {
  switch (action.type) {
    case APP_SETTINGS_LOADED: {
      const { isDeveloperModeEnabledOverride = state } = action.payload;
      return isDeveloperModeEnabledOverride ?? null;
    }

    default:
      return state;
  }
};
