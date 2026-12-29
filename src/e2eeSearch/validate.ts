import { cutText, MAX_QUERY_TOKENS, queryWords } from './sanitize';
import type {
  E2EESearchHistoryLimit,
  E2EESearchDoc,
  E2EESearchQuery,
  E2EESearchRecentCursor,
  E2EESearchRecentQuery,
  E2EESearchRoomState,
} from './types';

// Size limits for data that a server webview sends to the main process.
export const MAX_BATCH_SIZE = 500;
export const MAX_ID_LENGTH = 128;
export const MAX_USERNAME_LENGTH = 256;
export const MAX_BODY_LENGTH = 64 * 1024;
export const MAX_QUERY_TEXT_LENGTH = 1024;
const MAX_CURSOR_LENGTH = 1024;
// The most hits that one search returns. The engine applies it too, so a page
// gets no more hits from a larger limit.
export const MAX_SEARCH_LIMIT = 100;
// The sum of the body lengths in one upsert call.
export const MAX_BATCH_BODY_LENGTH = 2 * 1024 * 1024;

export class E2EESearchInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'E2EESearchInputError';
  }
}

// A call that is valid, but that would take an index or the index folder
// past a total cap. The page cannot fix it by sending other data.
export class E2EESearchQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'E2EESearchQuotaError';
  }
}

const fail = (message: string): never => {
  throw new E2EESearchInputError(message);
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const string = (value: unknown, name: string, max: number): string => {
  if (typeof value !== 'string') return fail(`${name} must be a string`);
  if (value.length > max) return fail(`${name} is longer than ${max}`);
  return value;
};

// For a text that another user can make longer than the limit.
const cut = (value: unknown, name: string, max: number): string =>
  cutText(string(value, name, Infinity), max);

const id = (value: unknown, name: string): string => {
  const text = string(value, name, MAX_ID_LENGTH);
  if (text.length === 0) return fail(`${name} is empty`);
  return text;
};

const optional = <T>(
  value: unknown,
  check: (value: unknown) => T
): T | undefined => (value === undefined ? undefined : check(value));

const time = (value: unknown, name: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fail(`${name} must be a finite number`);
  }
  return value;
};

// Keeps a time in the range that the index reads back as a JavaScript number.
const timestamp = (value: unknown, name: string): number => {
  const ms = time(value, name);
  if (Math.abs(ms) > Number.MAX_SAFE_INTEGER) {
    return fail(`${name} must be within the safe integer range`);
  }
  return ms;
};

const batch = (value: unknown, name: string): unknown[] => {
  if (!Array.isArray(value)) return fail(`${name} must be an array`);
  if (value.length > MAX_BATCH_SIZE) {
    return fail(`${name} has more than ${MAX_BATCH_SIZE} items`);
  }
  return value;
};

// The index never holds a message with an empty or too long id. Another user can
// send one with a too long id, and the web client stops the indexing of a room
// when a call fails, so such an id must not make the call fail.
const isUnusableId = (value: unknown): boolean =>
  typeof value === 'string' &&
  (value.length === 0 || value.length > MAX_ID_LENGTH);

const KINDS = new Set(['text', 'file', 'attachment']);

const doc = (value: unknown): E2EESearchDoc => {
  if (!isRecord(value)) return fail('doc must be an object');
  if (typeof value.kind !== 'string' || !KINDS.has(value.kind)) {
    return fail('doc.kind is not valid');
  }
  return {
    id: id(value.id, 'doc.id'),
    rid: id(value.rid, 'doc.rid'),
    // A reply to a message with such an id stays findable.
    tmid: isUnusableId(value.tmid)
      ? undefined
      : optional(value.tmid, (tmid) => id(tmid, 'doc.tmid')),
    uid: id(value.uid, 'doc.uid'),
    username: cut(value.username, 'doc.username', MAX_USERNAME_LENGTH),
    ts: timestamp(value.ts, 'doc.ts'),
    updatedAt: timestamp(value.updatedAt, 'doc.updatedAt'),
    kind: value.kind as E2EESearchDoc['kind'],
    // Not normalized here: this runs in the main process, and the text comes
    // from another user.
    body: cut(value.body, 'doc.body', MAX_BODY_LENGTH),
  };
};

// The key that the web client derives from the user's E2EE private
// key. Only a Uint8Array of exactly 32 bytes passes, so the raw private key
// (a JWK object or a longer key) cannot reach the main process by mistake.
export const WRAP_KEY_BYTES = 32;

// The name of the error when a wrap key does not open the index. It is here,
// not in keyStore.ts, because the preload bundle imports ipc.ts.
export const E2EE_SEARCH_KEY_MISMATCH_ERROR_NAME = 'E2EESearchKeyMismatchError';

export const validateScope = (
  value: unknown
): { userId: string; wrapKey?: Buffer } => {
  if (!isRecord(value)) return fail('scope must be an object');
  const userId = id(value.userId, 'scope.userId');
  // The user id is a folder name. Allow only the characters of a Meteor id.
  if (!/^[A-Za-z0-9_-]+$/.test(userId))
    return fail('scope.userId is not valid');
  const wrapKey = optional(value.wrapKey, (key) => {
    if (!(key instanceof Uint8Array) || key.length !== WRAP_KEY_BYTES) {
      return fail(
        `scope.wrapKey must be a Uint8Array of ${WRAP_KEY_BYTES} bytes`
      );
    }
    // A copy: the page cannot change the bytes after the check.
    return Buffer.from(key);
  });
  return wrapKey ? { userId, wrapKey } : { userId };
};

