import { mentionAvatarUrl, searchMentions } from './mentions';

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
      headers: { 'x-user-id': 'U', 'x-auth-token': 'T' },
      redirect: 'error',
    });
  });

  it('lists joined rooms first, then other public rooms, without DMs or repeats', async () => {
    const { fetchImpl, calls } = fetchFor({
      'rooms.autocomplete.channelAndPrivate': () =>
        json({
          items: [
            { _id: 'r2', t: 'p', name: 'release', fname: 'Release' },
            { _id: 'r1', t: 'c', name: 'general', teamMain: true },
          ],
        }),
      'spotlight': () =>
        json({
          users: [],
          rooms: [
            { _id: 'r1', t: 'c', name: 'general' },
            { _id: 'r3', t: 'c', name: 'random' },
            { _id: 'd1', t: 'd', name: 'jean' },
          ],
        }),
    });

    const rooms = await searchMentions({
      credentials,
      kind: 'room',
      term: 'r',
      fetchImpl,
    });

    expect(rooms.map(({ id }) => id)).toEqual(['r2', 'r1', 'r3']);
    expect(rooms[1]).toEqual({
      kind: 'room',
      id: 'r1',
      name: 'general',
      fname: undefined,
      type: 'c',
      team: true,
    });
    const params = (route: string) =>
      calls.find(({ url }) => url.pathname.endsWith(route))?.url.searchParams;
    expect(
      params('rooms.autocomplete.channelAndPrivate')?.get('selector')
    ).toBe('{"name":"r"}');
    expect(params('spotlight')?.get('query')).toBe('#r');
  });

  it('still lists the joined rooms when the search for other rooms fails', async () => {
    const { fetchImpl } = fetchFor({
      'rooms.autocomplete.channelAndPrivate': () =>
        json({ items: [{ _id: 'r1', t: 'c', name: 'general' }] }),
      'spotlight': () => json({ success: false }, 400),
    });

    await expect(
      searchMentions({ credentials, kind: 'room', term: '', fetchImpl })
    ).resolves.toMatchObject([{ id: 'r1' }]);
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
