import type { AgentMention, AgentPresence, AgentUserCard } from '../common';
import type { WorkspaceAuth } from './auth';
import { restJson } from './auth';

type Credentials = WorkspaceAuth & { workspaceUrl: string };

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

type Subscription = {
  rid: string;
  t?: string;
  name?: string;
  fname?: string;
  /** When the user last opened the room. */
  ls?: string;
};

type RoomMention = Extract<AgentMention, { kind: 'room' }>;

const MAX_RESULTS = 10;

// The keystrokes of one mention share the list, and the next mention loads it again, so a room
// joined or renamed a moment ago shows.
const JOINED_ROOMS_TTL_MS = 10_000;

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

const getJson = (
  credentials: Credentials,
  route: string,
  query: Record<string, string>,
  fetchImpl: typeof fetch
) => restJson<unknown>(credentials, route, { query }, fetchImpl);

type JoinedRooms = {
  rooms: RoomMention[];
  /** The room ID of the direct messages with each person, by their username. */
  directMessages: Map<string, string>;
};

const loadJoinedRooms = async (
  credentials: Credentials,
  fetchImpl: typeof fetch
): Promise<JoinedRooms> => {
  const [{ update = [] }, { teams = [] }] = await Promise.all([
    getJson(credentials, 'subscriptions.get', {}, fetchImpl) as Promise<{
      update?: Subscription[];
    }>,
    // Without the team list, team rooms show as plain rooms.
    (
      getJson(
        credentials,
        'teams.list',
        { count: '100' },
        fetchImpl
      ) as Promise<{
        teams?: { roomId?: string }[];
      }>
    ).catch(() => ({ teams: [] })),
  ]);
  const teamRooms = new Set(teams.map(({ roomId }) => roomId));
  const lastSeen = (subscription: Subscription) =>
    Date.parse(subscription.ls ?? '') || 0;
  return {
    rooms: update
      .filter(({ name, t }) => name && isRoomType(t))
      .sort((a, b) => lastSeen(b) - lastSeen(a))
      .map(({ rid, t, name, fname }) => ({
        kind: 'room' as const,
        id: rid,
        name: name as string,
        fname,
        type: t as 'c' | 'p',
        team: teamRooms.has(rid),
      })),
    // A direct message with one person carries their username as its name; its ID can be random.
    directMessages: new Map(
      update.flatMap(({ t, name, rid }) =>
        t === 'd' && name && !name.includes(',') ? [[name, rid] as const] : []
      )
    ),
  };
};

const joinedRooms = new Map<
  string,
  { loadedAt: number; rooms: Promise<JoinedRooms> }
>();

/** The rooms the user joined, the most recently opened first, as the workspace's composer lists them. */
const joinedRoomsOf = (credentials: Credentials, fetchImpl: typeof fetch) => {
  const key = `${credentials.workspaceUrl}\n${credentials.userId}`;
  const cached = joinedRooms.get(key);
  if (cached && Date.now() - cached.loadedAt < JOINED_ROOMS_TTL_MS) {
    return cached.rooms;
  }
  const entry = {
    loadedAt: Date.now(),
    rooms: loadJoinedRooms(credentials, fetchImpl),
  };
  joinedRooms.set(key, entry);
  // A failed load is tried again on the next keystroke.
  entry.rooms.catch(() => {
    if (joinedRooms.get(key) === entry) joinedRooms.delete(key);
  });
  return entry.rooms;
};

