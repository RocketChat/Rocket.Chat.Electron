import { APP_SETTINGS_LOADED } from '../../app/actions';
import { DEEP_LINKS_SERVER_ADDED } from '../../deepLinks/actions';
import type { RootState } from '../../store/rootReducer';
import { rootReducer } from '../../store/rootReducer';
import { ADD_SERVER_VIEW_SERVER_ADDED } from '../actions';
import { selectIsAddNewServersEnabled } from '../selectors';
import { isAddNewServersEnabledOverride } from './isAddNewServersEnabledOverride';

const load = (payload: {
  isAddNewServersEnabledOverride?: boolean | null;
  servers?: { url: string; title: string }[];
}): RootState =>
  rootReducer(rootReducer(undefined, { type: '@@INIT' } as any), {
    type: APP_SETTINGS_LOADED,
    payload,
  });

const additions = [
  { type: ADD_SERVER_VIEW_SERVER_ADDED, payload: 'https://new.example.com' },
  { type: DEEP_LINKS_SERVER_ADDED, payload: 'https://new.example.com' },
] as const;

describe('isAddNewServersEnabledOverride', () => {
  it('defaults to null (no admin value)', () => {
    expect(
      isAddNewServersEnabledOverride(undefined, { type: '@@INIT' } as any)
    ).toBeNull();
  });

  it('loads the admin value', () => {
    expect(
      isAddNewServersEnabledOverride(null, {
        type: APP_SETTINGS_LOADED,
        payload: { isAddNewServersEnabledOverride: false },
      })
    ).toBe(false);
  });
});

describe('selectIsAddNewServersEnabled', () => {
  const select = (isAddNewServersEnabledOverride: boolean | null) =>
    selectIsAddNewServersEnabled({
      isAddNewServersEnabledOverride,
    } as RootState);

  it('allows adding when no admin value is set', () => {
    expect(select(null)).toBe(true);
  });

  it('follows the admin value', () => {
    expect(select(true)).toBe(true);
    expect(select(false)).toBe(false);
  });
});

describe('adding servers in the root reducer', () => {
  it.each(additions)(
    'adds a workspace on $type when no admin value is set',
    (action) => {
      const next = rootReducer(load({}), action as any);

      expect(next.servers.map(({ url }) => url)).toEqual([
        'https://new.example.com',
      ]);
    }
  );

  it.each(additions)(
    'adds a workspace on $type when the admin value is true',
    (action) => {
      const next = rootReducer(
        load({ isAddNewServersEnabledOverride: true }),
        action as any
      );

      expect(next.servers).toHaveLength(1);
    }
  );

  it.each(additions)(
    'does not add a workspace on $type when the admin value is false',
    (action) => {
      const next = rootReducer(
        load({ isAddNewServersEnabledOverride: false }),
        action as any
      );

      expect(next.servers).toEqual([]);
      expect(next.currentView).toBe('add-new-server');
    }
  );

  it('keeps the servers that the settings load when adding is off', () => {
    const state = load({
      isAddNewServersEnabledOverride: false,
      servers: [{ url: 'https://admin.example.com', title: 'Admin' }],
    });

    expect(state.servers.map(({ url }) => url)).toEqual([
      'https://admin.example.com/',
    ]);
  });
});
