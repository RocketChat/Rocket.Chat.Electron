import {
  MAX_CONVERSATION_INSTRUCTIONS_LENGTH,
  parseWorkspaceLink,
} from '../common';
import { restJson } from './auth';
import type { WorkspaceCredentials } from './manager';
import type { AgentStore } from './store';

type Settings = Pick<AgentStore, 'getSetting' | 'setSetting'>;

const keyOf = ({ workspaceUrl, userId }: WorkspaceCredentials) =>
  `roomInstructions:${JSON.stringify([workspaceUrl, userId])}`;

/** The defaults of one user in one workspace, by room ID. */
const defaultsOf = (store: Settings, credentials: WorkspaceCredentials) =>
  new Map(store.getSetting<[string, string][]>(keyOf(credentials)) ?? []);

/**
 * The ID of the room that a link opens, or undefined when the workspace has no such room for
 * the user. A default belongs to the ID, because another room can take over a name.
 */
const roomIdOf = async (
  credentials: WorkspaceCredentials,
  link: string,
  fetchImpl: typeof fetch
) => {
  const parsed = parseWorkspaceLink(link, credentials.workspaceUrl);
  if ('error' in parsed) throw new Error(parsed.error);
  // These links carry the ID itself.
  if (parsed.roomType === 'direct' || parsed.roomType === 'live') {
    return parsed.room;
  }
  const idFrom = async (query: Record<string, string>) => {
    try {
      const { room } = await restJson<{ room?: { _id?: unknown } }>(
        credentials,
        'rooms.info',
        { query },
        fetchImpl
      );
      return typeof room?._id === 'string' ? room._id : undefined;
    } catch (error) {
      // A room that does not exist or that the user cannot open; from 9.0 the latter answers 403.
      const { status } = error as { status?: number };
      if (status === 400 || status === 403) return undefined;
      throw error;
    }
  };
  // The link of a channel can also carry its ID, as /channel/GENERAL does.
  return (
    (await idFrom({ roomName: parsed.room })) ?? idFrom({ roomId: parsed.room })
  );
};

/** The default instructions of the room that the link opens; null when the user saved none. */
export const roomInstructionsOf = async (
  store: Settings,
  credentials: WorkspaceCredentials,
  link: string,
  fetchImpl: typeof fetch
): Promise<string | null> => {
  const defaults = defaultsOf(store, credentials);
  // Without a default there is nothing to ask the workspace.
  if (defaults.size === 0) return null;
  const roomId = await roomIdOf(credentials, link, fetchImpl);
  return (roomId && defaults.get(roomId)) || null;
};

/** Saves the default instructions of the room that the link opens; empty text removes them. */
export const setRoomInstructions = async (
  store: Settings,
  credentials: WorkspaceCredentials,
  link: string,
  text: string,
  fetchImpl: typeof fetch
): Promise<string | null> => {
  const roomId = await roomIdOf(credentials, link, fetchImpl);
  if (!roomId) throw new Error('This room is not in the workspace.');
  const value = text.trim().slice(0, MAX_CONVERSATION_INSTRUCTIONS_LENGTH);
  // Read after the wait, so a save of another room meanwhile stays.
  const defaults = defaultsOf(store, credentials);
  if (value) defaults.set(roomId, value);
  else defaults.delete(roomId);
  store.setSetting(keyOf(credentials), [...defaults]);
  return value || null;
};