/**
 * The users or rooms that match what the user typed after `@` or `#`, like the
 * workspace's own composer: the joined rooms, the most recently opened first, then other public rooms.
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
    const [{ users = [] }, joined] = await Promise.all([
      // The prefix limits spotlight to users; without it a large workspace took 12.6 s, with it 2.5 s.
      getJson(
        credentials,
        'spotlight',
        { query: `@${term}` },
        fetchImpl
      ) as Promise<{
        users?: SpotlightUser[];
      }>,
      // The direct messages are extra; the people still show without them.
      joinedRoomsOf(credentials, fetchImpl).catch(() => null),
    ]);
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
                roomId: joined?.directMessages.get(username),
              },
            ]
          : []
      )
      .slice(0, MAX_RESULTS);
  }

  const [{ rooms: joined }, others, exact] = await Promise.all([
    joinedRoomsOf(credentials, fetchImpl),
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
    // Spotlight sorts by name, uppercase first, and stops at five rooms, so it can cut the exact name.
    term
      ? (
          getJson(
            credentials,
            'rooms.info',
            { roomName: term },
            fetchImpl
          ) as Promise<{ room?: SpotlightRoom }>
        ).then(
          ({ room }) => room,
          () => undefined
        )
      : undefined,
  ]);
  const lowerTerm = term.toLowerCase();
  const matches = joined.filter(({ name, fname }) =>
    [name, fname].some((text) => text?.toLowerCase().includes(lowerTerm))
  );
  const seen = new Set(matches.map(({ id }) => id));
  const notJoined = [
    ...(exact ? [exact] : []),
    ...(others.rooms ?? []),
  ].flatMap(({ _id, t, name, fname, teamMain }): RoomMention[] => {
    if (!name || !isRoomType(t) || seen.has(_id)) return [];
    seen.add(_id);
    return [{ kind: 'room', id: _id, name, fname, type: t, team: teamMain }];
  });
  const rooms = [...matches, ...notJoined];
  const isExact = ({ name, fname }: RoomMention) =>
    [name, fname].some((text) => text?.toLowerCase() === lowerTerm);
  return [
    ...rooms.filter(isExact),
    ...rooms.filter((room) => !isExact(room)),
  ].slice(0, MAX_RESULTS);
};

export type AccountUser = {
  username: string;
  name?: string;
  /** The clock that the user chose in the workspace; absent when they chose none. */
  hour12?: boolean;
};

/** The user the token belongs to, so the agent knows who "I" is; null when the workspace does not say. */
export const fetchAccountUser = async (
  credentials: Credentials,
  fetchImpl: typeof fetch = fetch
): Promise<AccountUser | null> => {
  const { username, name, settings } = (await getJson(
    credentials,
    'me',
    {},
    fetchImpl
  )) as {
    username?: unknown;
    name?: unknown;
    settings?: { preferences?: { clockMode?: unknown } };
  };
  if (typeof username !== 'string' || !username) return null;
  const clockMode = settings?.preferences?.clockMode;
  return {
    username,
    ...(typeof name === 'string' && name.trim() && { name: name.trim() }),
    ...((clockMode === 1 || clockMode === 2) && { hour12: clockMode === 1 }),
  };
};

