import { ipcRenderer } from 'electron';

import { isExpectedError } from '../../logging/expectedErrors';
import { e2eeSearch } from '../preload';
import {
  createE2EESearchSettingsBridge,
  E2EE_SEARCH_SETTINGS_EVENT_CHANNEL,
} from '../settingsBridge';
import { createE2EESearchSettingsStore } from '../settingsStore';

jest.mock('electron', () => ({
  ipcRenderer: { invoke: jest.fn(async () => undefined), on: jest.fn() },
}));

const sender = (id: number) => {
  const navigation: Array<() => void> = [];
  const destruction: Array<() => void> = [];
  return {
    id,
    send: jest.fn(),
    on: (_event: 'did-navigate', listener: () => void) =>
      navigation.push(listener),
    once: (_event: 'destroyed', listener: () => void) =>
      destruction.push(listener),
    navigate: () => navigation.forEach((listener) => listener()),
    destroy: () => destruction.forEach((listener) => listener()),
  };
};

const serverOf = (id: number) => `https://server-${id}.example/`;

const fixture = ({ owner = 'u1' }: { owner?: string } = {}) => {
  const store = createE2EESearchSettingsStore({
    read: async () => undefined,
    write: async () => undefined,
    onWriteError: jest.fn(),
  });
  const verifyUserId = jest.fn(
    async (_event: unknown, _serverUrl: string, userId: string) =>
      userId === owner
  );
  const openSettings = jest.fn();
  const logRefused = jest.fn();
  const handle = createE2EESearchSettingsBridge({
    resolveServerUrl: ({ sender: current }) => serverOf(current.id),
    verifyUserId,
    store,
    openSettings,
    logError: jest.fn(),
    logRefused,
  });
  return { store, handle, verifyUserId, openSettings, logRefused };
};

