import type { AgentMention, AgentPresence } from '../common';

type Credentials = { workspaceUrl: string; userId: string; token: string };

type SpotlightUser = {
  _id: string;
  username?: string;
  name?: string;
  status?: string;
};
type SpotlightRoom = {
  _id: string;
  t?: string;
  name?: string;
  fname?: string;
  teamMain?: boolean;
};

const MAX_RESULTS = 10;

// Public and private rooms; DMs and omnichannel rooms are not offered.
const isRoomType = (type: unknown): type is 'c' | 'p' =>
  type === 'c' || type === 'p';

const isPresence = (status: unknown): status is AgentPresence =>
  status === 'online' ||
  status === 'away' ||
  status === 'busy' ||
  status === 'offline';

const AVATAR_SIZE = 56;

/** The avatar of a user or a room, as the workspace serves it; null for a name that leaves the avatar route. */
export const mentionAvatarUrl = (
  workspaceUrl: string,
  mention: AgentMention
): string | null => {
  const base = new URL(workspaceUrl.replace(/\/?$/, '/'));
  const route =
    mention.kind === 'user'
      ? `avatar/${encodeURIComponent(mention.username)}`
      : `avatar/room/${encodeURIComponent(mention.id)}`;
  const url = new URL(route, base);
  // A name such as `..` resolves to another route of the workspace.
  if (!url.pathname.startsWith(`${base.pathname}avatar/`)) return null;
  url.searchParams.set('size', String(AVATAR_SIZE));
  return url.href;
};

const getJson = async (
  { workspaceUrl, userId, token }: Credentials,
  route: string,
  params: Record<string, string>,
  fetchImpl: typeof fetch
) => {
  const url = new URL(`api/v1/${route}`, workspaceUrl.replace(/\/?$/, '/'));
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  // A redirect could carry the token to another host, so none is followed.
  const response = await fetchImpl(url, {
    headers: { 'x-user-id': userId, 'x-auth-token': token },
    redirect: 'error',
  });
  if (!response.ok) throw new Error(`${route} answered ${response.status}`);
  return response.json();
};

/**
 * The users or rooms that match what the user typed after `@` or `#`, like the
 * workspace's own composer: the rooms the user joined first, then other public rooms.
 */
export const searchMentions = async ({
  credentials,
  kind,
  term,
  fetchImpl = fetch,
}: {
  credentials: Credentials;
  kind: AgentMention['kind'];
  term: string;
  fetchImpl?: typeof fetch;
}): Promise<AgentMention[]> => {
  if (kind === 'user') {
    // The prefix limits spotlight to users; without it a large workspace took 12.6 s, with it 2.5 s.
    const { users = [] } = (await getJson(
      credentials,
      'spotlight',
      { query: `@${term}` },
      fetchImpl
    )) as { users?: SpotlightUser[] };
    return users
      .flatMap(({ _id, username, name, status }) =>
        username
          ? [
              {
                kind: 'user' as const,
                id: _id,
                username,
                name,
                status: isPresence(status) ? status : undefined,
              },
            ]
          : []
      )
      .slice(0, MAX_RESULTS);
  }

  const [joined, others] = await Promise.all([
    getJson(
      credentials,
      'rooms.autocomplete.channelAndPrivate',
      { selector: JSON.stringify({ name: term }) },
      fetchImpl
    ) as Promise<{ items?: SpotlightRoom[] }>,
    // Rooms the user has not joined are extra; the joined ones still show without them.
    (
      getJson(
        credentials,
        'spotlight',
        { query: `#${term}` },
        fetchImpl
      ) as Promise<{
        rooms?: SpotlightRoom[];
      }>
    ).catch(() => ({ rooms: [] })),
  ]);
  const seen = new Set<string>();
  return [...(joined.items ?? []), ...(others.rooms ?? [])]
    .flatMap(({ _id, t, name, fname, teamMain }) => {
      if (!name || !isRoomType(t) || seen.has(_id)) return [];
      seen.add(_id);
      return [
        {
          kind: 'room' as const,
          id: _id,
          name,
          fname,
          type: t,
          team: teamMain,
        },
      ];
    })
    .slice(0, MAX_RESULTS);
};
