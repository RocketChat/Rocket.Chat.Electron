import { APP_SETTINGS_LOADED } from '../../app/actions';
import type { RootState } from '../../store/rootReducer';
import { rootReducer } from '../../store/rootReducer';
import {
  MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
  SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED,
} from '../actions';
import { selectIsDeveloperModeEnabled } from '../selectors';
import { isDeveloperModeEnabledOverride } from './isDeveloperModeEnabledOverride';

describe('isDeveloperModeEnabledOverride', () => {
  it('defaults to null (no admin value)', () => {
    expect(
      isDeveloperModeEnabledOverride(undefined, { type: '@@INIT' } as any)
    ).toBeNull();
  });

  it('loads the admin value', () => {
    expect(
      isDeveloperModeEnabledOverride(null, {
        type: APP_SETTINGS_LOADED,
        payload: { isDeveloperModeEnabledOverride: false },
      })
    ).toBe(false);
  });
});

describe('selectIsDeveloperModeEnabled', () => {
  const select = (
    isDeveloperModeEnabled: boolean,
    isDeveloperModeEnabledOverride: boolean | null
  ) =>
    selectIsDeveloperModeEnabled({
      isDeveloperModeEnabled,
      isDeveloperModeEnabledOverride,
    } as RootState);

  it('uses the user choice when no admin value is set', () => {
    expect(select(false, null)).toBe(false);
    expect(select(true, null)).toBe(true);
  });

  it('lets the admin value win over the user choice', () => {
    expect(select(true, false)).toBe(false);
    expect(select(false, true)).toBe(true);
  });
});

describe('Developer Mode lock in the root reducer', () => {
  const load = (payload: {
    isDeveloperModeEnabled?: boolean;
    isDeveloperModeEnabledOverride?: boolean | null;
  }): RootState =>
    rootReducer(rootReducer(undefined, { type: '@@INIT' } as any), {
      type: APP_SETTINGS_LOADED,
      payload,
    });

  const toggles = [
    MENU_BAR_TOGGLE_IS_DEVELOPER_MODE_ENABLED_CLICKED,
    SETTINGS_SET_IS_DEVELOPER_MODE_ENABLED_CHANGED,
  ] as const;

  it.each(toggles)(
    'ignores %s while an admin locks Developer Mode off',
    (type) => {
      const state = load({
        isDeveloperModeEnabled: false,
        isDeveloperModeEnabledOverride: false,
      });

      const next = rootReducer(state, { type, payload: true });

      expect(next.isDeveloperModeEnabled).toBe(false);
      expect(selectIsDeveloperModeEnabled(next)).toBe(false);
    }
  );

  it.each(toggles)(
    'ignores %s while an admin locks Developer Mode on',
    (type) => {
      const state = load({
        isDeveloperModeEnabled: true,
        isDeveloperModeEnabledOverride: true,
      });

      const next = rootReducer(state, { type, payload: false });

      expect(selectIsDeveloperModeEnabled(next)).toBe(true);
      // The user's saved choice stays as it was.
      expect(next.isDeveloperModeEnabled).toBe(true);
    }
  );

  it.each(toggles)('follows %s when no admin value is set', (type) => {
    const state = load({
      isDeveloperModeEnabled: false,
      isDeveloperModeEnabledOverride: null,
    });

    const next = rootReducer(state, { type, payload: true });

    expect(next.isDeveloperModeEnabled).toBe(true);
    expect(selectIsDeveloperModeEnabled(next)).toBe(true);
  });
});
