import { cutText } from './sanitize';
import type {
  E2EESearchRoomInfo,
  E2EESearchRoomState,
  E2EESearchRoomStatus,
  E2EESearchSettings,
} from './types';
import { E2EESearchInputError, MAX_ID_LENGTH, validateScope } from './validate';

export const DEFAULT_E2EE_SEARCH_SETTINGS: Readonly<E2EESearchSettings> =
  Object.freeze({
    enabled: false,
    rooms: [],
    backfillMonths: 12,
    maxMessagesPerRoom: 0,
    pageSize: 100,
    pauseSeconds: 12,
    backoffMinSeconds: 10,
    backoffMaxSeconds: 600,
  });

export type E2EESearchNumberSetting = Exclude<
  keyof E2EESearchSettings,
  'enabled' | 'rooms'
>;

// The ranges that Settings accepts. A stored value out of range gets its
// default, so a damaged file never stops the index.
export const E2EE_SEARCH_NUMBER_SETTINGS: readonly {
  field: E2EESearchNumberSetting;
  min: number;
  max?: number;
}[] = [
  { field: 'backfillMonths', min: 0, max: 1200 },
  { field: 'maxMessagesPerRoom', min: 0 },
  { field: 'pageSize', min: 10, max: 100 },
  { field: 'pauseSeconds', min: 1 },
  { field: 'backoffMinSeconds', min: 1 },
  { field: 'backoffMaxSeconds', min: 1 },
];

const MAX_SETTINGS_ROOMS = 10_000;
const MAX_ROOM_NAME_LENGTH = 512;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isRid = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_ID_LENGTH;

export const isInRange = (
  field: E2EESearchNumberSetting,
  value: unknown
): value is number => {
  const range = E2EE_SEARCH_NUMBER_SETTINGS.find(
    (setting) => setting.field === field
  );
  return (
    range !== undefined &&
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= range.min &&
    (range.max === undefined || value <= range.max)
  );
};

// Reads stored or sent settings. A missing or invalid field gets its default.
export const normalizeSettings = (value: unknown): E2EESearchSettings => {
  const settings: E2EESearchSettings = {
    ...DEFAULT_E2EE_SEARCH_SETTINGS,
    rooms: [],
  };
  if (!isRecord(value)) return settings;
  if (typeof value.enabled === 'boolean') settings.enabled = value.enabled;
  if (Array.isArray(value.rooms)) {
    settings.rooms = [...new Set(value.rooms.filter(isRid))].slice(
      0,
      MAX_SETTINGS_ROOMS
    );
  }
  for (const { field } of E2EE_SEARCH_NUMBER_SETTINGS) {
    if (isInRange(field, value[field])) settings[field] = value[field];
  }
  if (settings.backoffMinSeconds > settings.backoffMaxSeconds) {
    settings.backoffMinSeconds = DEFAULT_E2EE_SEARCH_SETTINGS.backoffMinSeconds;
    settings.backoffMaxSeconds = DEFAULT_E2EE_SEARCH_SETTINGS.backoffMaxSeconds;
  }
  return settings;
};

export const validateSettingsRid = (value: unknown): string => {
  if (!isRid(value)) throw new E2EESearchInputError('rid is invalid');
  return value;
};

// The encrypted rooms that the page sends, for the names in Settings.
export const validateRoomInfos = (value: unknown): E2EESearchRoomInfo[] => {
  if (!Array.isArray(value) || value.length > MAX_SETTINGS_ROOMS) {
    throw new E2EESearchInputError('rooms must be an array');
  }
  return value.map((room) => {
    if (!isRecord(room) || !isRid(room.rid) || typeof room.name !== 'string') {
      throw new E2EESearchInputError('room is invalid');
    }
    // Cut, not refused: one long name must not hide the names of all rooms.
    return { rid: room.rid, name: cutText(room.name, MAX_ROOM_NAME_LENGTH) };
  });
};

// A user id has the same shape as the user id of an index scope.
export const validateUserId = (value: unknown): string => {
  try {
    return validateScope({ userId: value }).userId;
  } catch {
    throw new E2EESearchInputError('userId is invalid');
  }
};

// The backfill cursor is the time of the oldest message read. A message is
// never sent after its last update, so the index holds every message since.
export const toRoomStatus = (
  state: E2EESearchRoomState | undefined
): E2EESearchRoomStatus => {
  if (state?.backfillDone) {
    return state.limitedSince === undefined
      ? { done: true }
      : { done: true, limitedSince: state.limitedSince };
  }
  const since = Number.parseInt(state?.backfillCursor ?? '', 10);
  return Number.isFinite(since) ? { done: false, since } : { done: false };
};
