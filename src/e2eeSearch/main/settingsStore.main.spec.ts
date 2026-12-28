import { DEFAULT_E2EE_SEARCH_SETTINGS, toRoomStatus } from '../settings';
import { createE2EESearchSettingsStore } from '../settingsStore';

const serverA = 'https://a.example/';
const serverB = 'https://b.example/';

const fixture = (initial?: string) => {
  let file = initial;
  const write = jest.fn(async (contents: string) => {
    file = contents;
  });
  const store = createE2EESearchSettingsStore({
    read: async () => file,
    write,
    onWriteError: jest.fn(),
  });
  return { store, write, file: () => file };
};

describe('E2EE search settings store', () => {
  it('gives the defaults, with the opt-in off, for an unknown user', async () => {
    const { store } = fixture();
    await store.load();

    expect(store.get(serverA, 'u1')).toEqual(DEFAULT_E2EE_SEARCH_SETTINGS);
  });

  it('reads a damaged file as no settings', async () => {
    const { store } = fixture('{not json');
    await store.load();

    expect(store.get(serverA, 'u1').enabled).toBe(false);
  });

  it('replaces invalid stored values with their defaults', async () => {
    const { store } = fixture(
      JSON.stringify({
        version: 1,
        servers: {
          [serverA]: {
            currentUserId: 'u1',
            users: {
              u1: {
                enabled: true,
                rooms: ['r1', 'r1', 7, ''],
                backfillMonths: 0,
                pageSize: 5000,
                pauseSeconds: 3,
              },
            },
          },
        },
      })
    );
    await store.load();

    expect(store.get(serverA, 'u1')).toEqual({
      ...DEFAULT_E2EE_SEARCH_SETTINGS,
      enabled: true,
      rooms: ['r1'],
      pauseSeconds: 3,
    });
    expect(store.currentUserOf(serverA)).toBe('u1');
  });

  it('keeps the settings of each server and user apart', async () => {
    const { store } = fixture();
    await store.load();

    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));

    expect(store.get(serverA, 'u1').enabled).toBe(true);
    expect(store.get(serverA, 'u2').enabled).toBe(false);
    expect(store.get(serverB, 'u1').enabled).toBe(false);
  });

  it('lists only the users of a server whose search is on', async () => {
    const { store } = fixture(
      JSON.stringify({
        version: 1,
        servers: {
          [serverA]: {
            users: { u1: { enabled: true }, u2: { enabled: false } },
          },
        },
      })
    );
    await store.load();
    store.update(serverA, 'u3', (current) => ({ ...current, enabled: true }));

    expect(store.enabledUsersOf(serverA)).toEqual(['u1', 'u3']);
    expect(store.enabledUsersOf(serverB)).toEqual([]);
  });

  it('saves a change and tells the listeners', async () => {
    const { store, file } = fixture();
    await store.load();
    const onChange = jest.fn();
    const onViewChange = jest.fn();
    store.onChange(onChange);
    store.onViewChange(onViewChange);

    store.update(serverA, 'u1', (current) => ({
      ...current,
      rooms: ['r1'],
    }));
    await store.flush();

    expect(onChange).toHaveBeenCalledWith({
      serverUrl: serverA,
      userId: 'u1',
      settings: expect.objectContaining({ rooms: ['r1'] }),
    });
    expect(onViewChange).toHaveBeenCalled();
    const reloaded = fixture(file());
    await reloaded.store.load();
    expect(reloaded.store.get(serverA, 'u1').rooms).toEqual(['r1']);
  });

  it('never writes the room names to the file', async () => {
    const { store, file } = fixture();
    await store.load();

    store.setCurrentUser(serverA, 'u1');
    store.setRoomNames(serverA, 'u1', [{ rid: 'r1', name: 'secret-room' }]);
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));
    await store.flush();

    expect(store.roomNamesOf(serverA, 'u1')).toEqual([
      { rid: 'r1', name: 'secret-room' },
    ]);
    expect(file()).not.toContain('secret-room');
  });

  it('forgets a removed server, with its room names', async () => {
    const { store } = fixture();
    await store.load();
    store.setCurrentUser(serverA, 'u1');
    store.setRoomNames(serverA, 'u1', [{ rid: 'r1', name: 'room' }]);
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));

    store.removeServer(serverA);

    expect(store.currentUserOf(serverA)).toBeUndefined();
    expect(store.get(serverA, 'u1').enabled).toBe(false);
    expect(store.roomNamesOf(serverA, 'u1')).toBeUndefined();
  });

  it('writes once, with the latest state, for many changes in a row', async () => {
    const { store, write, file } = fixture();
    await store.load();

    for (let pageSize = 10; pageSize <= 100; pageSize++) {
      store.update(serverA, 'u1', (current) => ({ ...current, pageSize }));
    }
    await store.flush();

    expect(write).toHaveBeenCalledTimes(1);
    expect(JSON.parse(file()!).servers[serverA].users.u1.pageSize).toBe(100);
  });

  it('neither writes nor tells the listeners about a change that changes nothing', async () => {
    const { store, write } = fixture();
    await store.load();
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));
    await store.flush();
    const onChange = jest.fn();
    store.onChange(onChange);

    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));
    await store.flush();

    expect(write).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not refresh Settings for the same room names', async () => {
    const { store } = fixture();
    await store.load();
    store.setRoomNames(serverA, 'u1', [{ rid: 'r1', name: 'room' }]);
    const onViewChange = jest.fn();
    store.onViewChange(onViewChange);

    store.setRoomNames(serverA, 'u1', [{ rid: 'r1', name: 'room' }]);
    expect(onViewChange).not.toHaveBeenCalled();

    store.setRoomNames(serverA, 'u1', [{ rid: 'r1', name: 'renamed' }]);
    expect(onViewChange).toHaveBeenCalledTimes(1);
  });

  it('resets a minimum retry delay that is above the maximum', async () => {
    const { store } = fixture(
      JSON.stringify({
        version: 1,
        servers: {
          [serverA]: {
            users: { u1: { backoffMinSeconds: 900, backoffMaxSeconds: 60 } },
          },
        },
      })
    );
    await store.load();

    expect(store.get(serverA, 'u1')).toMatchObject({
      backoffMinSeconds: DEFAULT_E2EE_SEARCH_SETTINGS.backoffMinSeconds,
      backoffMaxSeconds: DEFAULT_E2EE_SEARCH_SETTINGS.backoffMaxSeconds,
    });
  });

  it('never replaces a file that it still cannot read, and reports it', async () => {
    const write = jest.fn(async () => undefined);
    const onWriteError = jest.fn();
    const store = createE2EESearchSettingsStore({
      read: async () => {
        throw Object.assign(new Error('denied'), { code: 'EACCES' });
      },
      write,
      onWriteError,
    });

    await expect(store.load()).rejects.toThrow('denied');
    store.setCurrentUser(serverA, 'u1');
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));
    store.removeServer(serverA);
    await store.flush();

    expect(write).not.toHaveBeenCalled();
    expect(onWriteError).toHaveBeenCalled();
  });

  // An opt-out in a session that started with a failed read must survive
  // the next start.
  it('reads the file again before a write and keeps the change of this session', async () => {
    let readable = false;
    let file = JSON.stringify({
      version: 1,
      servers: {
        [serverA]: {
          currentUserId: 'u1',
          users: { u1: { enabled: true, rooms: ['r1'] } },
        },
        [serverB]: {
          currentUserId: 'u2',
          users: { u2: { enabled: true, rooms: ['r2'] } },
        },
        'https://c.example/': { users: { u3: { enabled: true } } },
      },
    });
    const store = createE2EESearchSettingsStore({
      read: async () => {
        if (!readable)
          throw Object.assign(new Error('busy'), { code: 'EBUSY' });
        return file;
      },
      write: async (contents) => {
        file = contents;
      },
      onWriteError: jest.fn(),
    });
    const onView = jest.fn();
    store.onViewChange(onView);

    await expect(store.load()).rejects.toThrow('busy');
    readable = true;
    // The session read no file, so the user turns the opt-in on, then off.
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: false }));
    store.removeServer('https://c.example/');
    await store.flush();

    const saved = JSON.parse(file);
    expect(saved.servers[serverA].currentUserId).toBe('u1');
    expect(saved.servers[serverA].users.u1.enabled).toBe(false);
    expect(saved.servers[serverB].users.u2).toMatchObject({
      enabled: true,
      rooms: ['r2'],
    });
    expect(saved.servers['https://c.example/']).toBeUndefined();
    expect(store.get(serverB, 'u2').enabled).toBe(true);
    expect(onView).toHaveBeenCalled();
  });

  it('tells the pages of a user whose settings a later read brings back', async () => {
    let readable = false;
    const file = JSON.stringify({
      version: 1,
      servers: { [serverA]: { users: { u1: { enabled: true } } } },
    });
    const store = createE2EESearchSettingsStore({
      read: async () => {
        if (!readable) throw new Error('busy');
        return file;
      },
      write: async () => undefined,
      onWriteError: jest.fn(),
    });
    const onChange = jest.fn();
    store.onChange(onChange);

    await expect(store.load()).rejects.toThrow('busy');
    expect(store.get(serverA, 'u1').enabled).toBe(false);
    readable = true;
    store.setCurrentUser(serverA, 'u1');
    await store.flush();

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      serverUrl: serverA,
      userId: 'u1',
      settings: expect.objectContaining({ enabled: true }),
    });
  });

  it('keeps the saved settings of a user whose id is __proto__', async () => {
    const { store } = fixture(
      '{"version":1,"servers":{"https://a.example/":{"users":{"__proto__":{"enabled":true},"u1":{"enabled":true}}}}}'
    );
    await store.load();

    expect(store.get(serverA, '__proto__').enabled).toBe(true);
    expect(store.get(serverA, 'u1').enabled).toBe(true);
  });

  it('reads no inherited key as a server or a user', async () => {
    const { store, file } = fixture();
    await store.load();
    store.setCurrentUser(serverA, 'u1');

    expect(store.get(serverA, 'constructor')).toEqual(
      DEFAULT_E2EE_SEARCH_SETTINGS
    );
    expect(store.get('constructor', 'u1')).toEqual(
      DEFAULT_E2EE_SEARCH_SETTINGS
    );
    expect(store.currentUserOf('constructor')).toBeUndefined();
    store.update(serverA, 'constructor', (current) => ({
      ...current,
      enabled: true,
    }));
    await store.flush();

    expect(store.get(serverA, 'constructor').enabled).toBe(true);
    const saved = JSON.parse(file()!);
    expect(saved.servers[serverA].users.constructor.enabled).toBe(true);
  });
});

