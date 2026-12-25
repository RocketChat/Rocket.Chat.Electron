import { searchOwnMessages } from './aboutUserRooms';
import type { WorkspaceAuth } from './auth';
import { restJson } from './auth';
import type { LocalTools, RoomRef } from './gate';
import { messageLink } from './gate';

type Credentials = WorkspaceAuth & { workspaceUrl: string; username?: string };

type Subscription = {
  rid: string;
  t?: string;
  name?: string;
  fname?: string;
  _updatedAt?: string;
};

export type FollowUpMessage = {
  _id: string;
  rid?: string;
  tmid?: string;
  t?: string;
  msg?: string;
  ts?: string;
  u?: { _id?: string; username?: string; name?: string };
};

export const FOLLOW_UP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
// Each room costs one search, and a workspace allows 10 in a minute by default.
const MAX_ROOMS = 8;
// The rooms read for mentions, the latest changed first: one call each, under the same limit.
const MAX_READ_ROOMS = 10;
const MAX_MENTIONS = 20;
const MAX_TEXT_CHARS = 300;

const TOOL_NAME = 'get_follow_ups';

const timeOf = (message: { ts?: string }) => Date.parse(message.ts ?? '') || 0;

/**
 * The mentions of the user from the last days that the user did not answer: no message of the
 * user came after it in the same thread, or, for a mention outside a thread, in the room or in
 * a thread that the mention started. The newest first.
 */
export const unansweredMentions = (
  mentions: FollowUpMessage[],
  own: FollowUpMessage[],
  userId: string,
  now: number
): FollowUpMessage[] => {
  const since = now - FOLLOW_UP_DAYS * DAY_MS;
  const answers = own.filter(({ t, u }) => !t && u?._id === userId);
  return mentions
    .filter(
      (mention) =>
        !mention.t &&
        mention.u?._id !== userId &&
        timeOf(mention) >= since &&
        !answers.some(
          (answer) =>
            timeOf(answer) > timeOf(mention) &&
            (mention.tmid
              ? answer.tmid === mention.tmid
              : !answer.tmid || answer.tmid === mention._id)
        )
    )
    .sort((a, b) => timeOf(b) - timeOf(a));
};

const getJson = <T>(
  credentials: Credentials,
  route: string,
  query: Record<string, string>,
  fetchImpl: typeof fetch
) => restJson<T>(credentials, route, { query }, fetchImpl);

/**
 * Reads the follow-ups of the user: the rooms that changed in the last days, the mentions of the
 * user there, and the user's own messages in the rooms that have one.
 */
export const readFollowUps = async (
  credentials: Credentials,
  now: number,
  fetchImpl: typeof fetch = fetch
) => {
  const since = new Date(now - FOLLOW_UP_DAYS * DAY_MS);
  const { update = [] } = await getJson<{ update?: Subscription[] }>(
    credentials,
    'subscriptions.get',
    { updatedSince: since.toISOString() },
    fetchImpl
  );
  // Omnichannel rooms are left out: their follow-up is the queue of the agent.
  const rooms = update
    .filter(({ rid, t }) => rid && t !== 'l' && t !== 'v')
    .sort(
      (a, b) =>
        (Date.parse(b._updatedAt ?? '') || 0) -
        (Date.parse(a._updatedAt ?? '') || 0)
    );
  const found = await Promise.all(
    rooms.slice(0, MAX_READ_ROOMS).map(async (room) => {
      const { messages } = await getJson<{
        messages?: FollowUpMessage[];
      }>(
        credentials,
        'chat.getMentionedMessages',
        {
          roomId: room.rid,
          count: String(MAX_MENTIONS),
          sort: JSON.stringify({ ts: -1 }),
        },
        fetchImpl
      ).catch(() => ({ messages: undefined }));
      return {
        room,
        isRead: !!messages,
        mentions: unansweredMentions(
          messages ?? [],
          [],
          credentials.userId,
          now
        ),
      };
    })
  );
  // A room that the workspace refused or that is past the limit is not a room with no mentions.
  const unreadRooms =
    rooms.length - found.filter(({ isRead }) => isRead).length;
  const withMentions = found
    .filter(({ mentions }) => mentions.length > 0)
    .sort((a, b) => timeOf(b.mentions[0]) - timeOf(a.mentions[0]));
  const checked = await Promise.all(
    withMentions.slice(0, MAX_ROOMS).map(async ({ room, mentions }) => {
      const own = (await searchOwnMessages(
        credentials,
        { roomId: room.rid, since },
        0,
        fetchImpl
      ).catch(() => undefined)) as FollowUpMessage[] | undefined;
      return (
        own &&
        unansweredMentions(mentions, own, credentials.userId, now).map(
          (mention) => ({ room, mention })
        )
      );
    })
  );
  // A room whose search the workspace refused counts as not checked, as a refused read does.
  const unsearchedRooms = checked.filter((items) => !items).length;
  return {
    followUps: checked.flatMap((items) => items ?? []),
    skippedRooms:
      Math.max(0, withMentions.length - MAX_ROOMS) +
      unreadRooms +
      unsearchedRooms,
  };
};

/** Gives the agent the mentions that wait for the user's answer. */
export const createFollowUpTools = ({
  credentials,
  isEnabled,
  onSeenUrls,
  now = Date.now,
  fetchImpl = fetch,
}: {
  credentials: () => Promise<Credentials>;
  /** Read at each call, so the switch stops the tool at once. */
  isEnabled: () => boolean;
  onSeenUrls: (urls: string[]) => void;
  now?: () => number;
  fetchImpl?: typeof fetch;
}): LocalTools => ({
  // A session that starts with the switch off has no such tool, as before the feature.
  tools: !isEnabled()
    ? []
    : [
        {
          name: TOOL_NAME,
          description: `List the messages of the last ${FOLLOW_UP_DAYS} days that mention the user and that the user did not answer yet, the newest first, each with its room, thread and link. Use it when the user asks what waits for their answer.`,
          inputSchema: { type: 'object', properties: {} },
        },
      ],
  call: async () => {
    if (!isEnabled()) throw new Error('The user turned follow-ups off.');
    const current = await credentials();
    const { followUps, skippedRooms } = await readFollowUps(
      current,
      now(),
      fetchImpl
    );
    const items = followUps.map(({ room, mention }) => {
      const ref: RoomRef = { _id: room.rid, t: room.t, name: room.name };
      return {
        roomId: room.rid,
        room: room.fname ?? room.name,
        ...(mention.tmid && { threadId: mention.tmid }),
        messageId: mention._id,
        from: mention.u?.username,
        ts: mention.ts,
        text: (mention.msg ?? '').slice(0, MAX_TEXT_CHARS),
        link: messageLink(current.workspaceUrl, ref, mention),
      };
    });
    const links = items.flatMap(({ link }) => (link ? [link] : []));
    if (links.length > 0) onSeenUrls(links);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            followUps: items,
            ...(skippedRooms > 0 && { roomsNotChecked: skippedRooms }),
          }),
        },
      ],
    };
  },
});
