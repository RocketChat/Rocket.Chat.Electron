import { MAX_SEARCH_LIMIT } from '../engine';
import { MAX_QUERY_TOKENS } from '../sanitize';
import {
  E2EESearchInputError,
  MAX_BODY_LENGTH,
  MAX_CLOCK_LEAD_MS,
  MAX_ID_LENGTH,
  MAX_QUERY_TEXT_LENGTH,
  MAX_USERNAME_LENGTH,
  validateDocs,
  validateIds,
  validateQuery,
  validateRecentQuery,
  validateRoomState,
} from '../validate';

describe('e2eeSearch values that another user controls', () => {
  const longId = 'x'.repeat(MAX_ID_LENGTH + 1);
  const valid = {
    id: 'm1',
    rid: 'r1',
    uid: 'u1',
    username: 'ana',
    ts: 1000,
    updatedAt: 1000,
    kind: 'text',
    body: 'hello',
  };

  it.each([
    ['too long', longId],
    ['empty', ''],
  ])('leaves out only the message with a %s id', (_name, badId) => {
    const docs = ['a', badId, 'c'].map((id) => ({ ...valid, id }));
    expect(validateDocs(docs).map(({ id }) => id)).toEqual(['a', 'c']);
    expect(validateIds(['a', badId, 'c'])).toEqual(['a', 'c']);
    expect(validateDocs([{ ...valid, tmid: badId }])).toEqual([
      { ...valid, tmid: undefined },
    ]);
  });

  it.each([
    ['an id', { id: { $ne: 1 } }],
    ['a thread id', { tmid: 5 }],
    ['a sender', { uid: ['u1'] }],
    ['a username', { username: 5 }],
    ['a body', { body: { text: 'x' } }],
    ['a time', { ts: Number.NaN }],
    ['a kind', { kind: 'call' }],
  ])('still refuses %s of a wrong type', (_name, bad) => {
    expect(() => validateDocs([{ ...valid, ...bad }])).toThrow(
      E2EESearchInputError
    );
  });

  it('cuts a too long body and username, and keeps the document', () => {
    const [doc] = validateDocs([
      {
        ...valid,
        username: 'u'.repeat(MAX_USERNAME_LENGTH + 1),
        body: 'b'.repeat(MAX_BODY_LENGTH + 1),
      },
    ]);
    expect(doc.username).toHaveLength(MAX_USERNAME_LENGTH);
    expect(doc.body).toHaveLength(MAX_BODY_LENGTH);
  });

  it('does not cut a character in half', () => {
    const [doc] = validateDocs([
      {
        ...valid,
        username: `${'u'.repeat(MAX_USERNAME_LENGTH - 1)}\u{1F600}`,
        body: `${'b'.repeat(MAX_BODY_LENGTH - 1)}\u{1F600}`,
      },
    ]);
    expect(doc.username).toBe('u'.repeat(MAX_USERNAME_LENGTH - 1));
    expect(doc.body).toBe('b'.repeat(MAX_BODY_LENGTH - 1));
  });

  it('does not normalize the text, which would block the main process', () => {
    const normalize = jest.spyOn(String.prototype, 'normalize');
    try {
      validateDocs([{ ...valid, body: '\u0301\u0316'.repeat(100) }]);
      expect(normalize).not.toHaveBeenCalled();
      'control'.normalize();
      expect(normalize).toHaveBeenCalledTimes(1);
    } finally {
      normalize.mockRestore();
    }
  });

  it('cuts a cursor that ends with a too long message id', () => {
    const cursor = `1700000000000_${'x'.repeat(5000)}`;
    const state = validateRoomState({
      backfillDone: false,
      backfillCursor: cursor,
    });
    expect(state.backfillCursor).toHaveLength(1024);
    expect(cursor.startsWith(`${state.backfillCursor}`)).toBe(true);
  });
});

