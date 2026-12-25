import { BUILT_IN_SKILLS, builtInSkillsFor } from './builtInSkills';
import type { FollowUpMessage } from './followUps';
import { createFollowUpTools, unansweredMentions } from './followUps';

const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const at = (daysAgo: number) =>
  new Date(NOW - daysAgo * 24 * 60 * 60 * 1000).toISOString();

const mention = (
  _id: string,
  daysAgo: number,
  extra: Partial<FollowUpMessage> = {}
): FollowUpMessage => ({
  _id,
  ts: at(daysAgo),
  msg: `@me ${_id}?`,
  u: { _id: 'ANA', username: 'ana' },
  ...extra,
});

const own = (daysAgo: number, tmid?: string): FollowUpMessage => ({
  _id: `own-${daysAgo}-${tmid ?? 'room'}`,
  ts: at(daysAgo),
  u: { _id: 'ME' },
  ...(tmid && { tmid }),
});

describe('unansweredMentions', () => {
  const ids = (mentions: FollowUpMessage[], answers: FollowUpMessage[]) =>
    unansweredMentions(mentions, answers, 'ME', NOW).map(({ _id }) => _id);

  it('keeps a mention that the user did not answer, the newest first', () => {
    expect(ids([mention('old', 3), mention('new', 1)], [])).toEqual([
      'new',
      'old',
    ]);
  });

  it('drops a mention that the user answered later in the room', () => {
    expect(ids([mention('a', 3), mention('b', 1)], [own(2)])).toEqual(['b']);
  });

  it('drops a thread mention only for a later answer in the same thread', () => {
    const asked = mention('t', 3, { tmid: 'T1' });
    expect(ids([asked], [own(2)])).toEqual(['t']);
    expect(ids([asked], [own(2, 'OTHER')])).toEqual(['t']);
    expect(ids([asked], [own(2, 'T1')])).toEqual([]);
  });

  it('drops a room mention that the user answered in its own thread', () => {
    expect(ids([mention('m', 3)], [own(2, 'm')])).toEqual([]);
  });

  it('keeps a mention that the user answered only before it', () => {
    expect(ids([mention('m', 2)], [own(3)])).toEqual(['m']);
  });

  it('leaves out mentions older than 7 days, the user’s own and system messages', () => {
    expect(
      ids(
        [
          mention('old', 8),
          mention('mine', 1, { u: { _id: 'ME' } }),
          mention('system', 1, { t: 'ujt' }),
        ],
        []
      )
    ).toEqual([]);
  });

  it('counts no answer of another user or an encrypted message', () => {
    expect(
      ids(
        [mention('m', 3)],
        [
          { ...own(2), u: { _id: 'SIMILAR' } },
          { ...own(1), t: 'e2e' },
        ]
      )
    ).toEqual(['m']);
  });
});

describe('the follow-ups switch', () => {
  it('lists the skill when absent or on, and not when off', () => {
    const names = (followUps?: boolean) =>
      builtInSkillsFor({ followUps }).map(({ name }) => name);
    expect(names(undefined)).toContain('follow-ups');
    expect(names(true)).toContain('follow-ups');
    expect(names(false)).not.toContain('follow-ups');
    expect(names(false)).toHaveLength(BUILT_IN_SKILLS.length - 1);
  });

  it('gives the tool only to a session that starts with it on', () => {
    const tools = (on: boolean) =>
      createFollowUpTools({
        credentials: async () => {
          throw new Error('not read');
        },
        isEnabled: () => on,
        onSeenUrls: () => undefined,
      }).tools.map(({ name }) => name);
    expect(tools(true)).toEqual(['get_follow_ups']);
    expect(tools(false)).toEqual([]);
  });
});

