import type { DatabaseSync } from 'node:sqlite';

import { cutText, queryWords, toIndexText, toMatch } from './sanitize';
import {
  DROP_SQL,
  SCHEMA_SQL,
  ROWID_TS_SHIFT,
  SCHEMA_VERSION,
  SEARCH_BY_RECENT_SQL,
  SEARCH_BY_RELEVANCE_SQL,
  SEARCH_FILTERS_ONLY_SQL,
  SEARCH_RECENT_PAGE_SQL,
  SEARCH_RECENT_PAGE_FILTERS_ONLY_SQL,
  SEARCH_UNFILTERED_BY_RELEVANCE_SQL,
  TS_KEY_MAX,
} from './schema';
import type {
  E2EESearchDoc,
  E2EESearchHit,
  E2EESearchQuery,
  E2EESearchRecentPage,
  E2EESearchRecentQuery,
  E2EESearchRoomState,
  E2EESearchStats,
} from './types';
import {
  E2EESearchQuotaError,
  MAX_BODY_LENGTH,
  MAX_SEARCH_LIMIT,
  validateRecentQuery,
} from './validate';

const DEFAULT_SEARCH_LIMIT = 50;
export { MAX_SEARCH_LIMIT };
// Total caps for one index. A benchmark of the engine
// measured 500,000 docs at 144.5 MB, so a real user stays below both.
export const MAX_INDEX_DOCS = 500_000;
export const MAX_INDEX_BYTES = 256 * 1024 * 1024;
// A room_state row holds at most ~1.2 KB (rid and cursor are capped).
export const MAX_INDEX_ROOMS = 50_000;

export type SearchEngine = {
  readonly schemaVersion: number;
  readonly recreated: boolean;
  // `rids` limits the hits to these rooms, before the limit.
  searchRecentPage(
    query: E2EESearchRecentQuery,
    rids?: readonly string[]
  ): E2EESearchRecentPage;
  upsert(docs: E2EESearchDoc[]): void;
  remove(ids: string[]): void;
  removeRoom(rid: string): void;
  // The rooms that have rows in the index, sorted.
  listRooms(): string[];
  search(query: E2EESearchQuery, rids?: readonly string[]): E2EESearchHit[];
  getRoomState(rid: string): E2EESearchRoomState | undefined;
  setRoomState(rid: string, state: E2EESearchRoomState): void;
  stats(): E2EESearchStats;
  wipe(): void;
};

type MessageRow = {
  id: string;
  rid: string;
  tmid: string | null;
  uid: string;
  username: string;
  ts: number;
} & ({ snippet: string } | { snippet: null; body: string });

type RoomStateRow = {
  last_update: number | null;
  backfill_cursor: string | null;
  backfill_count: number | null;
  backfill_done: number;
  limited_since: number | null;
  limited_by_max_age_ms: number | null;
  limited_by_max_messages: number | null;
};

const readMeta = (db: DatabaseSync, key: string): string | undefined => {
  const hasMeta = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'"
    )
    .get();
  if (!hasMeta) return undefined;
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value;
};

const createSchema = (db: DatabaseSync, userId: string): void => {
  db.exec(DROP_SQL);
  db.exec(SCHEMA_SQL);
  const insertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
  insertMeta.run('schema_version', String(SCHEMA_VERSION));
  insertMeta.run('user_id', userId);
};

// snippet() wraps each match in these private-use characters, not in HTML.
// The engine escapes the message text and then swaps the markers for its own
// <mark> tags, so text from other users never reaches the page as HTML.
// Upsert strips the markers from the text, so the text cannot add a mark.
const MARK_OPEN = '\uE000';
const MARK_CLOSE = '\uE001';
const MARKERS = /[\uE000\uE001]/g;

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const toSnippetHtml = (raw: string): string =>
  raw
    .replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
    .replaceAll(MARK_OPEN, '<mark>')
    .replaceAll(MARK_CLOSE, '</mark>');

const SNIPPET_BEFORE = 40;
const SNIPPET_LENGTH = 120;
const MAX_SNIPPET_MATCHES = 1000;

// The separate accents that the index skips. SQLite gave this list, from a check
// of all code points. It keeps the other accents as a part of the word.
const SKIPPED_ACCENT =
  '[\\u0300-\\u0304\\u0306-\\u030C\\u030F\\u0311\\u031B\\u0323-\\u0328\\u032D\\u032E\\u0330\\u0331]';

