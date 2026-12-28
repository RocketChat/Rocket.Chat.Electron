import type { AgentMention, AgentWrittenRoom } from '../common';
import type { WorkspaceAuth } from './auth';
import { restJson } from './auth';

type Subscription = {
  rid: string;
  t?: string;
  name?: string;
  fname?: string;
  /** When the user last wrote in the room. */
  lr?: string;
};

type FoundMessage = {
  t?: string;
  msg?: string;
  ts?: string;
  u?: { _id?: string };
};

const DAYS = 30;
// A workspace allows 10 searches in a minute by default, and the agent needs the others to read.
const MAX_ROOMS = 5;
const MAX_COUNTED = 100;

const searchDate = (date: Date) =>
  [date.getDate(), date.getMonth() + 1, date.getFullYear()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');

/** The room to read for a mention; a person without direct messages has none. */
export const roomIdOf = (mention: AgentMention) =>
  mention.kind === 'room' ? mention.id : mention.roomId;

/**
 * Whose messages to search for. The workspace reads a username as a pattern, where signs such as
 * the `+` of `jo+test` have a meaning and find nothing. Then the longest plain part of it finds
 * the user, along with others.
 */
const fromOf = (username = '') => {
  if (!/[+*?^$()[\]{}|\\]/.test(username)) return 'me';
  // The part after the @ would find the whole company.
  const parts = username.split('@')[0].match(/[a-z0-9.\-_]+/gi) ?? [];
  return (
    parts
      .filter((part) => part !== 'me')
      .reduce((best, part) => (part.length > best.length ? part : best), '') ||
    'me'
  );
};

/**
 * One page of the messages that the user wrote in a room since a day, the newest first. The
 * workspace finds a part of a username too, so some can be of `maria` when the user is `ana`:
 * compare the author.
 */
export const searchOwnMessages = async (
  credentials: WorkspaceAuth & { workspaceUrl: string; username?: string },
  { roomId, since }: { roomId: string; since: Date },
  offset: number,
  fetchImpl: typeof fetch
): Promise<FoundMessage[]> => {
  const { messages = [] } = await restJson<{ messages?: FoundMessage[] }>(
    credentials,
    'chat.search',
    {
      query: {
        roomId,
        searchText: `from:${fromOf(credentials.username)} after:${searchDate(since)}`,
        count: String(MAX_COUNTED),
        offset: String(offset),
      },
    },
    fetchImpl
  );
  return messages;
};

const mentionOf = (
  { rid, t, name, fname }: Subscription,
  userId: string,
  username?: string
): AgentMention | null => {
  if (!name) return null;
  if (t === 'c' || t === 'p') {
    return { kind: 'room', id: rid, name, fname, type: t };
  }
  // A direct message with several people is named after all of them. One with oneself is
  // named after the user; without the user's name, only an ID made of the two users' IDs
  // shows that it is not one. New workspaces give direct messages random IDs.
  // The other person's ID is in an old room ID only; the room ID keeps the mention apart.
  const id = rid.replace(userId, '');
  const isOwn =
    rid === userId ||
    id === userId ||
    (username ? name === username : !rid.includes(userId));
  if (t !== 'd' || name.includes(',') || isOwn) return null;
  return { kind: 'user', id, username: name, name: fname, roomId: rid };
};

/**
 * The rooms and direct messages where the user wrote last, in the last 30 days, the most messages
 * first. It leaves out encrypted rooms, whose text the agent cannot read, and the user's messages
 * to themselves, where people keep passwords. `others` are the rest of the rooms where they ever
 * wrote.
 */
export const loadWrittenRooms = async (
  credentials: WorkspaceAuth & { workspaceUrl: string; username?: string },
  fetchImpl: typeof fetch = fetch,
  now = new Date()
): Promise<{ rooms: AgentWrittenRoom[]; others: AgentMention[] }> => {
  const since = new Date(now);
  since.setDate(since.getDate() - DAYS);
  const { update = [] } = await restJson<{ update?: Subscription[] }>(
    credentials,
    'subscriptions.get',
    {},
    fetchImpl
  );
  const writtenAt = ({ lr }: Subscription) => Date.parse(lr ?? '') || 0;
  const written = update
    .filter((room) => writtenAt(room) > 0)
    .sort((a, b) => writtenAt(b) - writtenAt(a))
    .flatMap((room) => {
      const mention = mentionOf(room, credentials.userId, credentials.username);
      return mention
        ? [{ mention, isRecent: writtenAt(room) >= since.getTime() }]
        : [];
    });
  const candidates = written
    .filter(({ isRecent }) => isRecent)
    .slice(0, MAX_ROOMS)
    .map(({ mention }) => mention);

  const counted = await Promise.all(
    candidates.map(async (mention): Promise<AgentWrittenRoom> => {
      try {
        const messages = await searchOwnMessages(
          credentials,
          {
            // mentionOf gives each mention a room.
            roomId: roomIdOf(mention) as string,
            since,
          },
          0,
          fetchImpl
        );
        return {
          mention,
          // Encrypted and system messages have a type.
          messages: messages.filter(
            ({ t, u }) => !t && u?._id === credentials.userId
          ).length,
          ...(messages.length >= MAX_COUNTED && { hasMore: true }),
        };
      } catch {
        // The workspace limits the calls; the user can still pick the room.
        return { mention, messages: null };
      }
    })
  );
  return {
    rooms: counted
      .filter(({ messages }) => messages !== 0)
      .sort((a, b) => (b.messages ?? 0) - (a.messages ?? 0)),
    others: written
      .map(({ mention }) => mention)
      .filter((mention) => !candidates.includes(mention)),
  };
};
