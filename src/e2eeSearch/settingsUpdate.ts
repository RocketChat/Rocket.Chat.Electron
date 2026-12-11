import { normalizeSettings } from './settings';
import type { E2EESearchSettingsStore } from './settingsStore';
import type { E2EESearchSettings, E2EESearchSettingsPatch } from './types';

// The part of a WebContents that the check reads.
type Contents = { getType(): string; getURL(): string };

// Only the Settings window reads and changes the settings of every server.
export const isSettingsWindow = (contents: Contents): boolean =>
  contents.getType() === 'window' &&
  contents.getURL().startsWith('file:') &&
  contents.getURL().includes('settings-window.html');

const stringsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];

// Applies a change of Settings to the current settings. Rooms change by
// addition and removal, so a change from the page that Settings has not shown
// yet stays.
export const applySettingsPatch = (
  current: E2EESearchSettings,
  patch: unknown
): E2EESearchSettings => {
  if (typeof patch !== 'object' || patch === null) return current;
  const {
    addRooms,
    removeRooms,
    rooms: _rooms,
    ...fields
  } = patch as Record<string, unknown>;
  const removed = new Set(stringsOf(removeRooms));
  const next = normalizeSettings({
    ...current,
    ...fields,
    rooms: [
      ...current.rooms.filter((rid) => !removed.has(rid)),
      ...stringsOf(addRooms),
    ],
  });
  // A minimum retry delay above the maximum would reset both delays. The
  // change is refused instead, so the other delay never changes by itself.
  const {
    backoffMinSeconds = current.backoffMinSeconds,
    backoffMaxSeconds = current.backoffMaxSeconds,
  } = fields;
  if (
    typeof backoffMinSeconds === 'number' &&
    typeof backoffMaxSeconds === 'number' &&
    backoffMinSeconds > backoffMaxSeconds
  ) {
    return current;
  }
  return next;
};

type UpdateDeps = {
  store: E2EESearchSettingsStore;
  // Ends the index sessions of the server, so no open index writes again.
  endUserSession(serverUrl: string): void;
  deleteUserIndex(serverUrl: string, userId: string): Promise<void>;
};

// A change from Settings, for the user that Settings showed. It applies only
// while that user is still the current user of the server. Turning the
// opt-in off deletes the index of that user at once, also when the workspace
// is not open.
export const updateServerSettings = async (
  deps: UpdateDeps,
  serverUrl: string,
  userId: string,
  patch: E2EESearchSettingsPatch
): Promise<E2EESearchSettings> => {
  const currentUserId = deps.store.currentUserOf(serverUrl);
  if (!currentUserId) throw new Error('no user of this server');
  if (userId !== currentUserId) {
    throw new Error('the user of this server changed');
  }
  const wasEnabled = deps.store.get(serverUrl, userId).enabled;
  // The page gets the change first, so it stops its indexing before the
  // index goes.
  const settings = deps.store.update(serverUrl, userId, (current) =>
    applySettingsPatch(current, patch)
  );
  if (wasEnabled && !settings.enabled) {
    deps.endUserSession(serverUrl);
    await deps.deleteUserIndex(serverUrl, userId);
  }
  return settings;
};