describe('E2EE search settings bridge', () => {
  it('returns the settings of a user that the server confirms', async () => {
    const { handle, store } = fixture();
    const page = sender(1);

    await expect(
      handle({ sender: page }, 'getSettings', 'u1')
    ).resolves.toEqual(expect.objectContaining({ enabled: false, rooms: [] }));
    expect(store.currentUserOf(serverOf(1))).toBe('u1');
  });

  it('refuses a user that the server does not confirm', async () => {
    const { handle, store } = fixture();
    const page = sender(1);

    await expect(
      handle({ sender: page }, 'getSettings', 'u2')
    ).rejects.toThrow();
    expect(store.currentUserOf(serverOf(1))).toBeUndefined();
    await expect(handle({ sender: page }, 'indexRoom', 'r1')).rejects.toThrow(
      'call getSettings first'
    );
  });

  it('logs refused calls once per webview, with no stack for Electron', async () => {
    const { handle, logRefused } = fixture();
    const page = sender(1);

    const refusals = await Promise.all(
      [
        handle({ sender: page }, 'nope'),
        handle({ sender: page }, 'indexRoom', 'r1'),
      ].map((call) => call.catch((error: unknown) => error))
    );

    expect(refusals.every(isExpectedError)).toBe(true);
    expect(logRefused.mock.calls).toEqual([['unknown', refusals[0]]]);
  });

  it('sends the settings again to each confirmed page', async () => {
    const { handle } = fixture();
    const confirmed = sender(1);
    const refused = sender(2);
    await handle({ sender: confirmed }, 'getSettings', 'u1');
    await handle({ sender: refused }, 'getSettings', 'u2').catch(
      () => undefined
    );

    handle.resendSettings();

    expect(confirmed.send).toHaveBeenCalledWith(
      E2EE_SEARCH_SETTINGS_EVENT_CHANNEL,
      expect.objectContaining({ enabled: false, rooms: [] })
    );
    expect(refused.send).not.toHaveBeenCalled();
  });

  it('asks the server only once for the same user of a document', async () => {
    const { handle, verifyUserId } = fixture();
    const page = sender(1);

    await handle({ sender: page }, 'getSettings', 'u1');
    await handle({ sender: page }, 'getSettings', 'u1');

    expect(verifyUserId).toHaveBeenCalledTimes(1);
  });

  it('adds a room for the confirmed user and sends the change to the page', async () => {
    const { handle, store } = fixture();
    const page = sender(1);
    await handle({ sender: page }, 'getSettings', 'u1');

    await expect(handle({ sender: page }, 'indexRoom', 'r1')).resolves.toEqual(
      expect.objectContaining({ rooms: ['r1'] })
    );
    expect(store.get(serverOf(1), 'u1').rooms).toEqual(['r1']);
    expect(page.send).toHaveBeenCalledWith(
      E2EE_SEARCH_SETTINGS_EVENT_CHANNEL,
      expect.objectContaining({ rooms: ['r1'] })
    );
  });

  it('sends a change only to the pages of that server and user', async () => {
    const { handle, store } = fixture();
    const pageA = sender(1);
    const pageB = sender(2);
    await handle({ sender: pageA }, 'getSettings', 'u1');
    await handle({ sender: pageB }, 'getSettings', 'u1');

    store.update(serverOf(1), 'u1', (current) => ({
      ...current,
      enabled: true,
    }));

    expect(pageA.send).toHaveBeenCalledTimes(1);
    expect(pageB.send).not.toHaveBeenCalled();
  });

  it('ends the binding at a navigation and at a logout', async () => {
    const { handle } = fixture();
    const page = sender(1);
    await handle({ sender: page }, 'getSettings', 'u1');

    page.navigate();
    await expect(handle({ sender: page }, 'indexRoom', 'r1')).rejects.toThrow(
      'call getSettings first'
    );

    await handle({ sender: page }, 'getSettings', 'u1');
    handle.endUserSession(serverOf(1));
    await expect(
      handle({ sender: page }, 'setRoomNames', [{ rid: 'r1', name: 'Room' }])
    ).rejects.toThrow('call getSettings first');
  });

  it('does not bind a user whose check was in flight at a logout', async () => {
    const { handle, store, verifyUserId } = fixture();
    let answer: (owned: boolean) => void = () => undefined;
    verifyUserId.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          answer = resolve;
        })
    );
    const page = sender(1);

    const pending = handle({ sender: page }, 'getSettings', 'u1');
    handle.endUserSession(serverOf(1));
    answer(true);

    await expect(pending).rejects.toThrow();
    await expect(handle({ sender: page }, 'indexRoom', 'r1')).rejects.toThrow(
      'call getSettings first'
    );
    expect(store.currentUserOf(serverOf(1))).toBeUndefined();
  });

  it('keeps the room names of the confirmed user', async () => {
    const { handle, store } = fixture();
    const page = sender(1);
    await handle({ sender: page }, 'getSettings', 'u1');

    await handle({ sender: page }, 'setRoomNames', [
      { rid: 'r1', name: 'Room' },
    ]);

    expect(store.roomNamesOf(serverOf(1), 'u1')).toEqual([
      { rid: 'r1', name: 'Room' },
    ]);
  });

  it('cuts a too long room name and keeps the names of the other rooms', async () => {
    const { handle, store } = fixture();
    const page = sender(1);
    await handle({ sender: page }, 'getSettings', 'u1');

    await handle({ sender: page }, 'setRoomNames', [
      { rid: 'r1', name: 'n'.repeat(600) },
      { rid: 'r2', name: 'Room' },
      { rid: 'r3', name: `${'n'.repeat(511)}\u{1F600}` },
    ]);

    expect(store.roomNamesOf(serverOf(1), 'u1')).toEqual([
      { rid: 'r1', name: 'n'.repeat(512) },
      { rid: 'r2', name: 'Room' },
      { rid: 'r3', name: 'n'.repeat(511) },
    ]);
  });

  it('rejects invalid input and unknown methods', async () => {
    const { handle } = fixture();
    const page = sender(1);
    await handle({ sender: page }, 'getSettings', 'u1');

    await expect(handle({ sender: page }, 'indexRoom', '')).rejects.toThrow();
    await expect(
      handle({ sender: page }, 'setRoomNames', [{ rid: 'r1' }])
    ).rejects.toThrow();
    await expect(handle({ sender: page }, 'open', {})).rejects.toThrow(
      'unknown E2EE search method'
    );
  });

  it('refuses a user id that is not a Meteor id before it asks the server', async () => {
    const { handle, verifyUserId } = fixture();

    await expect(
      handle({ sender: sender(1) }, 'getSettings', 'u1/../u2')
    ).rejects.toThrow('userId is invalid');
    expect(verifyUserId).not.toHaveBeenCalled();
  });

  it('opens Settings for a server webview', async () => {
    const { handle, openSettings } = fixture();

    await handle({ sender: sender(1) }, 'openSettings');

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('lets the page open Settings only during a user action', async () => {
    const invoke = ipcRenderer.invoke as jest.Mock;
    const setActive = (isActive: boolean) =>
      Object.defineProperty(globalThis, 'navigator', {
        value: { userActivation: { isActive } },
        configurable: true,
      });
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    try {
      setActive(false);
      await expect(e2eeSearch.openSettings()).rejects.toThrow(
        'openSettings needs a user gesture'
      );
      expect(invoke).not.toHaveBeenCalled();

      setActive(true);
      await e2eeSearch.openSettings();
      expect(invoke).toHaveBeenCalledTimes(1);
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  it('lets the page add a room only during a user action', async () => {
    const invoke = ipcRenderer.invoke as jest.Mock;
    invoke.mockClear();
    const setActive = (isActive: boolean) =>
      Object.defineProperty(globalThis, 'navigator', {
        value: { userActivation: { isActive } },
        configurable: true,
      });
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    try {
      setActive(false);
      await expect(e2eeSearch.indexRoom('r1')).rejects.toThrow(
        'indexRoom needs a user gesture'
      );
      expect(invoke).not.toHaveBeenCalled();

      setActive(true);
      await e2eeSearch.indexRoom('r1');
      expect(invoke).toHaveBeenCalledWith(
        expect.any(String),
        'indexRoom',
        'r1'
      );
    } finally {
      if (original) Object.defineProperty(globalThis, 'navigator', original);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });
});