describe('get_follow_ups', () => {
  it('lists the unanswered mentions with their links and marks the links as seen', async () => {
    const searched: string[] = [];
    const fetchImpl = (async (input: URL) => {
      const { pathname, searchParams } = input;
      const answer = (body: unknown) => new Response(JSON.stringify(body));
      if (pathname.endsWith('/subscriptions.get')) {
        return answer({
          update: [
            { rid: 'R1', t: 'c', name: 'general', _updatedAt: at(1) },
            { rid: 'R2', t: 'p', name: 'team', _updatedAt: at(2) },
            { rid: 'L', t: 'l', name: 'visitor', _updatedAt: at(1) },
          ],
        });
      }
      const roomId = searchParams.get('roomId');
      if (pathname.endsWith('/chat.getMentionedMessages')) {
        if (roomId === 'L') throw new Error('omnichannel is not read');
        return answer({
          messages:
            roomId === 'R1'
              ? [mention('m1', 2, { rid: 'R1' })]
              : [mention('m2', 2, { rid: 'R2', tmid: 'T' })],
        });
      }
      searched.push(roomId ?? '');
      return answer({ messages: roomId === 'R2' ? [own(1, 'T')] : [] });
    }) as typeof fetch;
    const seen: string[][] = [];
    const tools = createFollowUpTools({
      credentials: async () => ({
        workspaceUrl: 'https://chat.example.com/',
        userId: 'ME',
        token: 'T',
      }),
      isEnabled: () => true,
      onSeenUrls: (urls) => seen.push(urls),
      now: () => NOW,
      fetchImpl,
    });

    const result = (await tools.call('get_follow_ups', {})) as {
      content: { text: string }[];
    };

    expect(JSON.parse(result.content[0].text)).toEqual({
      followUps: [
        expect.objectContaining({
          roomId: 'R1',
          room: 'general',
          messageId: 'm1',
          from: 'ana',
          link: 'https://chat.example.com/channel/general?msg=m1',
        }),
      ],
    });
    expect(searched.sort()).toEqual(['R1', 'R2']);
    expect(seen).toEqual([['https://chat.example.com/channel/general?msg=m1']]);
  });

  it('counts a refused room and the rooms past the read limit as not checked', async () => {
    const read: string[] = [];
    const fetchImpl = (async (input: URL) => {
      const { pathname, searchParams } = input;
      const answer = (body: unknown) => new Response(JSON.stringify(body));
      if (pathname.endsWith('/subscriptions.get')) {
        return answer({
          update: Array.from({ length: 12 }, (_, i) => ({
            rid: `R${i}`,
            t: 'c',
            name: `room${i}`,
            _updatedAt: at(12 - i),
          })),
        });
      }
      const roomId = searchParams.get('roomId') ?? '';
      if (pathname.endsWith('/chat.getMentionedMessages')) {
        read.push(roomId);
        if (roomId === 'R11') return new Response('{}', { status: 429 });
        return answer({ messages: [] });
      }
      return answer({ messages: [] });
    }) as typeof fetch;
    const tools = createFollowUpTools({
      credentials: async () => ({
        workspaceUrl: 'https://chat.example.com/',
        userId: 'ME',
        token: 'T',
      }),
      isEnabled: () => true,
      onSeenUrls: () => undefined,
      now: () => NOW,
      fetchImpl,
    });

    const result = (await tools.call('get_follow_ups', {})) as {
      content: { text: string }[];
    };

    expect(read).toHaveLength(10);
    expect(JSON.parse(result.content[0].text)).toEqual({
      followUps: [],
      roomsNotChecked: 3,
    });
  });

  it('keeps the rooms it searched when the workspace refuses the search of another', async () => {
    const fetchImpl = (async (input: URL) => {
      const { pathname, searchParams } = input;
      const answer = (body: unknown) => new Response(JSON.stringify(body));
      if (pathname.endsWith('/subscriptions.get')) {
        return answer({
          update: [
            { rid: 'R1', t: 'c', name: 'general', _updatedAt: at(1) },
            { rid: 'R2', t: 'p', name: 'team', _updatedAt: at(2) },
          ],
        });
      }
      const roomId = searchParams.get('roomId');
      if (pathname.endsWith('/chat.getMentionedMessages')) {
        return answer({
          messages: [mention(`m-${roomId}`, 2, { rid: roomId ?? '' })],
        });
      }
      if (roomId === 'R2') return new Response('{}', { status: 429 });
      return answer({ messages: [] });
    }) as typeof fetch;
    const tools = createFollowUpTools({
      credentials: async () => ({
        workspaceUrl: 'https://chat.example.com/',
        userId: 'ME',
        token: 'T',
      }),
      isEnabled: () => true,
      onSeenUrls: () => undefined,
      now: () => NOW,
      fetchImpl,
    });

    const result = (await tools.call('get_follow_ups', {})) as {
      content: { text: string }[];
    };

    expect(JSON.parse(result.content[0].text)).toEqual({
      followUps: [expect.objectContaining({ roomId: 'R1', messageId: 'm-R1' })],
      roomsNotChecked: 1,
    });
  });

  it('refuses a call after the user turns the switch off', async () => {
    let on = true;
    const tools = createFollowUpTools({
      credentials: async () => {
        throw new Error('not read');
      },
      isEnabled: () => on,
      onSeenUrls: () => undefined,
    });
    on = false;
    await expect(tools.call('get_follow_ups', {})).rejects.toThrow(
      'The user turned follow-ups off.'
    );
  });
});