describe('e2eeSearch room state validation', () => {
  it('accepts the time of a backfill that stopped at the history limit', () => {
    expect(
      validateRoomState({ backfillDone: true, limitedSince: 1700000000000 })
    ).toMatchObject({ backfillDone: true, limitedSince: 1700000000000 });
    expect(validateRoomState({ backfillDone: true })).toEqual({
      backfillDone: true,
    });
  });

  it.each([{ maxAgeMs: 0 }, { maxAgeMs: 31536000000 }, { maxMessages: 1 }])(
    'accepts the history limit %j that stopped the backfill',
    (limitedBy) => {
      expect(
        validateRoomState({
          backfillDone: true,
          limitedSince: 1700000000000,
          limitedBy,
        })
      ).toMatchObject({ limitedBy });
    }
  );

  it.each([
    ['a wrong key', { maxDays: 30 }],
    ['two keys', { maxAgeMs: 1000, maxMessages: 10 }],
    ['no key', {}],
    ['not an object', 1000],
    ['a negative age', { maxAgeMs: -1 }],
    ['an age that is not finite', { maxAgeMs: Number.POSITIVE_INFINITY }],
    ['a count below 1', { maxMessages: 0 }],
    ['a count that is not an integer', { maxMessages: 1.5 }],
    ['a count that is a string', { maxMessages: '10' }],
  ])('rejects a limitedBy with %s', (_name, limitedBy) => {
    expect(() =>
      validateRoomState({
        backfillDone: true,
        limitedSince: 1700000000000,
        limitedBy,
      })
    ).toThrow(E2EESearchInputError);
  });

  it('rejects a limitedBy without limitedSince', () => {
    expect(() =>
      validateRoomState({ backfillDone: true, limitedBy: { maxMessages: 10 } })
    ).toThrow(E2EESearchInputError);
  });

  it.each([
    ['a string', '1700000000000'],
    ['NaN', Number.NaN],
    ['infinity', Number.POSITIVE_INFINITY],
    ['null', null],
    ['a time in the future', Date.now() + MAX_CLOCK_LEAD_MS + 60_000],
  ])('rejects a limitedSince that is %s', (_name, limitedSince) => {
    expect(() =>
      validateRoomState({ backfillDone: true, limitedSince })
    ).toThrow(E2EESearchInputError);
  });
});

describe('e2eeSearch query validation', () => {
  it('clamps the search limit in the bridge to the engine cap', () => {
    expect(validateQuery({ text: 'x', limit: 10_000 }).limit).toBe(
      MAX_SEARCH_LIMIT
    );
    expect(MAX_SEARCH_LIMIT).toBe(100);
  });

  it('keeps a limit at or under the cap, and no limit when none is sent', () => {
    expect(validateQuery({ text: 'x', limit: 20 }).limit).toBe(20);
    expect(validateQuery({ text: 'x', limit: 100 }).limit).toBe(100);
    expect(validateQuery({ text: 'x' }).limit).toBeUndefined();
  });

  it('rejects a text with more words than the engine cap', () => {
    const words = (count: number) => 'palavra '.repeat(count);
    expect(validateQuery({ text: words(MAX_QUERY_TOKENS) }).text).toBe(
      words(MAX_QUERY_TOKENS)
    );
    const tooLong = () => validateQuery({ text: words(MAX_QUERY_TOKENS + 1) });
    expect(tooLong).toThrow(E2EESearchInputError);
    expect(tooLong).toThrow(
      `query.text has more than ${MAX_QUERY_TOKENS} words`
    );
  });

  it('keeps a search time bound at the safe integer limit and refuses one past it', () => {
    expect(
      validateQuery({
        text: 'x',
        from: -Number.MAX_SAFE_INTEGER,
        to: Number.MAX_SAFE_INTEGER,
      })
    ).toMatchObject({
      from: -Number.MAX_SAFE_INTEGER,
      to: Number.MAX_SAFE_INTEGER,
    });
    expect(() =>
      validateQuery({ text: 'x', from: Number.MAX_SAFE_INTEGER + 1 })
    ).toThrow('query.from must be within the safe integer range');
    expect(() =>
      validateQuery({ text: 'x', to: -(Number.MAX_SAFE_INTEGER + 2) })
    ).toThrow('query.to must be within the safe integer range');
  });

  it('still rejects a limit that is not a finite number', () => {
    expect(() => validateQuery({ text: 'x', limit: Infinity })).toThrow(
      'query.limit must be a finite number'
    );
    expect(() => validateQuery({ text: 'x', limit: '5' })).toThrow(
      'query.limit must be a finite number'
    );
  });
});