export const validateDocs = (value: unknown): E2EESearchDoc[] => {
  const docs = batch(value, 'docs')
    .filter((item) => !isRecord(item) || !isUnusableId(item.id))
    .map(doc);
  const total = docs.reduce((sum, item) => sum + item.body.length, 0);
  if (total > MAX_BATCH_BODY_LENGTH) {
    return fail(`docs have more than ${MAX_BATCH_BODY_LENGTH} body characters`);
  }
  return docs;
};

export const validateIds = (value: unknown): string[] =>
  batch(value, 'ids')
    .filter((item) => !isUnusableId(item))
    .map((item) => id(item, 'id'));

export const validateRid = (value: unknown): string => id(value, 'rid');

export const validateQuery = (value: unknown): E2EESearchQuery => {
  if (!isRecord(value)) return fail('query must be an object');
  const order = optional(value.order, (order) =>
    order === 'relevance' || order === 'recent'
      ? order
      : fail('query.order is not valid')
  );
  const text = string(value.text, 'query.text', MAX_QUERY_TEXT_LENGTH);
  if (queryWords(text).length > MAX_QUERY_TOKENS) {
    fail(`query.text has more than ${MAX_QUERY_TOKENS} words`);
  }
  return {
    text,
    rid: optional(value.rid, (rid) => id(rid, 'query.rid')),
    uid: optional(value.uid, (uid) => id(uid, 'query.uid')),
    username: optional(value.username, (username) =>
      string(username, 'query.username', MAX_USERNAME_LENGTH)
    ),
    from: optional(value.from, (from) => timestamp(from, 'query.from')),
    to: optional(value.to, (to) => timestamp(to, 'query.to')),
    order,
    limit: optional(value.limit, (limit) =>
      Math.min(time(limit, 'query.limit'), MAX_SEARCH_LIMIT)
    ),
  };
};

export const validateRecentQuery = (value: unknown): E2EESearchRecentQuery => {
  if (!isRecord(value)) return fail('query must be an object');
  if (value.order !== undefined) return fail('query.order is not valid');
  const { order: _order, ...query } = validateQuery(value);
  const cursor = optional(value.cursor, (cursor): E2EESearchRecentCursor => {
    if (!isRecord(cursor)) return fail('query.cursor must be an object');
    return {
      ts: time(cursor.ts, 'query.cursor.ts'),
      id: id(cursor.id, 'query.cursor.id'),
    };
  });
  return { ...query, ...(cursor !== undefined && { cursor }) };
};

// The time comes from the server clock, so a small lead over this clock is
// not an error.
export const MAX_CLOCK_LEAD_MS = 24 * 60 * 60 * 1000;

const pastTime = (value: unknown, name: string): number => {
  const ms = timestamp(value, name);
  if (ms > Date.now() + MAX_CLOCK_LEAD_MS) {
    return fail(`${name} is in the future`);
  }
  return ms;
};

const historyLimit = (value: unknown): E2EESearchHistoryLimit => {
  const name = 'state.limitedBy';
  if (!isRecord(value) || Object.keys(value).length !== 1) {
    return fail(`${name} must be an object with one key`);
  }
  if ('maxAgeMs' in value) {
    const { maxAgeMs } = value;
    if (
      typeof maxAgeMs !== 'number' ||
      !Number.isFinite(maxAgeMs) ||
      maxAgeMs < 0
    ) {
      return fail(`${name}.maxAgeMs must be a finite number of 0 or more`);
    }
    return { maxAgeMs };
  }
  if ('maxMessages' in value) {
    const { maxMessages } = value;
    if (!Number.isSafeInteger(maxMessages) || (maxMessages as number) < 1) {
      return fail(`${name}.maxMessages must be an integer of 1 or more`);
    }
    return { maxMessages: maxMessages as number };
  }
  return fail(`${name} has an unknown key`);
};

export const validateRoomState = (value: unknown): E2EESearchRoomState => {
  if (!isRecord(value)) return fail('state must be an object');
  if (typeof value.backfillDone !== 'boolean') {
    return fail('state.backfillDone must be a boolean');
  }
  if (value.limitedBy !== undefined && value.limitedSince === undefined) {
    return fail('state.limitedBy needs state.limitedSince');
  }
  return {
    lastUpdate: optional(value.lastUpdate, (lastUpdate) =>
      timestamp(lastUpdate, 'state.lastUpdate')
    ),
    // `<ms>_<message id>`. The backfill reads the messages before it, so with
    // a cut id it goes on from the same place.
    backfillCursor: optional(value.backfillCursor, (cursor) =>
      cut(cursor, 'state.backfillCursor', MAX_CURSOR_LENGTH)
    ),
    backfillCount: optional(value.backfillCount, (count) =>
      Number.isSafeInteger(count) && (count as number) >= 0
        ? (count as number)
        : fail('state.backfillCount must be an integer of 0 or more')
    ),
    backfillDone: value.backfillDone,
    limitedSince: optional(value.limitedSince, (since) =>
      pastTime(since, 'state.limitedSince')
    ),
    limitedBy: optional(value.limitedBy, historyLimit),
  };
};