// Drops the accents that the index drops: only those of the letters A to Z, and
// not that of U+01E0 and U+01E1. Each character stays one character, so a place
// in the result is the same place in the text.
const dropAccents = (text: string): string =>
  text.replace(/[\u00C0-\u01DF\u01E2-\u024F\u1E00-\u1EFF]/g, (char) => {
    const letter = char.normalize('NFD')[0];
    return /[a-z]/i.test(letter) ? letter : char;
  });

// The snippet of a body that is too long for snippet() (schema.ts), in one pass:
// the place with the most different words of the query, among the first matches.
const longSnippet = (body: string, query: string): string => {
  const text = dropAccents(body);
  const plainWords = queryWords(query).map((word) =>
    dropAccents(word).replace(new RegExp(SKIPPED_ACCENT, 'g'), '').toLowerCase()
  );
  // Skipped accents can stand after each letter.
  const words = [...new Set(plainWords)].map((word) =>
    Array.from(word, (char) => `${char}${SKIPPED_ACCENT}*`).join('')
  );
  const wordChar = '[[\\p{L}\\p{N}\\p{M}\\p{Co}]--[\\uFE0E\\uFE0F]]';
  // Skipped accents can also stand before the word. A match starts at its first
  // letter, so that a long run of them does not fill the snippet.
  const pattern = new RegExp(
    `(?!${SKIPPED_ACCENT})(?<![${wordChar}--${SKIPPED_ACCENT}]${SKIPPED_ACCENT}*)(?:${words.join('|')})${wordChar}*`,
    'giv'
  );
  const starts = words.map((word) => new RegExp(`^${word}`, 'iv'));

  const lastSeen = words.map(() => -Infinity);
  let start = 0;
  let most = 0;
  let count = 0;
  for (const match of text.matchAll(pattern)) {
    starts.forEach((word, i) => {
      if (word.test(match[0])) lastSeen[i] = match.index;
    });
    // The words that fit in one snippet with the whole of this match.
    const length = Math.min(match[0].length, SNIPPET_LENGTH);
    const near = lastSeen.filter(
      (at) => at >= match.index + length - SNIPPET_LENGTH
    );
    if (near.length > most) {
      most = near.length;
      start = Math.min(...near);
    }
    count += 1;
    if (most === words.length || count === MAX_SNIPPET_MATCHES) break;
  }

  // Without half of a surrogate pair at a cut.
  let from = Math.max(0, start - SNIPPET_BEFORE);
  if (/[\uDC00-\uDFFF]/.test(body[from])) from += 1;
  const to = start + cutText(body.slice(start), SNIPPET_LENGTH).length;
  let snippet = from > 0 ? '…' : '';
  let done = from;
  pattern.lastIndex = from;
  for (const { 0: word, index } of text.matchAll(pattern)) {
    if (index >= to) break;
    const end = Math.min(index + word.length, to);
    snippet += `${body.slice(done, index)}${MARK_OPEN}${body.slice(index, end)}${MARK_CLOSE}`;
    done = end;
  }
  return `${snippet}${body.slice(done, to)}${to < body.length ? '…' : ''}`;
};

const toHit = (row: MessageRow, query: string): E2EESearchHit => {
  const { id, rid, tmid, uid, username, ts } = row;
  return {
    id,
    rid,
    ...(tmid !== null && { tmid }),
    uid,
    username,
    ts,
    snippet: toSnippetHtml(
      row.snippet === null ? longSnippet(row.body, query) : row.snippet
    ),
  };
};

// The ts in whole ms, in the range that keeps the rowid in 63 bits.
const tsKey = (ts: number): number =>
  Math.min(TS_KEY_MAX, Math.max(-TS_KEY_MAX, Math.floor(ts)));

const clampLimit = (limit: number | undefined): number => {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_SEARCH_LIMIT;
  }
  return Math.min(MAX_SEARCH_LIMIT, Math.max(1, Math.floor(limit)));
};