describe('E2EE search settings store at quit', () => {
  it('reports a write that has not ended, so the quit can wait for it', async () => {
    let finish: () => void = () => undefined;
    const store = createE2EESearchSettingsStore({
      read: async () => undefined,
      write: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      onWriteError: jest.fn(),
    });
    await store.load();
    expect(store.hasPendingWrite()).toBe(false);

    store.update('https://a.example/', 'u1', (current) => ({
      ...current,
      enabled: true,
    }));
    expect(store.hasPendingWrite()).toBe(true);

    await Promise.resolve();
    finish();
    await store.flush();
    expect(store.hasPendingWrite()).toBe(false);
  });

  it('keeps a failed write pending, and the flush of the quit writes it again', async () => {
    let file: string | undefined;
    const write = jest
      .fn(async (contents: string) => {
        file = contents;
      })
      .mockRejectedValueOnce(new Error('disk full'));
    const store = createE2EESearchSettingsStore({
      read: async () => file,
      write,
      onWriteError: jest.fn(),
    });
    await store.load();
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: true }));
    await store.flush();
    store.update(serverA, 'u1', (current) => ({ ...current, enabled: false }));
    write.mockRejectedValueOnce(new Error('disk full'));
    await store.flush();
    expect(store.hasPendingWrite()).toBe(true);

    await store.flush();

    expect(store.hasPendingWrite()).toBe(false);
    expect(JSON.parse(file!).servers[serverA].users.u1.enabled).toBe(false);
  });
});

describe('toRoomStatus', () => {
  it('reads the backfill state of a room', () => {
    expect(toRoomStatus({ backfillDone: true })).toEqual({ done: true });
    expect(
      toRoomStatus({ backfillDone: false, backfillCursor: '1700000000000' })
    ).toEqual({ done: false, since: 1700000000000 });
    expect(toRoomStatus({ backfillDone: false })).toEqual({ done: false });
    expect(toRoomStatus(undefined)).toEqual({ done: false });
  });

  it('passes the time of a backfill that stopped at the history limit', () => {
    expect(
      toRoomStatus({ backfillDone: true, limitedSince: 1700000000000 })
    ).toEqual({ done: true, limitedSince: 1700000000000 });
  });
});
