import { DEFAULT_E2EE_SEARCH_SETTINGS } from '../settings';
import { createE2EESearchSettingsStore } from '../settingsStore';
import {
  applySettingsPatch,
  isSettingsWindow,
  updateServerSettings,
} from '../settingsUpdate';

const serverUrl = 'https://a.example/';

const fixture = async (enabled: boolean) => {
  const store = createE2EESearchSettingsStore({
    read: async () => undefined,
    write: async () => undefined,
    onWriteError: jest.fn(),
  });
  await store.load();
  store.setCurrentUser(serverUrl, 'u1');
  store.update(serverUrl, 'u1', (current) => ({
    ...current,
    enabled,
    rooms: ['r1', 'r2'],
  }));
  const steps: string[] = [];
  const deps = {
    store,
    endUserSession: jest.fn(() => {
      steps.push('end');
    }),
    deleteUserIndex: jest.fn(async (url: string, userId: string) => {
      steps.push(`delete ${url} ${userId}`);
    }),
  };
  return { store, deps, steps };
};

describe('E2EE search settings update', () => {
  it('deletes the index once, after the sessions end, when the opt-in goes off', async () => {
    const { deps, steps } = await fixture(true);

    await expect(
      updateServerSettings(deps, serverUrl, 'u1', { enabled: false })
    ).resolves.toEqual(expect.objectContaining({ enabled: false }));

    expect(steps).toEqual(['end', `delete ${serverUrl} u1`]);
  });

  it('deletes nothing for other changes', async () => {
    const off = await fixture(false);
    await updateServerSettings(off.deps, serverUrl, 'u1', { enabled: false });
    await updateServerSettings(off.deps, serverUrl, 'u1', { pageSize: 50 });
    expect(off.steps).toEqual([]);

    const on = await fixture(true);
    await updateServerSettings(on.deps, serverUrl, 'u1', { enabled: true });
    await updateServerSettings(on.deps, serverUrl, 'u1', {
      removeRooms: ['r1'],
    });
    expect(on.steps).toEqual([]);
  });

  it('refuses a server with no confirmed user', async () => {
    const { deps } = await fixture(true);

    await expect(
      updateServerSettings(deps, 'https://other.example/', 'u1', {
        enabled: true,
      })
    ).rejects.toThrow('no user of this server');
  });

  it('refuses a change for a user that is no longer the current user', async () => {
    const { deps, store } = await fixture(true);
    store.setCurrentUser(serverUrl, 'u2');

    await expect(
      updateServerSettings(deps, serverUrl, 'u1', { enabled: false })
    ).rejects.toThrow('the user of this server changed');
    expect(store.get(serverUrl, 'u1').enabled).toBe(true);
    expect(deps.deleteUserIndex).not.toHaveBeenCalled();
  });

  it('keeps a room that the page added after Settings read the list', async () => {
    const { deps, store } = await fixture(true);
    // The page adds r3. Settings still shows r1 and r2, and removes r1.
    store.update(serverUrl, 'u1', (current) => ({
      ...current,
      rooms: [...current.rooms, 'r3'],
    }));

    await updateServerSettings(deps, serverUrl, 'u1', { removeRooms: ['r1'] });

    expect(store.get(serverUrl, 'u1').rooms).toEqual(['r2', 'r3']);
  });

  it('changes rooms only by addition and removal', () => {
    const current = { ...DEFAULT_E2EE_SEARCH_SETTINGS, rooms: ['r1'] };
    expect(
      applySettingsPatch(current, { rooms: [], addRooms: ['r2', 'r1', 7] })
        .rooms
    ).toEqual(['r1', 'r2']);
  });

  it('refuses a minimum retry delay above the maximum, and changes no other delay', () => {
    const current = {
      ...DEFAULT_E2EE_SEARCH_SETTINGS,
      rooms: [],
      backoffMinSeconds: 10,
      backoffMaxSeconds: 300,
    };
    expect(applySettingsPatch(current, { backoffMinSeconds: 400 })).toBe(
      current
    );
    expect(applySettingsPatch(current, { backoffMaxSeconds: 5 })).toBe(current);
    expect(
      applySettingsPatch(current, {
        backoffMinSeconds: 400,
        backoffMaxSeconds: 500,
      })
    ).toMatchObject({ backoffMinSeconds: 400, backoffMaxSeconds: 500 });
  });

  it('accepts only the Settings window', () => {
    const contents = (type: string, url: string) => ({
      getType: () => type,
      getURL: () => url,
    });
    expect(
      isSettingsWindow(contents('window', 'file:///app/settings-window.html'))
    ).toBe(true);
    expect(
      isSettingsWindow(contents('webview', 'file:///app/settings-window.html'))
    ).toBe(false);
    expect(
      isSettingsWindow(
        contents('window', 'https://evil.example/settings-window.html')
      )
    ).toBe(false);
  });
});