// The engine runs synchronous node:sqlite calls. It has no Electron imports,
// so a utility process (desktop) or a test can host it. The index is a cache:
// a database of another schema version or another user is dropped and rebuilt.
export const createSearchEngine = (
  db: DatabaseSync,
  {
    userId,
    maxDocs = MAX_INDEX_DOCS,
    maxBytes = MAX_INDEX_BYTES,
    maxRooms = MAX_INDEX_ROOMS,
  }: {
    userId: string;
    maxDocs?: number;
    maxBytes?: number;
    maxRooms?: number;
  }
): SearchEngine => {
  const inTransaction = (work: () => void): void => {
    db.exec('BEGIN');
    try {
      work();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const ensureSchema = (): boolean => {
    if (
      readMeta(db, 'schema_version') !== String(SCHEMA_VERSION) ||
      readMeta(db, 'user_id') !== userId
    ) {
      const existingTable = db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name IN ('meta', 'messages', 'messages_fts', 'room_state') LIMIT 1"
        )
        .get();
      inTransaction(() => createSchema(db, userId));
      return existingTable !== undefined;
    }
    return false;
  };

  const recreated = ensureSchema();

  // A new row gets the next free rowid in the range of its ms (see
  // ROWID_TS_SHIFT). An update keeps the rowid, so a newer version with
  // another ts is removed first and inserted again with a new rowid.
  // The driver binds a JS number as REAL, and a real ts times 2^20 is past
  // 2^53, so the range end rounds into the next ms. The CAST keeps the range
  // math in INTEGER.
  const removeMovedMessage = db.prepare(
    'DELETE FROM messages WHERE id = :id AND ts <> :ts AND updated_at <= :updatedAt'
  );
  const upsertMessage = db.prepare(`
    INSERT INTO messages (rowid, id, rid, tmid, uid, username, ts, updated_at, kind, body)
    VALUES (
      (SELECT coalesce(max(rowid) + 1, CAST(:tsKey AS INTEGER) * ${2 ** ROWID_TS_SHIFT})
       FROM messages
       WHERE rowid BETWEEN CAST(:tsKey AS INTEGER) * ${2 ** ROWID_TS_SHIFT}
                       AND CAST(:tsKey AS INTEGER) * ${2 ** ROWID_TS_SHIFT} + ${2 ** ROWID_TS_SHIFT - 1}),
      :id, :rid, :tmid, :uid, :username, :ts, :updatedAt, :kind, :body)
    ON CONFLICT (id) DO UPDATE SET
      rid = excluded.rid,
      tmid = excluded.tmid,
      uid = excluded.uid,
      username = excluded.username,
      ts = excluded.ts,
      updated_at = excluded.updated_at,
      kind = excluded.kind,
      body = excluded.body
    WHERE excluded.updated_at >= messages.updated_at
      AND (rid, tmid, uid, username, ts, updated_at, kind, body) IS NOT
        (excluded.rid, excluded.tmid, excluded.uid, excluded.username,
         excluded.ts, excluded.updated_at, excluded.kind, excluded.body)
  `);
  const deleteMessage = db.prepare('DELETE FROM messages WHERE id = ?');
  const countDocs = db.prepare('SELECT count(*) AS docs FROM messages');
  // Free pages (after a delete or a rolled-back upsert) are room for new docs.
  const usedBytes = db.prepare(
    'SELECT (page_count - freelist_count) * page_size AS bytes FROM pragma_page_count(), pragma_freelist_count(), pragma_page_size()'
  );

  const countRooms = db.prepare('SELECT count(*) AS rooms FROM room_state');

  const checkBytes = (): void => {
    const { bytes } = usedBytes.get() as { bytes: number };
    if (bytes > maxBytes) {
      throw new E2EESearchQuotaError(
        `E2EE search index is larger than ${maxBytes} bytes`
      );
    }
  };

  // Runs inside the upsert transaction, so a throw rolls the batch back.
  const checkCaps = (): void => {
    const { docs } = countDocs.get() as { docs: number };
    if (docs > maxDocs) {
      throw new E2EESearchQuotaError(
        `E2EE search index has more than ${maxDocs} docs`
      );
    }
    checkBytes();
  };

  // Runs inside the setRoomState transaction, so a throw rolls the row back.
  const checkRoomCaps = (): void => {
    const { rooms } = countRooms.get() as { rooms: number };
    if (rooms > maxRooms) {
      throw new E2EESearchQuotaError(
        `E2EE search index has more than ${maxRooms} rooms`
      );
    }
    checkBytes();
  };
  const upsertRoomState = db.prepare(
    `INSERT INTO room_state (rid, last_update, backfill_cursor, backfill_count, backfill_done,
                             limited_since, limited_by_max_age_ms, limited_by_max_messages)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (rid) DO UPDATE SET
       last_update = excluded.last_update,
       backfill_cursor = excluded.backfill_cursor,
       backfill_count = excluded.backfill_count,
       backfill_done = excluded.backfill_done,
       limited_since = excluded.limited_since,
       limited_by_max_age_ms = excluded.limited_by_max_age_ms,
       limited_by_max_messages = excluded.limited_by_max_messages`
  );
  const searchByRelevance = db.prepare(SEARCH_BY_RELEVANCE_SQL);
  const searchByRecent = db.prepare(SEARCH_BY_RECENT_SQL);
  const searchUnfilteredByRelevance = db.prepare(
    SEARCH_UNFILTERED_BY_RELEVANCE_SQL
  );
  const searchFiltersOnly = db.prepare(SEARCH_FILTERS_ONLY_SQL);
  const searchRecentPage = db.prepare(SEARCH_RECENT_PAGE_SQL);
  const searchRecentPageFiltersOnly = db.prepare(
    SEARCH_RECENT_PAGE_FILTERS_ONLY_SQL
  );

  return {
    schemaVersion: SCHEMA_VERSION,
    recreated,

    upsert(docs) {
      inTransaction(() => {
        for (const doc of docs) {
          removeMovedMessage.run({
            id: doc.id,
            ts: doc.ts,
            updatedAt: doc.updatedAt,
          });
          upsertMessage.run({
            tsKey: tsKey(doc.ts),
            id: doc.id,
            rid: doc.rid,
            tmid: doc.tmid ?? null,
            uid: doc.uid,
            username: doc.username,
            ts: doc.ts,
            updatedAt: doc.updatedAt,
            kind: doc.kind,
            // The same form as the query, so full-width text matches. NFKC can
            // make the text longer, so it is cut to the limit again.
            body: cutText(
              toIndexText(doc.body.replace(MARKERS, '')),
              MAX_BODY_LENGTH
            ),
          });
        }
        checkCaps();
      });
    },

    remove(ids) {
      inTransaction(() => {
        for (const id of ids) deleteMessage.run(id);
      });
    },

    removeRoom(rid) {
      inTransaction(() => {
        db.prepare('DELETE FROM messages WHERE rid = ?').run(rid);
        db.prepare('DELETE FROM room_state WHERE rid = ?').run(rid);
      });
    },

    listRooms() {
      const rows = db
        .prepare(
          'SELECT rid FROM messages UNION SELECT rid FROM room_state ORDER BY rid'
        )
        .all() as { rid: string }[];
      return rows.map(({ rid }) => rid);
    },

    search(query, rids) {
      const match = toMatch(query.text);
      const limit = clampLimit(query.limit);
      const rooms = rids === undefined ? null : JSON.stringify(rids);
      const unfiltered =
        query.rid === undefined &&
        query.uid === undefined &&
        query.username === undefined &&
        query.from === undefined &&
        query.to === undefined;

      // An empty text with filters lists the newest messages of
      // the filters. A text with no words, or no filter at all, finds nothing.
      const filtersOnly = query.text.trim() === '' && !unfiltered;
      if (!match && !filtersOnly) return [];

      let rows: MessageRow[];
      if (!match) {
        rows = searchFiltersOnly.all({
          rid: query.rid ?? null,
          uid: query.uid ?? null,
          username: query.username ?? null,
          from: query.from ?? -Number.MAX_VALUE,
          to: query.to ?? Number.MAX_VALUE,
          rids: rooms,
          limit,
        }) as MessageRow[];
      } else if (query.order === 'recent' || !unfiltered) {
        const params = {
          match,
          rid: query.rid ?? null,
          uid: query.uid ?? null,
          username: query.username ?? null,
          from: query.from ?? -Number.MAX_VALUE,
          to: query.to ?? Number.MAX_VALUE,
          rids: rooms,
          limit,
        };
        rows = (
          query.order === 'recent'
            ? searchByRecent.all({
                ...params,
                fromKey:
                  query.from === undefined ? -TS_KEY_MAX : tsKey(query.from),
                toKey: query.to === undefined ? TS_KEY_MAX : tsKey(query.to),
              })
            : searchByRelevance.all(params)
        ) as MessageRow[];
      } else {
        rows = searchUnfilteredByRelevance.all({
          match,
          limit,
        }) as MessageRow[];
        // This ranking has no room filter. A row of another room means that
        // the limit can hide matches of the chosen rooms, so the filtered
        // ranking runs instead.
        const chosen = rids === undefined ? undefined : new Set(rids);
        if (chosen && rows.some(({ rid }) => !chosen.has(rid))) {
          rows = searchByRelevance.all({
            match,
            rid: null,
            uid: null,
            username: null,
            from: -Number.MAX_VALUE,
            to: Number.MAX_VALUE,
            rids: rooms,
            limit,
          }) as MessageRow[];
        }
      }

      return rows.map((row) => toHit(row, query.text));
    },

    searchRecentPage(input, rids) {
      const query = validateRecentQuery(input);
      const match = toMatch(query.text);
      const filtersOnly =
        query.text.trim() === '' &&
        (query.rid !== undefined ||
          query.uid !== undefined ||
          query.username !== undefined ||
          query.from !== undefined ||
          query.to !== undefined);
      if (!match && !filtersOnly) return { hits: [] };

      const limit = clampLimit(query.limit);
      const params = {
        rid: query.rid ?? null,
        uid: query.uid ?? null,
        username: query.username ?? null,
        from: query.from ?? -Number.MAX_VALUE,
        to: query.to ?? Number.MAX_VALUE,
        cursorTs: query.cursor?.ts ?? null,
        cursorId: query.cursor?.id ?? null,
        rids: rids === undefined ? null : JSON.stringify(rids),
        limit: limit + 1,
      };
      const toKey = tsKey(params.to);
      const rows = (
        match
          ? searchRecentPage.all({
              ...params,
              match,
              fromKey: tsKey(params.from),
              toKey,
              cursorTsKey: query.cursor ? tsKey(query.cursor.ts) : toKey + 1,
            })
          : searchRecentPageFiltersOnly.all(params)
      ) as MessageRow[];
      const hits = rows.slice(0, limit).map((row) => toHit(row, query.text));
      const last = hits[hits.length - 1];
      return {
        hits,
        ...(rows.length > limit && {
          nextCursor: { ts: last.ts, id: last.id },
        }),
      };
    },

    getRoomState(rid) {
      const row = db
        .prepare(
          'SELECT last_update, backfill_cursor, backfill_count, backfill_done, limited_since, limited_by_max_age_ms, limited_by_max_messages FROM room_state WHERE rid = ?'
        )
        .get(rid) as RoomStateRow | undefined;
      if (!row) return undefined;
      return {
        ...(row.last_update !== null && { lastUpdate: row.last_update }),
        ...(row.backfill_cursor !== null && {
          backfillCursor: row.backfill_cursor,
        }),
        ...(row.backfill_count !== null && {
          backfillCount: row.backfill_count,
        }),
        backfillDone: row.backfill_done === 1,
        ...(row.limited_since !== null && {
          limitedSince: row.limited_since,
        }),
        ...(row.limited_by_max_age_ms !== null && {
          limitedBy: { maxAgeMs: row.limited_by_max_age_ms },
        }),
        ...(row.limited_by_max_messages !== null && {
          limitedBy: { maxMessages: row.limited_by_max_messages },
        }),
      };
    },

    setRoomState(rid, state) {
      inTransaction(() => {
        upsertRoomState.run(
          rid,
          state.lastUpdate ?? null,
          state.backfillCursor ?? null,
          state.backfillCount ?? null,
          state.backfillDone ? 1 : 0,
          state.limitedSince ?? null,
          state.limitedBy && 'maxAgeMs' in state.limitedBy
            ? state.limitedBy.maxAgeMs
            : null,
          state.limitedBy && 'maxMessages' in state.limitedBy
            ? state.limitedBy.maxMessages
            : null
        );
        checkRoomCaps();
      });
    },

    stats() {
      const { docs } = db
        .prepare('SELECT count(*) AS docs FROM messages')
        .get() as { docs: number };
      const { rooms } = db
        .prepare('SELECT count(DISTINCT rid) AS rooms FROM messages')
        .get() as { rooms: number };
      const { bytes } = db
        .prepare(
          'SELECT page_count * page_size AS bytes FROM pragma_page_count(), pragma_page_size()'
        )
        .get() as { bytes: number };
      return { docs, rooms, bytes };
    },

    wipe() {
      inTransaction(() => createSchema(db, userId));
    },
  };
};
