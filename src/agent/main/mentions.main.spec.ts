import {
  agentAccountMismatch,
  viewUserWhenLoaded,
  fetchAccountUser,
  fetchUserCard,
  fetchUsesRealNames,
  mentionAvatarUrl,
  searchMentions,
} from './mentions';

const credentials = {
  workspaceUrl: 'https://chat.example.com',
  userId: 'U',
  token: 'T',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const fetchFor = (routes: Record<string, () => Response>) => {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetchImpl = (async (url: URL, init: RequestInit) => {
    calls.push({ url, init });
    const route = url.pathname.replace('/api/v1/', '');
    return routes[route]?.() ?? json({}, 404);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
};

describe('searchMentions', () => {
  it('finds users with the token, and follows no redirect', async () => {
    const { fetchImpl, calls } = fetchFor({
      spotlight: () =>
        json({
          users: [
            { _id: 'u1', username: 'jean', name: 'Jean', status: 'busy' },
            { _id: 'u2', name: 'No username' },
            { _id: 'u3', username: 'bot', status: 'unknown' },
          ],
          rooms: [{ _id: 'r1', t: 'c', name: 'general' }],
        }),
    });

    await expect(
      searchMentions({ credentials, kind: 'user', term: 'je', fetchImpl })
    ).resolves.toEqual([
      {
        kind: 'user',
        id: 'u1',
        username: 'jean',
        name: 'Jean',
        status: 'busy',
      },
      { kind: 'user', id: 'u3', username: 'bot', status: undefined },
    ]);
    expect(calls[0].url.href).toBe(
      'https://chat.example.com/api/v1/spotlight?query=%40je'
    );
    expect(calls[0].init).toEqual({
      headers: { authorization: 'Bearer T' },
      redirect: 'error',
    });
  });

  // Each test has its own workspace, so the joined rooms of one are not cached for another.
  const credentialsOf = (workspace: string) => ({
    ...credentials,
    workspaceUrl: `https://${workspace}.example.com`,
  });

  const subscriptions = () =>
    json({
      update: [
        { rid: 'r1', t: 'c', name: 'general', ls: '2026-11-01T00:00:00Z' },
        {
          rid: 'r2',
          t: 'p',
          name: 'x1',
          fname: 'Release',
          ls: '2026-11-20T00:00:00Z',
        },
        { rid: 'r4', t: 'c', name: 'random-old' },
        { rid: 'd1', t: 'd', name: 'jean', ls: '2026-11-28T00:00:00Z' },
      ],
    });

  it('gives a person the room ID of the direct messages with them', async () => {
    const { fetchImpl } = fetchFor({
      'spotlight': () =>
        json({ users: [{ _id: 'u9', username: 'jean', name: 'Jean' }] }),
      'subscriptions.get': subscriptions,
    });

    await expect(
      searchMentions({
        credentials: credentialsOf('dm'),
        kind: 'user',
        term: 'je',
        fetchImpl,
      })
    ).resolves.toMatchObject([{ username: 'jean', roomId: 'd1' }]);
  });

  it('lists joined rooms by last visit, then other public rooms, without DMs or repeats', async () => {
    const { fetchImpl, calls } = fetchFor({
      'subscriptions.get': subscriptions,
      'teams.list': () => json({ teams: [{ roomId: 'r1' }] }),
      'spotlight': () =>
        json({
          users: [],
          rooms: [
            { _id: 'r1', t: 'c', name: 'general' },
            { _id: 'r3', t: 'c', name: 'rust', teamMain: true },
            { _id: 'd2', t: 'd', name: 'rita' },
          ],
        }),
    });

    const rooms = await searchMentions({
      credentials: credentialsOf('rooms'),
      kind: 'room',
      term: 'R',
      fetchImpl,
    });

    // `R` matches the display name of r2 and the names of r1 and r4.
    expect(rooms.map(({ id }) => id)).toEqual(['r2', 'r1', 'r4', 'r3']);
    expect(rooms[1]).toEqual({
      kind: 'room',
      id: 'r1',
      name: 'general',
      fname: undefined,
      type: 'c',
      team: true,
    });
    expect(rooms[3]).toMatchObject({ id: 'r3', team: true });
    const spotlight = calls.find(({ url }) =>
      url.pathname.endsWith('spotlight')
    );
    expect(spotlight?.url.searchParams.get('query')).toBe('#R');
  });

  it('loads the joined rooms once for the keystrokes of a mention, and again after a failure', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    let fails = true;
    const { fetchImpl, calls } = fetchFor({
      'subscriptions.get': () => (fails ? json({}, 500) : subscriptions()),
      'teams.list': () => json({ teams: [] }),
      'spotlight': () => json({ rooms: [] }),
    });
    const search = () =>
      searchMentions({
        credentials: credentialsOf('cache'),
        kind: 'room',
        term: '',
        fetchImpl,
      });
    const loads = () =>
      calls.filter(({ url }) => url.pathname.endsWith('subscriptions.get'))
        .length;

    try {
      await expect(search()).rejects.toThrow('subscriptions.get answered 500');
      fails = false;
      await expect(search()).resolves.toHaveLength(3);
      await search();
      expect(loads()).toBe(2);

      now.mockReturnValue(1_000_000 + 10_000);
      await search();
      expect(loads()).toBe(3);
    } finally {
      now.mockRestore();
    }
  });

  it('puts the room with the exact name first, also when spotlight cuts it off', async () => {
    const { fetchImpl, calls } = fetchFor({
      'subscriptions.get': () =>
        json({ update: [{ rid: 'j1', t: 'c', name: 'voice-general-ga' }] }),
      'teams.list': () => json({ teams: [] }),
      // Spotlight sorts by name, uppercase first, and returns five rooms.
      'spotlight': () =>
        json({
          rooms: ['General-a', 'General-b', 'OpenTX_General', 'x_general'].map(
            (name) => ({ _id: name, t: 'c', name })
          ),
        }),
      'rooms.info': () =>
        json({ room: { _id: 'GENERAL', t: 'c', name: 'general' } }),
    });

    const rooms = await searchMentions({
      credentials: credentialsOf('exact'),
      kind: 'room',
      term: 'general',
      fetchImpl,
    });

    expect(rooms.map(({ id }) => id)).toEqual([
      'GENERAL',
      'j1',
      'General-a',
      'General-b',
      'OpenTX_General',
      'x_general',
    ]);
    const info = calls.find(({ url }) => url.pathname.endsWith('rooms.info'));
    expect(info?.url.searchParams.get('roomName')).toBe('general');
  });

  it('still lists the joined rooms when the other searches fail', async () => {
    const { fetchImpl } = fetchFor({
      'subscriptions.get': subscriptions,
      'teams.list': () => json({}, 403),
      'spotlight': () => json({ success: false }, 400),
    });

    await expect(
      searchMentions({
        credentials: credentialsOf('fallback'),
        kind: 'room',
        term: 'general',
        fetchImpl,
      })
    ).resolves.toEqual([expect.objectContaining({ id: 'r1', team: false })]);
  });
});

describe('mentionAvatarUrl', () => {
  it('points at the avatar route under the workspace path', () => {
    const workspace = 'https://chat.example.com/team';
    expect(
      mentionAvatarUrl(workspace, {
        kind: 'user',
        id: 'u1',
        username: 'jean.b',
      })
    ).toBe('https://chat.example.com/team/avatar/jean.b?size=56');
    expect(
      mentionAvatarUrl(workspace, {
        kind: 'room',
        id: 'r/1',
        name: 'general',
        type: 'c',
      })
    ).toBe('https://chat.example.com/team/avatar/room/r%2F1?size=56');
  });

  it('refuses a name that leaves the avatar route', () => {
    expect(
      mentionAvatarUrl('https://chat.example.com', {
        kind: 'user',
        id: 'u1',
        username: '..',
      })
    ).toBeNull();
  });
});

describe('fetchAccountUser', () => {
  it('reads the username and the name of the token user, with the token', async () => {
    const { fetchImpl, calls } = fetchFor({
      me: () =>
        json({ _id: 'U', username: 'jean.brito', name: ' Jean Brito ' }),
    });

    await expect(fetchAccountUser(credentials, fetchImpl)).resolves.toEqual({
      username: 'jean.brito',
      name: 'Jean Brito',
    });
    expect(calls[0].init).toMatchObject({
      headers: { authorization: 'Bearer T' },
      redirect: 'error',
    });
  });

  it.each([
    [1, true],
    [2, false],
    [0, undefined],
  ])('reads clock mode %s as hour12 %s', async (clockMode, hour12) => {
    const { fetchImpl } = fetchFor({
      me: () =>
        json({ username: 'jean', settings: { preferences: { clockMode } } }),
    });
    const user = await fetchAccountUser(credentials, fetchImpl);
    expect(user?.hour12).toBe(hour12);
  });

  it('gives no user when the workspace answers without a username', async () => {
    const { fetchImpl } = fetchFor({ me: () => json({ _id: 'U' }) });

    await expect(fetchAccountUser(credentials, fetchImpl)).resolves.toBeNull();
  });
});

describe('fetchUsesRealNames', () => {
  const answer = (value: unknown) =>
    fetchFor({
      'settings.public': () =>
        json({ settings: [{ _id: 'UI_Use_Real_Name', value }] }),
    });

  it.each([true, false])('reads the setting as %s', async (value) => {
    const { fetchImpl, calls } = answer(value);
    await expect(fetchUsesRealNames(credentials, fetchImpl)).resolves.toBe(
      value
    );
    expect(calls[0].url.searchParams.get('_id')).toBe('UI_Use_Real_Name');
  });

  it('keeps the usernames when the workspace refuses the setting', async () => {
    const { fetchImpl } = fetchFor({});
    await expect(fetchUsesRealNames(credentials, fetchImpl)).resolves.toBe(
      false
    );
  });
});

describe('agentAccountMismatch', () => {
  it('finds no mismatch and asks nothing when the view user is the token user', async () => {
    const { fetchImpl, calls } = fetchFor({});

    await expect(
      agentAccountMismatch({
        credentials,
        viewUserId: 'U',
        isViewLoggedIn: true,
        fetchImpl,
      })
    ).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('finds no mismatch for a logged-in view that has not loaded its login in time', async () => {
    const { fetchImpl, calls } = fetchFor({});

    await expect(
      agentAccountMismatch({
        credentials,
        viewUserId: undefined,
        isViewLoggedIn: true,
        fetchImpl,
      })
    ).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('names the token user when another user or no user is logged in to the view', async () => {
    const { fetchImpl, calls } = fetchFor({
      me: () => json({ _id: 'U', username: 'jean.brito' }),
    });

    await expect(
      agentAccountMismatch({
        credentials,
        viewUserId: 'V',
        isViewLoggedIn: true,
        fetchImpl,
      })
    ).resolves.toEqual({ agentUsername: 'jean.brito' });
    await expect(
      agentAccountMismatch({
        credentials,
        viewUserId: undefined,
        isViewLoggedIn: false,
        fetchImpl,
      })
    ).resolves.toEqual({ agentUsername: 'jean.brito' });
    expect(calls[0].url.pathname).toBe('/api/v1/me');
    expect(calls[0].init.redirect).toBe('error');
  });
});

describe('viewUserWhenLoaded', () => {
  const step = { stepMs: 1 };

  it('waits for the login of a view that the saved state calls logged in', async () => {
    const read = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue('U');

    await expect(viewUserWhenLoaded(read, () => true, step)).resolves.toBe('U');
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('does not wait for a view that is logged out', async () => {
    const read = jest.fn().mockResolvedValue(undefined);

    await expect(
      viewUserWhenLoaded(read, () => false, step)
    ).resolves.toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('stops waiting at the time limit', async () => {
    const read = jest.fn().mockResolvedValue(undefined);

    await expect(
      viewUserWhenLoaded(read, () => true, { stepMs: 1, timeoutMs: 20 })
    ).resolves.toBeUndefined();
  });
});

describe('fetchUserCard', () => {
  it('reads the user with the token, and gives the direct message link', async () => {
    const { fetchImpl, calls } = fetchFor({
      'users.info': () =>
        json({
          user: {
            _id: 'u1',
            username: 'diego.mello',
            name: 'Diego Mello',
            status: 'away',
            statusText: 'In a meeting',
            utcOffset: -3,
          },
        }),
    });
    await expect(
      fetchUserCard({ credentials, username: 'diego.mello', fetchImpl })
    ).resolves.toEqual({
      id: 'u1',
      username: 'diego.mello',
      name: 'Diego Mello',
      status: 'away',
      statusText: 'In a meeting',
      utcOffset: -3,
      directMessageUrl: 'https://chat.example.com/direct/diego.mello',
    });
    expect(calls[0].url.searchParams.get('username')).toBe('diego.mello');
    expect(calls[0].init.headers).toEqual({
      authorization: 'Bearer T',
    });
  });

  it('reads a UTF-8 username, for workspaces that allow them', async () => {
    const { fetchImpl, calls } = fetchFor({
      'users.info': () =>
        json({ user: { _id: 'u2', username: 'joão.müller' } }),
    });
    await expect(
      fetchUserCard({ credentials, username: 'joão.müller', fetchImpl })
    ).resolves.toMatchObject({
      id: 'u2',
      directMessageUrl: 'https://chat.example.com/direct/jo%C3%A3o.m%C3%BCller',
    });
    expect(calls[0].url.searchParams.get('username')).toBe('joão.müller');
  });

  it('gives null for a name that is no user, and asks nothing for a name that is no username', async () => {
    const { fetchImpl, calls } = fetchFor({
      'users.info': () =>
        json({ success: false, error: 'User not found.' }, 400),
    });
    await expect(
      fetchUserCard({ credentials, username: 'nobody', fetchImpl })
    ).resolves.toBeNull();
    await expect(
      fetchUserCard({ credentials, username: '../me', fetchImpl })
    ).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('fails, not null, when the workspace cannot answer, so a stored card stays', async () => {
    const { fetchImpl } = fetchFor({
      'users.info': () => json({ success: false }, 503),
    });
    await expect(
      fetchUserCard({ credentials, username: 'diego.mello', fetchImpl })
    ).rejects.toThrow('users.info answered 503');
  });
});
