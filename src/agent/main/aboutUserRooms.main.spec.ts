import { loadWrittenRooms, searchOwnMessages } from './aboutUserRooms';

const NOW = new Date(2026, 11, 12, 10);
const lately = new Date(2026, 11, 10).toISOString();

describe('loadWrittenRooms', () => {
  const load = async (
    update: unknown[],
    counts: Record<string, number>,
    username?: string
  ) => {
    const searches: URLSearchParams[] = [];
    const { rooms, others } = await loadWrittenRooms(
      {
        workspaceUrl: 'https://chat.example.com/',
        userId: 'ME',
        token: 'T',
        username,
      },
      (async (input: URL) => {
        const { pathname, searchParams } = input;
        const answer = (body: unknown, ok = true) =>
          new Response(JSON.stringify(body), { status: ok ? 200 : 429 });
        if (pathname.endsWith('/subscriptions.get')) return answer({ update });
        searches.push(searchParams);
        const count = counts[searchParams.get('roomId') ?? ''];
        return count === undefined
          ? answer({ error: 'Too many requests' }, false)
          : answer({
              messages: [
                ...Array(count).fill({ u: { _id: 'ME' } }),
                { u: { _id: 'ME' }, t: 'e2e' },
                { u: { _id: 'SIMILAR' } },
              ],
            });
      }) as typeof fetch,
      NOW
    );
    return { rooms, others, searches };
  };

  it('counts the messages of the user, the most first, and asks only for their own', async () => {
    const { rooms, searches } = await load(
      [
        { rid: 'A', t: 'c', name: 'general', lr: lately },
        { rid: 'ANAME', t: 'd', name: 'ana', fname: 'Ana', lr: lately },
        { rid: 'LIMIT', t: 'p', name: 'team', lr: lately },
      ],
      { A: 3, ANAME: 40 }
    );

    expect(rooms).toEqual([
      {
        mention: {
          kind: 'user',
          id: 'ANA',
          username: 'ana',
          name: 'Ana',
          roomId: 'ANAME',
        },
        messages: 40,
      },
      {
        mention: { kind: 'room', id: 'A', name: 'general', type: 'c' },
        messages: 3,
      },
      // The workspace refused the count, and the user can still choose the room.
      {
        mention: { kind: 'room', id: 'LIMIT', name: 'team', type: 'p' },
        messages: null,
      },
    ]);
    expect(searches[0].get('searchText')).toBe('from:me after:12-11-2026');
  });

  it.each([
    ['jo+test@corp.com', 'test'],
    ['me+ana.li', 'ana.li'],
    ['jo@corp.com', 'me'],
    ['+++', 'me'],
  ])(
    'searches for %s with a part that the workspace can read',
    async (username, from) => {
      const queries: string[] = [];
      const found = await searchOwnMessages(
        {
          workspaceUrl: 'https://chat.example.com/',
          userId: 'ME',
          token: 'T',
          username,
        },
        { roomId: 'R', since: NOW },
        0,
        (async ({ searchParams }: URL) => {
          queries.push(searchParams.get('searchText') ?? '');
          return new Response(JSON.stringify({ messages: [] }));
        }) as unknown as typeof fetch
      );

      expect(found).toEqual([]);
      expect(queries).toEqual([`from:${from} after:12-12-2026`]);
    }
  );

  it('leaves the agent half of the ten searches that a workspace allows in a minute', async () => {
    const ids = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'];
    const { rooms, others, searches } = await load(
      ids.map((rid) => ({ rid, t: 'c', name: rid, lr: lately })),
      { R1: 99 }
    );

    expect(searches).toHaveLength(5);
    expect(others).toEqual([{ kind: 'room', id: 'R6', name: 'R6', type: 'c' }]);
    // The search was full, with one message that does not count.
    expect(rooms[0]).toMatchObject({ messages: 99, hasMore: true });
  });

  it('leaves out encrypted, group and own direct messages, and keeps older rooms apart', async () => {
    const { rooms, others, searches } = await load(
      [
        { rid: 'OLD', t: 'c', name: 'old', lr: '2026-01-01T00:00:00Z' },
        { rid: 'NEVER', t: 'c', name: 'never' },
        { rid: 'SECRET', t: 'p', name: 'secret', lr: lately },
        { rid: 'MEME', t: 'd', name: 'jo', lr: lately },
        { rid: 'x7Yz', t: 'd', name: 'ana,bob', lr: lately },
      ],
      { SECRET: 0 }
    );

    expect(rooms).toEqual([]);
    expect(others).toEqual([
      { kind: 'room', id: 'OLD', name: 'old', type: 'c' },
    ]);
    expect(searches.map((query) => query.get('roomId'))).toEqual(['SECRET']);
  });

  it("reads a direct message with a random ID, and never the user's own", async () => {
    const dms = [
      { rid: 'rAna', t: 'd', name: 'ana', fname: 'Ana', lr: lately },
      { rid: 'rOwn', t: 'd', name: 'me', lr: lately },
    ];

    const known = await load(dms, { rAna: 3, rOwn: 9 }, 'me');
    expect(known.rooms).toEqual([
      {
        mention: {
          kind: 'user',
          id: 'rAna',
          username: 'ana',
          name: 'Ana',
          roomId: 'rAna',
        },
        messages: 3,
      },
    ]);
    // Without the user's name, a random ID can be the user's own direct message.
    const unknown = await load(dms, { rAna: 3, rOwn: 9 });
    expect(unknown.searches).toEqual([]);
  });
});
