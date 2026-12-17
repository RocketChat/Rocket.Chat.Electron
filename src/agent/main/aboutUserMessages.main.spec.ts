import type { AgentMention } from '../common';
import { readOwnMessages } from './aboutUserMessages';

const general: AgentMention = {
  kind: 'room',
  id: 'G',
  name: 'general',
  type: 'c',
};
const ana: AgentMention = {
  kind: 'user',
  id: 'ANA',
  username: 'ana',
  roomId: 'ANAME',
};
const message = (msg: string, author = 'ME') => ({
  msg,
  ts: '2026-12-01T10:00:00Z',
  u: { _id: author },
});
const page = (count: number, msg = 'Hello') =>
  Array.from({ length: count }, () => message(msg));

describe('readOwnMessages', () => {
  // Answers each search with the next page of its room, or with an error.
  const read = async (
    pages: Record<string, (unknown[] | { status: number; error: string })[]>,
    {
      signal = new AbortController().signal,
      onProgress = jest.fn(),
      mentions = [general, ana],
      isDeep = true,
    } = {}
  ) => {
    const searches: URLSearchParams[] = [];
    const wait = jest.fn(async () => undefined);
    const result = readOwnMessages({
      mentions,
      isDeep,
      getCredentials: async () => ({
        workspaceUrl: 'https://chat.example.com/',
        userId: 'ME',
        token: 'T',
      }),
      onProgress,
      signal,
      wait,
      now: new Date(2026, 11, 12, 10),
      fetchImpl: (async ({ searchParams }: URL) => {
        searches.push(searchParams);
        const next = pages[searchParams.get('roomId') ?? '']?.shift() ?? [];
        return Array.isArray(next)
          ? new Response(JSON.stringify({ messages: next }))
          : new Response(JSON.stringify(next), { status: next.status });
      }) as unknown as typeof fetch,
    });
    return { result, searches, wait };
  };

  it('pages through each room and gives only what the user wrote', async () => {
    const { result, searches } = await read({
      G: [page(100), [message('[ ](https://x/?msg=1) Last one')]],
      ANAME: [
        [message('Hi Ana'), { ...message('cipher'), t: 'e2e' }, message('')],
      ],
    });
    const { text, sources } = (await result)!;

    expect(
      searches.map((query) => [query.get('roomId'), query.get('offset')])
    ).toEqual([
      ['G', '0'],
      ['ANAME', '0'],
      ['G', '100'],
      ['ANAME', '3'],
      ['G', '101'],
    ]);
    expect(searches[0].get('searchText')).toBe('from:me after:12-12-2025');
    expect(text).toContain('## #general, room ID G\n- 2026-12-01: Hello');
    expect(text).toContain('- 2026-12-01: Last one');
    expect(text).toContain(
      '## Direct messages with @ana, room ID ANAME\n- 2026-12-01: Hi Ana\n'
    );
    expect(text).not.toContain('cipher');
    expect(sources).toEqual([
      expect.objectContaining({ rid: 'G', name: 'general', messages: 101 }),
      expect.objectContaining({ rid: 'ANAME', messages: 1 }),
    ]);
  });

  it('waits as long as the workspace says, and reads the same page again', async () => {
    const { result, searches, wait } = await read({
      G: [
        { status: 429, error: 'You must wait 34 seconds before trying again.' },
        page(1),
      ],
    });

    await result;
    expect(wait).toHaveBeenCalledWith(35_000);
    expect(
      searches
        .filter((query) => query.get('roomId') === 'G')
        .map((query) => query.get('offset'))
    ).toEqual(['0', '0', '1']);
  });

  it('goes on without a room that never answers, and has the agent say so', async () => {
    const refused = { status: 403, error: 'Not allowed' };
    const down = { status: 504, error: 'Timeout' };
    const some = await read({ G: [refused], ANAME: [page(2)] });
    const found = (await some.result)!;
    expect(found.sources).toHaveLength(1);
    expect(found.text).toContain('Tell the user in one line: #general.');
    expect(some.wait).not.toHaveBeenCalled();

    const none = await read({ G: Array(4).fill(down), ANAME: [refused] });
    await expect(none.result).resolves.toBeNull();
    expect(none.wait.mock.calls).toEqual([[2_000], [10_000], [30_000]]);
  });

  it('tries a page again after failures, so a room is not cut short', async () => {
    const down = { status: 502, error: 'Bad gateway' };
    // Rocket.Chat answers 400 for an error of its own database too.
    const broken = { status: 400, error: 'connection pool closed' };
    const { result } = await read({ G: [page(100), down, broken, page(30)] });

    expect((await result)!.sources[0].messages).toBe(130);
  });

  it('leaves out other people whose username contains the one of the user', async () => {
    const others = Array.from({ length: 100 }, () => message('Not me', 'JOE'));
    const { result, searches } = await read(
      { G: [others, [message('Mine')]] },
      { isDeep: false, mentions: [general] }
    );

    const { text, sources } = (await result)!;
    expect(text).not.toContain('Not me');
    expect(sources[0].messages).toBe(1);
    expect(searches).toHaveLength(2);
  });

  it('stops at the latest also when each page holds other people', async () => {
    const mixed = () => [
      ...page(60),
      ...Array.from({ length: 40 }, () => message('Not me', 'JOE')),
    ];
    const { result, searches } = await read(
      { G: Array.from({ length: 20 }, mixed) },
      { isDeep: false, mentions: [general] }
    );

    expect((await result)!.sources[0].messages).toBe(120);
    expect(searches).toHaveLength(2);
  });

  it('ends a quick read of a room where almost all messages are of a similar name', async () => {
    const rare = () => [
      ...page(1),
      ...Array.from({ length: 99 }, () => message('Not me', 'JOE')),
    ];
    const pages = () => ({ G: Array.from({ length: 20 }, rare) });
    const quick = await read(pages(), { isDeep: false, mentions: [general] });
    const deep = await read(pages(), { mentions: [general] });

    expect((await quick.result)!.sources[0].messages).toBe(3);
    expect(quick.searches).toHaveLength(3);
    expect((await deep.result)!.sources[0].messages).toBe(20);
  });

  it('has the agent name a room where the user wrote nothing', async () => {
    const { result } = await read({ G: [page(1)] });

    expect((await result)!.text).toContain(
      'Tell the user in one line: Direct messages with @ana.'
    );
  });

  it('reads only the latest of each room when the user does not ask for more', async () => {
    const { result, searches } = await read(
      { G: [page(100), page(100)], ANAME: [page(5)] },
      { isDeep: false }
    );

    expect((await result)!.sources.map(({ messages }) => messages)).toEqual([
      100, 5,
    ]);
    expect(searches).toHaveLength(2);
  });

  it('gives no text when the user wrote nothing there in that time', async () => {
    const { result } = await read({});

    await expect(result).resolves.toBeNull();
  });

  it('reads every room, also when the first ones have long messages', async () => {
    const rooms = ['A', 'B', 'C', 'D', 'E', 'F'].map(
      (id): AgentMention => ({ kind: 'room', id, name: id, type: 'c' })
    );
    const long = () =>
      Array.from({ length: 20 }, () => page(100, 'x'.repeat(500)));
    const { result } = await read(
      Object.fromEntries(rooms.map(({ id }) => [id, long()])),
      { mentions: rooms }
    );

    const { sources, text, shortText } = (await result)!;
    expect(sources).toHaveLength(6);
    expect(text.length).toBeLessThan(125_000);
    expect(shortText.length).toBeLessThan(42_000);
    expect(shortText).toContain('## #F, room ID F\n- ');
  });

  it('ends early with what it has when the user stops it', async () => {
    const reading = new AbortController();
    const { result, searches } = await read(
      { G: [page(100), page(100)] },
      {
        signal: reading.signal,
        onProgress: jest.fn(() => reading.abort()),
      }
    );

    expect((await result)!.sources[0].messages).toBe(100);
    expect(searches).toHaveLength(1);
  });

  it('stops when the text is as long as an agent can read', async () => {
    const full = Array.from({ length: 50 }, () => page(100, 'x'.repeat(900)));
    const { result, searches } = await read({ G: full });

    expect((await result)!.text.length).toBeLessThan(121_500);
    expect(searches.length).toBeLessThan(8);
  });
});