describe('e2eeSearch recent query validation', () => {
  it('keeps a username filter and rejects one that is not a bounded string', () => {
    expect(validateQuery({ text: '', username: 'Bob' }).username).toBe('Bob');
    expect(validateQuery({ text: 'x' }).username).toBeUndefined();
    expect(() => validateQuery({ text: 'x', username: 5 })).toThrow();
    expect(() =>
      validateQuery({
        text: 'x',
        username: 'b'.repeat(MAX_USERNAME_LENGTH + 1),
      })
    ).toThrow();
  });

  it('preserves all query filters and copies a bounded cursor without an order', () => {
    const cursor = { ts: 1500.5, id: '😀' };
    const input = {
      text: 'needle',
      rid: 'room-1',
      uid: 'user-1',
      from: 1000,
      to: 2000,
      limit: 20,
      cursor,
    };
    const query = validateRecentQuery(input);
    expect(query).toEqual(input);
    expect(query).not.toHaveProperty('order');
    expect(query.cursor).not.toBe(cursor);
    cursor.id = 'changed';
    expect(query.cursor?.id).toBe('😀');
    expect(validateRecentQuery({ text: 'needle' })).not.toHaveProperty(
      'cursor'
    );
  });

  it('uses the existing ID, text, word and result limits', () => {
    const id = 'x'.repeat(MAX_ID_LENGTH);
    const text = 'x'.repeat(MAX_QUERY_TEXT_LENGTH);
    expect(
      validateRecentQuery({ text, rid: id, uid: id, cursor: { ts: 0, id } })
    ).toMatchObject({ text, rid: id, uid: id, cursor: { ts: 0, id } });
    expect(
      validateRecentQuery({ text: 'word '.repeat(MAX_QUERY_TOKENS) }).text
    ).toBe('word '.repeat(MAX_QUERY_TOKENS));
    expect(validateRecentQuery({ text: 'x', limit: 10_000 }).limit).toBe(
      MAX_SEARCH_LIMIT
    );
    expect(validateRecentQuery({ text: 'x', limit: 100 }).limit).toBe(100);
    expect(validateRecentQuery({ text: 'x', limit: 20 }).limit).toBe(20);
    expect(validateRecentQuery({ text: 'x' }).limit).toBeUndefined();
    expect(() =>
      validateRecentQuery({ text: 'word '.repeat(MAX_QUERY_TOKENS + 1) })
    ).toThrow(`query.text has more than ${MAX_QUERY_TOKENS} words`);
  });

  it.each([-1, 0, 0.5, Number.MAX_SAFE_INTEGER, Number.MAX_VALUE])(
    'keeps the finite timestamp contract for a cursor (%s)',
    (ts) => {
      expect(
        validateRecentQuery({ text: 'x', cursor: { ts, id: 'a' } }).cursor
      ).toEqual({
        ts,
        id: 'a',
      });
    }
  );

  it.each([
    null,
    [],
    'cursor',
    1,
    false,
    {},
    { ts: 1000 },
    { id: 'a' },
    { ts: null, id: 'a' },
    { ts: '1000', id: 'a' },
    { ts: NaN, id: 'a' },
    { ts: Infinity, id: 'a' },
    { ts: -Infinity, id: 'a' },
    { ts: 1000, id: null },
    { ts: 1000, id: 1 },
    { ts: 1000, id: '' },
    { ts: 1000, id: 'a'.repeat(MAX_ID_LENGTH + 1) },
  ])('rejects a malformed or nonfinite cursor (%j)', (cursor) => {
    expect(() => validateRecentQuery({ text: 'x', cursor })).toThrow(
      E2EESearchInputError
    );
  });

  it.each([
    undefined,
    null,
    [],
    'query',
    {},
    { text: null },
    { text: 'x'.repeat(MAX_QUERY_TEXT_LENGTH + 1) },
    { text: 'x', rid: '' },
    { text: 'x', rid: 'a'.repeat(MAX_ID_LENGTH + 1) },
    { text: 'x', uid: [] },
    { text: 'x', uid: 'a'.repeat(MAX_ID_LENGTH + 1) },
    { text: 'x', from: NaN },
    { text: 'x', to: Infinity },
    { text: 'x', limit: Infinity },
    { text: 'x', limit: NaN },
    { text: 'x', limit: '5' },
  ])('applies existing query input checks (%j)', (query) => {
    expect(() => validateRecentQuery(query)).toThrow(E2EESearchInputError);
  });

  it.each(['relevance', 'recent', null])(
    'rejects an order on the recent-only method (%j)',
    (order) => {
      expect(() => validateRecentQuery({ text: 'x', order })).toThrow(
        'query.order is not valid'
      );
    }
  );
});