/** Whether the workspace shows people by their full name; false when it does not say. */
export const fetchUsesRealNames = async (
  credentials: Credentials,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> => {
  try {
    const { settings } = (await getJson(
      credentials,
      'settings.public',
      { _id: 'UI_Use_Real_Name' },
      fetchImpl
    )) as { settings?: { _id?: unknown; value?: unknown }[] };
    return !!settings?.some(
      ({ _id, value }) => _id === 'UI_Use_Real_Name' && value === true
    );
  } catch {
    return false;
  }
};

/**
 * The user logged in to the view. At startup the saved state says logged in before the view
 * has its login, so it waits for the login while that state holds, up to the time limit.
 */
export const viewUserWhenLoaded = async (
  readViewUserId: () => Promise<string | undefined>,
  isViewLoggedIn: () => boolean,
  { timeoutMs = 10_000, stepMs = 250 } = {}
): Promise<string | undefined> => {
  const deadline = Date.now() + timeoutMs;
  const attempt = async (): Promise<string | undefined> => {
    const userId = await readViewUserId();
    if (userId || !isViewLoggedIn() || Date.now() >= deadline) return userId;
    await new Promise((resolve) => setTimeout(resolve, stepMs));
    return attempt();
  };
  return attempt();
};

/**
 * The token's username, when the workspace view is not logged in as the
 * token's user, so the agent cannot work; null when they are the same user.
 */
export const agentAccountMismatch = async ({
  credentials,
  viewUserId,
  isViewLoggedIn,
  fetchImpl = fetch,
}: {
  credentials: Credentials;
  viewUserId: string | undefined;
  /** The saved login state, which a logout clears. */
  isViewLoggedIn: boolean;
  fetchImpl?: typeof fetch;
}): Promise<{ agentUsername: string | null } | null> => {
  if (viewUserId === credentials.userId) return null;
  // A view still loading its login, as on a slow network, is not another user; a logout asks again.
  if (!viewUserId && isViewLoggedIn) return null;
  const user = await fetchAccountUser(credentials, fetchImpl);
  return { agentUsername: user?.username ?? null };
};

// Letters of any script, for workspaces that allow UTF-8 usernames.
const USERNAME = /^[\p{L}\p{N}_.-]{1,64}$/u;

/**
 * The name the workspace shows for a room the user joined, such as the other person of a
 * direct message, whose link carries only the room ID. Null when the user did not join it.
 */
export const fetchRoomLabel = async ({
  credentials,
  roomId,
  fetchImpl = fetch,
}: {
  credentials: Credentials;
  roomId: string;
  fetchImpl?: typeof fetch;
}): Promise<string | null> => {
  try {
    const { subscription } = (await getJson(
      credentials,
      'subscriptions.getOne',
      { roomId },
      fetchImpl
    )) as { subscription?: { fname?: string; name?: string } };
    return subscription?.fname || subscription?.name || null;
  } catch {
    return null;
  }
};

/** The title of a discussion, whose name and link are a generated ID; null when it cannot be read. */
export const fetchDiscussionLabel = async ({
  credentials,
  name,
  fetchImpl = fetch,
}: {
  credentials: Credentials;
  name: string;
  fetchImpl?: typeof fetch;
}): Promise<string | null> => {
  try {
    const { room } = (await getJson(
      credentials,
      'rooms.info',
      { roomName: name },
      fetchImpl
    )) as { room?: SpotlightRoom };
    return room?.fname || null;
  } catch {
    return null;
  }
};

/** What the card of a person named in an answer shows, with the person's user id and without the avatar; null for a name that is no user. */
export const fetchUserCard = async ({
  credentials,
  username,
  fetchImpl = fetch,
}: {
  credentials: Credentials;
  username: string;
  fetchImpl?: typeof fetch;
}): Promise<
  | (Omit<AgentUserCard, 'avatar'> & { id: string; directMessageUrl: string })
  | null
> => {
  if (!USERNAME.test(username)) return null;
  let user: Record<string, unknown> | undefined;
  try {
    ({ user } = (await getJson(
      credentials,
      'users.info',
      { username },
      fetchImpl
    )) as {
      user?: Record<string, unknown>;
    });
  } catch (error) {
    // The workspace answers 400 for a name that is no user; any other failure says nothing about the user.
    const { status } = (error ?? {}) as { status?: unknown };
    if (status === 400 || status === 404) return null;
    throw error;
  }
  if (typeof user?.username !== 'string' || typeof user._id !== 'string')
    return null;
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value : undefined;
  return {
    id: user._id,
    username: user.username,
    name: text(user.name),
    status: isPresence(user.status) ? user.status : undefined,
    statusText: text(user.statusText),
    utcOffset:
      typeof user.utcOffset === 'number' && Number.isFinite(user.utcOffset)
        ? user.utcOffset
        : undefined,
    directMessageUrl: new URL(
      `direct/${encodeURIComponent(user.username)}`,
      credentials.workspaceUrl.replace(/\/?$/, '/')
    ).href,
  };
};
