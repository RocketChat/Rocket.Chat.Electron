import type { DatabaseSync as DatabaseSyncType } from 'node:sqlite';

import {
  createSearchEngine,
  MAX_INDEX_BYTES,
  MAX_INDEX_DOCS,
  MAX_INDEX_ROOMS,
} from '../engine';
import type { SearchEngine } from '../engine';
import { MAX_QUERY_TOKENS, toMatch } from '../sanitize';
import { SCHEMA_VERSION, SEARCH_RECENT_PAGE_SQL } from '../schema';
import type {
  E2EESearchDoc,
  E2EESearchHit,
  E2EESearchRecentCursor,
  E2EESearchRecentPage,
  E2EESearchRecentQuery,
} from '../types';
import {
  E2EESearchInputError,
  E2EESearchQuotaError,
  MAX_BODY_LENGTH,
  MAX_ID_LENGTH,
  validateDocs,
} from '../validate';

// Loaded at runtime: the Jest resolver does not know the prefix-only
// `node:sqlite` builtin. This also proves that the Electron main process has it.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');

const doc = (
  overrides: Partial<E2EESearchDoc> & Pick<E2EESearchDoc, 'id' | 'body'>
): E2EESearchDoc => ({
  rid: 'r1',
  uid: 'u1',
  username: 'ana',
  ts: 1000,
  updatedAt: 1000,
  kind: 'text',
  ...overrides,
});

// Throws when the FTS index does not match the messages table.
const checkFts = (db: DatabaseSyncType) =>
  db
    .prepare(
      "INSERT INTO messages_fts (messages_fts, rank) VALUES ('integrity-check', 1)"
    )
    .run();

const ids = (engine: SearchEngine, text: string, extra = {}) =>
  engine
    .search({ text, ...extra })
    .map((hit) => hit.id)
    .sort();

describe('e2eeSearch engine', () => {
  let db: DatabaseSyncType;
  let engine: SearchEngine;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    engine = createSearchEngine(db, { userId: 'me' });
    engine.upsert([
      doc({ id: 'a', body: 'Reunião de orçamento amanhã', ts: 1000 }),
      doc({
        id: 'b',
        body: 'Ação "urgente" no contrato',
        uid: 'u2',
        username: 'bob',
        ts: 2000,
        tmid: 'a',
      }),
      doc({
        id: 'c',
        rid: 'r2',
        body: 'relatorio-financeiro.pdf orçamento',
        kind: 'file',
        ts: 3000,
      }),
    ]);
  });

  afterEach(() => {
    db.close();
  });

  it('finds an upserted message and returns a marked snippet', () => {
    const [hit] = engine.search({ text: 'contrato' });
    expect(hit).toEqual({
      id: 'b',
      rid: 'r1',
      tmid: 'a',
      uid: 'u2',
      username: 'bob',
      ts: 2000,
      snippet: expect.stringContaining('<mark>contrato</mark>'),
    });
  });

  it.each([
    ['relevance, no filter', {}],
    ['relevance, with a filter', { rid: 'r1' }],
    ['recent', { order: 'recent' as const }],
  ])('returns the author of each hit (%s)', (_path, extra) => {
    const hits = engine.search({ text: 'contrato', ...extra });
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ id: 'b', uid: 'u2', username: 'bob' });
  });

  it('escapes the message text in a snippet and adds only its own marks', () => {
    engine.upsert([
      doc({
        id: 'x',
        body: `<img src=x onerror=alert(1)> payload & "q" 'q'`,
        ts: 4000,
      }),
    ]);

    const [hit] = engine.search({ text: 'payload' });

    expect(hit.id).toBe('x');
    expect(hit.snippet).not.toContain('<img');
    expect(hit.snippet).toContain('&lt;img');
    expect(hit.snippet).toContain('&amp; &quot;q&quot; &#39;q&#39;');
    expect(hit.snippet).toContain('<mark>payload</mark>');
    expect(hit.snippet.replace(/<\/?mark>/g, '')).not.toMatch(/[<>]/);
  });

  it('does not turn marker characters in the text into marks', () => {
    engine.upsert([
      doc({ id: 'y', body: 'fake mark aqui pagamento', ts: 5000 }),
    ]);

    const [hit] = engine.search({ text: 'pagamento' });

    expect(hit.snippet.match(/<mark>/g)).toHaveLength(1);
    expect(hit.snippet).toContain('<mark>pagamento</mark>');
  });

  it('matches a word prefix', () => {
    expect(ids(engine, 'orcam')).toEqual(['a', 'c']);
  });

  it('ignores accents in the query and in the text', () => {
    expect(ids(engine, 'acao')).toEqual(['b']);
    expect(ids(engine, 'REUNIAO')).toEqual(['a']);
    expect(ids(engine, 'relatório')).toEqual(['c']);
  });

  it('keeps the vowel signs of a word in Indic scripts', () => {
    engine.upsert([
      doc({ id: 'hi1', body: 'मैं कल दिल्ली में मीटिंग', ts: 4000 }),
      doc({ id: 'hi2', body: 'दस लोग आए', ts: 4001 }),
      doc({ id: 'hi3', body: 'दाल लाओ', ts: 4002 }),
    ]);
    expect(ids(engine, 'दिल्ली')).toEqual(['hi1']);
  });

  it('finds full-width text with the same text and with its ASCII form', () => {
    engine.upsert([doc({ id: 'fw', body: 'ＯＫ meeting', ts: 4000 })]);
    expect(ids(engine, 'ＯＫ')).toEqual(['fw']);
    expect(ids(engine, 'ok')).toEqual(['fw']);
  });

  it('ignores the variation selector of an emoji', () => {
    engine.upsert([
      doc({ id: 'em', body: 'heart \u2764', ts: 4000 }),
      doc({ id: 'em2', body: 'I \u2764\uFE0Flove it', ts: 4001 }),
    ]);
    expect(ids(engine, 'heart \u2764\uFE0F')).toEqual(['em']);
    expect(ids(engine, 'love')).toEqual(['em2']);
  });

  describe('text that makes normalize() slow', () => {
    const fill = (unit: string) =>
      unit.repeat(Math.floor((MAX_BODY_LENGTH - 7) / unit.length));
    const storedBody = (id: string) =>
      db.prepare('SELECT body FROM messages WHERE id = ?').get(id)?.body;

    // The time grows with the square of the length of one normalize() call, so
    // the length of the longest call is the proof, not a time.
    it.each([
      ['marks to sort', '\u0301'.repeat(16000) + '\u0316'.repeat(16000)],
      ['letters that become marks', '\uFF9E\u0334'],
      ['a letter that joins the text before it', '\u0F73\u{16D68}'],
      ['runs split by the markers', `${'\u0301\u0316'.repeat(15)}\uE000`],
    ])('normalizes %s in short parts', (_name, unit) => {
      const docs = validateDocs(
        Array.from({ length: 4 }, (_, i) =>
          doc({ id: `slow${i}`, body: `needle ${fill(unit)}` })
        )
      );
      const normalize = jest.spyOn(String.prototype, 'normalize');
      let lengths: number[];
      try {
        engine.upsert(docs);
        lengths = normalize.mock.contexts.map((text) => String(text).length);
      } finally {
        normalize.mockRestore();
      }
      expect(lengths.length).toBeGreaterThan(0);
      expect(lengths.filter((length) => length > 256)).toEqual([]);
      expect(ids(engine, 'needle')).toHaveLength(4);
    });

    it('gives the same text as one normalize() call for real words', () => {
      const text = [
        'Reunião de orçamento amanhã'.normalize('NFD'),
        'Tiếng Việt'.normalize('NFD'),
        '회의 일정'.normalize('NFD'),
        'ガイドブック.pdf'.normalize('NFD'),
        'मैं कल दिल्ली में मीटिंग',
        'ＯＫ\u3000x²\u00A0ﬁn \u{1F469}\u200D\u{1F467} \u2764\uFE0F',
        `https://example.com/${'a1b2'.repeat(80)}`,
      ].join('\n');
      engine.upsert(validateDocs([doc({ id: 'real', body: text })]));
      expect(storedBody('real')).toBe(text.normalize('NFKC'));
    });

    it.each([
      ['Japanese', 'ガイドブック'.normalize('NFD'), 'あ'],
      ['half-width Japanese', 'ｶﾞｲﾄﾞ', 'あ'],
      ['Korean', '한국어'.normalize('NFD'), '가'],
      ['Korean letters', 'ㅎㅏㄴㄱㅡㄹ', '가'],
      ['half-width Korean', 'ﾡￂﾤ', '가'],
      ['Portuguese', 'reunião'.normalize('NFD'), 'x'],
    ])(
      'keeps %s text the same at each place of a cut',
      (_name, word, fillChar) => {
        const texts = Array.from(
          { length: 130 },
          (_, before) => fillChar.repeat(before) + word + fillChar.repeat(130)
        );
        engine.upsert(texts.map((body, i) => doc({ id: `cut${i}`, body })));
        expect(texts.map((_, i) => storedBody(`cut${i}`))).toEqual(
          texts.map((body) => body.normalize('NFKC'))
        );
      }
    );

    it('joins the letters of a long Korean word in the same way at each place', () => {
      const word = `x${'ㅎㅏㄴㄱㅡㄹ'.repeat(200)}`;
      engine.upsert([doc({ id: 'jamo', body: word })]);
      expect(storedBody('jamo')).toBe(word.normalize('NFKC'));
    });

    it('finds a word with a long run of accents at each place of a cut', () => {
      const word = `α${'\u0315'.repeat(32)}\u0300`;
      engine.upsert(
        Array.from({ length: 100 }, (_, i) =>
          doc({ id: `run${i}`, body: `${'x'.repeat(i + 30)}.${word}` })
        )
      );
      expect(engine.search({ text: word, limit: 100 })).toHaveLength(100);
    });

    it('does not cut a character in half at the limit of a body', () => {
      // NFKC turns U+FDFA into 18 characters, so the cut comes after it.
      const grown = '\uFDFA'.repeat(3640);
      const room = MAX_BODY_LENGTH - grown.normalize('NFKC').length;
      const body = `${grown}${'a'.repeat(room - 1)}\u{1F600}`;
      engine.upsert(validateDocs([doc({ id: 'emoji', body })]));
      expect(storedBody('emoji')).toBe(body.normalize('NFKC').slice(0, -2));
    });

    it('keeps the start of a body that NFKC makes longer than the limit', () => {
      // NFKC turns U+FDFA into 18 characters.
      engine.upsert(
        validateDocs([doc({ id: 'grown', body: `needle ${fill('\uFDFA')}` })])
      );
      expect(storedBody('grown')).toHaveLength(MAX_BODY_LENGTH);
      expect(ids(engine, 'needle')).toEqual(['grown']);
    });
  });

  describe('snippet of a long message', () => {
    const filler = 'lorem ipsum dolor sit amet '.repeat(100);
    const snippetOf = (hits: E2EESearchHit[], id = 'long') =>
      hits.find((hit) => hit.id === id)?.snippet ?? '';
    const searches: [string, (text: string) => string][] = [
      ['relevance', (text) => snippetOf(engine.search({ text }))],
      [
        'relevance with a filter',
        (text) => snippetOf(engine.search({ text, rid: 'r1' })),
      ],
      ['recent', (text) => snippetOf(engine.search({ text, order: 'recent' }))],
      [
        'recent page',
        (text) => snippetOf(engine.searchRecentPage({ text }).hits),
      ],
    ];

    // The time of FTS5 snippet() grows with the square of the matches: this
    // body took about 2 s for each search. One pass takes some ms.
    it.each(searches)(
      'does not block on a word that repeats (%s)',
      (_name, search) => {
        engine.upsert([doc({ id: 'long', body: 'zz '.repeat(20000) })]);
        const start = performance.now();
        const snippet = search('zz');
        expect(performance.now() - start).toBeLessThan(1000);
        expect(snippet).toMatch(/^<mark>zz<\/mark> <mark>zz<\/mark> .*…$/);
      }
    );

    it.each(searches)(
      'shows the text around the match, with marks (%s)',
      (_name, search) => {
        engine.upsert([
          doc({
            id: 'long',
            body: `${filler}<b> Reunião de ORÇAMENTOS amanhã ${filler}`,
          }),
        ]);
        const snippet = search('orcamento reuniao');
        expect(snippet).toContain(
          '&lt;b&gt; <mark>Reunião</mark> de <mark>ORÇAMENTOS</mark> amanhã'
        );
        expect(snippet).toMatch(/^….*…$/);
        expect(snippet.length).toBeLessThan(300);
      }
    );

    it('shows the place with the most words of the query', () => {
      engine.upsert([
        doc({
          id: 'long',
          body: `contract ${filler} signed ${filler} the contract is signed`,
        }),
      ]);
      expect(snippetOf(engine.search({ text: 'signed contract' }))).toMatch(
        /the <mark>contract<\/mark> is <mark>signed<\/mark>$/
      );
    });

    it('counts each word of the query that a word of the text starts with', () => {
      engine.upsert([doc({ id: 'long', body: `cat ${filler} the cat cats` })]);
      expect(snippetOf(engine.search({ text: 'cat cats' }))).toMatch(
        /the <mark>cat<\/mark> <mark>cats<\/mark>$/
      );
    });

    it('counts the words of the query that the snippet has room for', () => {
      const place = `alpha ${'x'.repeat(60)} beta`;
      engine.upsert([doc({ id: 'long', body: `alpha ${filler} ${place}` })]);
      expect(snippetOf(engine.search({ text: 'alpha beta' }))).toMatch(
        /<mark>alpha<\/mark> x{60} <mark>beta<\/mark>$/
      );
    });

    it.each([
      [
        'a word that the query repeats',
        'alpha Alpha beta gamma',
        'alpha',
        'beta</mark> <mark>gamma',
      ],
      [
        'a word that the end of the snippet cuts',
        'alpha cat',
        `alpha ${'x'.repeat(111)} cat`,
        'alpha</mark> <mark>cat',
      ],
    ])('does not count %s', (_, text, first, best) => {
      const place = best.replace(/<.*>/, ' ');
      engine.upsert([doc({ id: 'long', body: `${first} ${filler} ${place}` })]);
      const snippet = snippetOf(engine.search({ text }));
      expect(snippet.endsWith(`<mark>${best}</mark>`)).toBe(true);
    });

    it('shows a word that many accents stand before', () => {
      const body = `${filler}${'\u0301'.repeat(200)}cat`;
      engine.upsert([doc({ id: 'long', body })]);
      expect(snippetOf(engine.search({ text: 'cat' }))).toMatch(
        /<mark>cat<\/mark>$/
      );
    });

    it.each([
      [
        'an accent before the word',
        'cat',
        '\u0301cat',
        '\u0301<mark>cat</mark>',
      ],
      ['an accent that the index keeps', 'cat', 'c\u0305at', 'c\u0305at'],
      ['a letter that the index keeps', 'aq', '\u01E1q', '\u01E1q'],
    ])('marks %s like the index', (_, text, word, marked) => {
      engine.upsert([
        doc({ id: 'short', body: `${text} ${word}` }),
        doc({ id: 'long', body: `${filler} ${text} ${word}` }),
      ]);
      const end = `<mark>${text}</mark> ${marked}`;
      const hits = engine.search({ text });
      // Only the mark of a short message holds the accent before the word.
      const short = snippetOf(hits, 'short');
      expect(short.replace('<mark>\u0301', '\u0301<mark>')).toBe(end);
      expect(snippetOf(hits).endsWith(` ${end}`)).toBe(true);
    });

    it('skips the accents of the same scripts as the index', () => {
      engine.upsert([
        doc({ id: 'long', body: `μαθημα и ${filler} μάθημα й São` }),
      ]);
      expect(snippetOf(engine.search({ text: 'μάθημα' }))).toMatch(
        /ipsum dolor sit amet {2}<mark>μάθημα<\/mark> й São$/
      );
      expect(snippetOf(engine.search({ text: 'й sao' }))).toMatch(
        /<mark>й<\/mark> <mark>São<\/mark>$/
      );
    });

    it('marks only words that start with a word of the query', () => {
      engine.upsert([
        doc({
          id: 'long',
          body: `${filler}recontrato \u2764\uFE0Fcontrato, contratos मीटिंग`,
        }),
      ]);
      expect(snippetOf(engine.search({ text: 'contrato' }))).toMatch(
        /\u2764\uFE0F<mark>contrato<\/mark>, <mark>contratos<\/mark> मीटिंग$/
      );
      expect(snippetOf(engine.search({ text: 'contrato मीटिं' }))).toContain(
        '<mark>मीटिंग</mark>'
      );
    });

    it('does not cut a character in half', () => {
      engine.upsert([
        doc({ id: 'long', body: `a${'\u{1F600}'.repeat(400)} needle` }),
        doc({ id: 'long2', body: `needle a${'\u{1F600}'.repeat(400)}` }),
      ]);
      const snippets = engine.search({ text: 'needle' }).map((h) => h.snippet);
      expect(snippets).toHaveLength(2);
      for (const snippet of snippets) {
        expect(snippet).toContain('<mark>needle</mark>');
        expect(() => encodeURIComponent(snippet)).not.toThrow();
      }
    });

    it('keeps the snippet short with and without a query text', () => {
      engine.upsert([
        doc({ id: 'long', body: `needle ${'&'.repeat(60000)}` }),
        doc({ id: 'nul', body: `\0needle ${'&'.repeat(60000)}` }),
      ]);
      const hits = [
        ...engine.search({ text: 'needle' }),
        ...engine.search({ text: '', rid: 'r1' }),
        ...engine.searchRecentPage({ text: '', rid: 'r1' }).hits,
      ].filter(({ id }) => id === 'long' || id === 'nul');
      expect(hits).toHaveLength(6);
      expect(hits.filter(({ snippet }) => snippet.length > 1000)).toEqual([]);
    });
  });

  it('keeps private-use characters in a word, like the index', () => {
    engine.upsert([doc({ id: 'pu', body: 'mac\uF8FFbook', ts: 4000 })]);
    expect(ids(engine, 'mac\uF8FFbook')).toEqual(['pu']);
  });

  it('filters by room', () => {
    expect(ids(engine, 'orcamento', { rid: 'r1' })).toEqual(['a']);
    expect(ids(engine, 'orcamento', { rid: 'r2' })).toEqual(['c']);
  });

  it('filters by sender', () => {
    expect(ids(engine, 'urgente', { uid: 'u1' })).toEqual([]);
    expect(ids(engine, 'urgente', { uid: 'u2' })).toEqual(['b']);
  });

  it('filters by sender username without case, with words and with filters only', () => {
    expect(ids(engine, 'urgente', { username: 'ana' })).toEqual([]);
    expect(ids(engine, 'urgente', { username: 'BOB' })).toEqual(['b']);
    expect(
      ids(engine, 'urgente', { username: 'bob', order: 'recent' })
    ).toEqual(['b']);
    expect(ids(engine, '', { rid: 'r1', username: 'Bob' })).toEqual(['b']);
    expect(ids(engine, '', { username: 'ana' })).toEqual(['a', 'c']);
    expect(
      engine
        .searchRecentPage({ text: '', username: 'bob' })
        .hits.map((hit) => hit.id)
    ).toEqual(['b']);
  });

  it('filters by date range and orders by recent', () => {
    expect(ids(engine, 'orcamento', { from: 2500 })).toEqual(['c']);
    expect(ids(engine, 'orcamento', { to: 1500 })).toEqual(['a']);
    expect(
      engine.search({ text: 'orcamento', order: 'recent' }).map((hit) => hit.id)
    ).toEqual(['c', 'a']);
  });

  it('ranks a query with no filter like the same query with a filter', () => {
    engine.upsert(
      Array.from({ length: 120 }, (_, i) =>
        doc({
          id: `p${i}`,
          body: `${'palavra '.repeat(1 + (i % 7))}outra ${i}`,
          ts: 10_000 + i,
        })
      )
    );
    const filtered = engine.search({ text: 'palavra', from: 0, limit: 60 });
    const unfiltered = engine.search({ text: 'palavra', limit: 60 });
    expect(unfiltered).toHaveLength(60);
    expect(unfiltered).toEqual(filtered);
    expect(unfiltered[0].snippet).toContain('<mark>palavra</mark>');
  });

  it('returns the newest matches first past the limit, with snippets', () => {
    // Insert order differs from ts order, as with a backfill of old history.
    const tsOf = (i: number) => 10_000 + ((i * 37) % 120);
    engine.upsert(
      Array.from({ length: 120 }, (_, i) =>
        doc({
          id: `p${i}`,
          rid: i % 2 === 0 ? 'r1' : 'r2',
          body: `palavra outra ${i}`,
          ts: tsOf(i),
        })
      )
    );
    const newest = (rid?: string) =>
      Array.from({ length: 120 }, (_, i) => i)
        .filter((i) => rid === undefined || (i % 2 === 0) === (rid === 'r1'))
        .sort((x, y) => tsOf(y) - tsOf(x))
        .slice(0, 10)
        .map((i) => `p${i}`);

    const hits = engine.search({ text: 'palavra', order: 'recent', limit: 10 });
    expect(hits.map((hit) => hit.id)).toEqual(newest());
    for (const hit of hits) {
      expect(hit.snippet).toContain('<mark>palavra</mark>');
    }
    expect(
      engine
        .search({ text: 'palavra', order: 'recent', limit: 10, rid: 'r2' })
        .map((hit) => hit.id)
    ).toEqual(newest('r2'));
  });

  it('returns the same hits as a full sort by ts for every filter', () => {
    // Pseudo-random ts, insert order and ms ties, as with a backfill.
    const tsOf = (i: number) => 50_000 + ((i * 7919) % 400) * 10 + (i % 3);
    const words = ['alfa', 'beta', 'gama'];
    const docs = Array.from({ length: 400 }, (_, i) =>
      doc({
        id: `q${i}`,
        rid: `r${i % 3}`,
        uid: `u${i % 4}`,
        body: `${words[i % 3]} ${i % 5 === 0 ? 'beta' : 'delta'} nota ${i}`,
        ts: tsOf(i),
      })
    );
    engine.upsert([...docs].reverse());
    const expected = (
      word: string,
      filter: { rid?: string; uid?: string; from?: number; to?: number }
    ) =>
      docs
        .filter(
          (d) =>
            d.body.split(' ').some((w) => w.startsWith(word)) &&
            (filter.rid === undefined || d.rid === filter.rid) &&
            (filter.uid === undefined || d.uid === filter.uid) &&
            d.ts >= (filter.from ?? 0) &&
            d.ts <= (filter.to ?? Number.MAX_SAFE_INTEGER)
        )
        .map((d) => d.ts)
        .sort((x, y) => y - x)
        .slice(0, 25);

    for (const word of ['alfa', 'beta', 'nota', 'not']) {
      for (const filter of [
        {},
        { rid: 'r1' },
        { uid: 'u2' },
        { from: 51_000, to: 52_500 },
        { from: 51_000.5, to: 52_500.5, rid: 'r2' },
      ]) {
        const hits = engine.search({
          text: word,
          order: 'recent',
          limit: 25,
          ...filter,
        });
        expect(hits.map((hit) => hit.ts)).toEqual(expected(word, filter));
      }
    }
  });

  it('moves a message in the newest-first order when an edit changes its ts', () => {
    engine.upsert([
      doc({ id: 'x1', body: 'mover', ts: 100, updatedAt: 100 }),
      doc({ id: 'x2', body: 'mover', ts: 200, updatedAt: 200 }),
    ]);
    const recent = () =>
      engine.search({ text: 'mover', order: 'recent' }).map((hit) => hit.id);
    expect(recent()).toEqual(['x2', 'x1']);

    engine.upsert([doc({ id: 'x1', body: 'mover', ts: 300, updatedAt: 300 })]);
    expect(recent()).toEqual(['x1', 'x2']);
    expect(engine.stats().docs).toBe(5);

    // An older version with another ts changes nothing.
    engine.upsert([doc({ id: 'x1', body: 'mover', ts: 50, updatedAt: 10 })]);
    expect(recent()).toEqual(['x1', 'x2']);
  });

  it('keeps messages with the same ms and far ts values', () => {
    engine.upsert([
      doc({ id: 't1', body: 'limite', ts: 7000 }),
      doc({ id: 't2', body: 'limite', ts: 7000 }),
      doc({ id: 't3', body: 'limite', ts: 0.5 }),
      doc({ id: 't4', body: 'limite', ts: 2 ** 50 }),
    ]);
    const hits = engine.search({ text: 'limite', order: 'recent' });
    expect(hits.map((hit) => hit.id).sort()).toEqual(['t1', 't2', 't3', 't4']);
    expect(hits[0].id).toBe('t4');
    expect(hits[3].id).toBe('t3');
  });

  it('keeps messages of neighbour ms at real dates when the newer ms comes first', () => {
    // A real ts times 2^20 is past 2^53. The rowid range of one ms must not
    // reach the next ms, or the next free rowid hits a row of the next ms.
    const now = Date.parse('2026-10-28T19:46:36.296Z');
    engine.upsert([
      doc({ id: 'n1', body: 'vizinho', ts: now + 1 }),
      doc({ id: 'n2', body: 'vizinho', ts: now + 1 }),
    ]);
    engine.upsert([
      doc({ id: 'o1', body: 'vizinho', ts: now }),
      doc({ id: 'o2', body: 'vizinho', ts: now }),
    ]);
    const hits = engine.search({ text: 'vizinho', order: 'recent' });
    expect(hits.map((hit) => hit.ts)).toEqual([now + 1, now + 1, now, now]);
  });

  it('replaces the text on an edit and ignores an older version', () => {
    engine.upsert([
      doc({ id: 'a', body: 'Reunião cancelada', updatedAt: 5000 }),
    ]);
    expect(ids(engine, 'orcamento')).toEqual(['c']);
    expect(ids(engine, 'cancelada')).toEqual(['a']);

    engine.upsert([doc({ id: 'a', body: 'texto antigo', updatedAt: 4000 })]);
    expect(ids(engine, 'antigo')).toEqual([]);
    expect(ids(engine, 'cancelada')).toEqual(['a']);
    expect(() => checkFts(db)).not.toThrow();
  });

  it('changes no row when the same version of a message is upserted again', () => {
    const totalChanges = () =>
      (db.prepare('SELECT total_changes() AS n').get() as { n: number }).n;
    const before = totalChanges();

    engine.upsert([doc({ id: 'a', body: 'Reunião de orçamento amanhã' })]);
    expect(totalChanges()).toBe(before);

    engine.upsert([doc({ id: 'a', body: 'Reunião movida' })]);
    expect(totalChanges()).toBeGreaterThan(before);
    expect(ids(engine, 'movida')).toEqual(['a']);
    expect(() => checkFts(db)).not.toThrow();
  });

  it('removes messages by id and by room', () => {
    engine.setRoomState('r2', { lastUpdate: 3000, backfillDone: false });

    engine.remove(['b']);
    expect(ids(engine, 'contrato')).toEqual([]);

    engine.removeRoom('r2');
    expect(ids(engine, 'orcamento')).toEqual(['a']);
    expect(engine.getRoomState('r2')).toBeUndefined();
    expect(engine.stats()).toMatchObject({ docs: 1, rooms: 1 });
    expect(() => checkFts(db)).not.toThrow();
  });

  // Nothing wrote the pending list: core keeps it in memory.
  it('has no table of messages that wait for a decrypt', () => {
    const tables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as { name: string }[]
    ).map(({ name }) => name);
    expect(tables).toContain('messages');
    expect(tables).not.toContain('pending_decrypt');
  });

  it('lists each room that has messages or a room state, once', () => {
    engine.setRoomState('r3', { backfillDone: true });

    expect(engine.listRooms()).toEqual(['r1', 'r2', 'r3']);

    engine.removeRoom('r2');
    engine.removeRoom('r3');
    expect(engine.listRooms()).toEqual(['r1']);
  });

  it('treats FTS5 operators in the input as text', () => {
    const search = (text: string) => () => engine.search({ text });
    ['NEAR( OR ) * "', 'contrato OR acao', '"', '*', '-a']
      .map(search)
      .forEach((run) => expect(run).not.toThrow());
    expect(ids(engine, 'NEAR( OR ) * "')).toEqual([]);
    expect(ids(engine, 'contrato OR xyz')).toEqual([]);
    expect(toMatch('a"b')).toBe('"a"* "b"*');
  });

  it('returns no results for a query with no words', () => {
    expect(toMatch('  ?! ')).toBe('');
    // A mark or a variation selector alone is not a word.
    expect(toMatch('\u0301 \uFE0F')).toBe('');
    expect(engine.search({ text: '' })).toEqual([]);
    expect(engine.search({ text: '  ?! ' })).toEqual([]);
  });

  it('lists the newest messages of the filters for an empty text, within the limit', () => {
    engine.upsert(
      Array.from({ length: 30 }, (_, i) =>
        doc({
          id: `f${i}`,
          body: `mensagem ${i}`,
          uid: i % 3 === 0 ? 'u2' : 'u1',
          ts: 10_000 + ((i * 7) % 30),
        })
      )
    );
    const expected = (keep: (ts: number, uid: string) => boolean) =>
      Array.from({ length: 30 }, (_, i) => ({
        id: `f${i}`,
        ts: 10_000 + ((i * 7) % 30),
        uid: i % 3 === 0 ? 'u2' : 'u1',
      }))
        .filter(({ ts, uid }) => keep(ts, uid))
        .sort((x, y) => y.ts - x.ts)
        .map(({ id }) => id);

    const byAuthorAndDate = engine.search({
      text: '',
      rid: 'r1',
      uid: 'u1',
      from: 10_005,
      to: 10_025,
      order: 'recent',
      limit: 5,
    });
    expect(byAuthorAndDate.map((hit) => hit.id)).toEqual(
      expected((ts, uid) => uid === 'u1' && ts >= 10_005 && ts <= 10_025).slice(
        0,
        5
      )
    );

    expect(
      engine.search({ text: '  ', uid: 'u2', limit: 100 }).map((hit) => hit.id)
    ).toEqual([...expected((_, uid) => uid === 'u2'), 'b']);
    expect(engine.search({ text: '', rid: 'r2' }).map((hit) => hit.id)).toEqual(
      ['c']
    );
  });

  it('returns no results for an empty text with no filter, or a text with no words', () => {
    expect(engine.search({ text: '' })).toEqual([]);
    expect(engine.search({ text: '   ', order: 'recent', limit: 10 })).toEqual(
      []
    );
    expect(engine.search({ text: '  ?! ', rid: 'r1' })).toEqual([]);
  });

  it('gives a filter-only hit the escaped start of the body, with no marks', () => {
    const long = `<b>"Tom" & 'Ana'</b> ${'palavra '.repeat(30)}`;
    engine.upsert([
      doc({ id: 'x', rid: 'r9', body: long, ts: 9000 }),
      doc({ id: 'y', rid: 'r9', body: 'curta mark', ts: 8000 }),
    ]);

    const [first, second] = engine.search({ text: '', rid: 'r9' });

    expect(first.snippet).toBe(
      `${long
        .slice(0, 80)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')}…`
    );
    expect(
      first.snippet.startsWith('&lt;b&gt;&quot;Tom&quot; &amp; &#39;Ana')
    ).toBe(true);
    expect(second.snippet).toBe('curta mark');
    expect(`${first.snippet}${second.snippet}`).not.toContain('<mark>');
  });

  it('caps the result count', () => {
    engine.upsert(
      Array.from({ length: 150 }, (_, i) =>
        doc({ id: `bulk${i}`, body: `palavra ${i}` })
      )
    );
    expect(engine.search({ text: 'palavra', limit: 1000 })).toHaveLength(100);
    expect(engine.search({ text: 'palavra' })).toHaveLength(50);
  });

  // A query cut to its first words would find messages that lack the rest.
  it('refuses a query with more words than the cap, and drops no word', () => {
    const words = Array.from({ length: MAX_QUERY_TOKENS + 1 }, (_, i) =>
      i === 0 ? 'orçamento' : `ausente${i}`
    );
    expect(toMatch(words.slice(0, MAX_QUERY_TOKENS).join(' '))).toBe(
      words
        .slice(0, MAX_QUERY_TOKENS)
        .map((word) => `"${word}"*`)
        .join(' ')
    );
    expect(() => toMatch(words.join(' '))).toThrow(
      `more than ${MAX_QUERY_TOKENS} words`
    );
    expect(() => engine.search({ text: words.join(' ') })).toThrow(
      `more than ${MAX_QUERY_TOKENS} words`
    );
  });

  it('keeps room state and reports stats', () => {
    expect(engine.getRoomState('r1')).toBeUndefined();
    engine.setRoomState('r1', {
      lastUpdate: 2000,
      backfillCursor: 'cursor-1',
      backfillDone: false,
    });
    engine.setRoomState('r1', { lastUpdate: 2500, backfillDone: true });
    expect(engine.getRoomState('r1')).toEqual({
      lastUpdate: 2500,
      backfillDone: true,
    });
    engine.setRoomState('r1', {
      lastUpdate: 2500,
      backfillDone: true,
      limitedSince: 1500,
    });
    expect(engine.getRoomState('r1')).toEqual({
      lastUpdate: 2500,
      backfillDone: true,
      limitedSince: 1500,
    });
    for (const limitedBy of [{ maxAgeMs: 86400000 }, { maxMessages: 500 }]) {
      engine.setRoomState('r1', {
        backfillDone: true,
        limitedSince: 1500,
        limitedBy,
      });
      expect(engine.getRoomState('r1')).toEqual({
        backfillDone: true,
        limitedSince: 1500,
        limitedBy,
      });
    }
    const stats = engine.stats();
    expect(stats).toMatchObject({ docs: 3, rooms: 2 });
    expect(stats.bytes).toBeGreaterThan(0);
  });

  it('reports schema recreation only when an open replaces existing index tables', () => {
    expect(engine.recreated).toBe(false);
    expect(createSearchEngine(db, { userId: 'me' }).recreated).toBe(false);
    db.exec('DROP TABLE meta');
    const recreated = createSearchEngine(db, { userId: 'me' });
    expect(recreated.recreated).toBe(true);
    expect(recreated.stats().docs).toBe(0);
    recreated.wipe();
    expect(recreated.recreated).toBe(true);
    expect(createSearchEngine(db, { userId: 'me' }).recreated).toBe(false);
  });

  it('wipes everything and rebuilds an index of another user or version', () => {
    expect(engine.recreated).toBe(false);
    engine.wipe();
    expect(engine.recreated).toBe(false);
    expect(engine.stats()).toMatchObject({ docs: 0, rooms: 0 });
    expect(ids(engine, 'orcamento')).toEqual([]);

    engine.upsert([doc({ id: 'z', body: 'segredo' })]);
    const sameUser = createSearchEngine(db, { userId: 'me' });
    expect(sameUser.schemaVersion).toBe(SCHEMA_VERSION);
    expect(sameUser.recreated).toBe(false);
    expect(ids(sameUser, 'segredo')).toEqual(['z']);

    const otherUser = createSearchEngine(db, { userId: 'someone-else' });
    expect(otherUser.recreated).toBe(true);
    expect(ids(otherUser, 'segredo')).toEqual([]);

    db.prepare(
      "UPDATE meta SET value = '0' WHERE key = 'schema_version'"
    ).run();
    otherUser.upsert([doc({ id: 'y', body: 'segredo' })]);
    const upgraded = createSearchEngine(db, { userId: 'someone-else' });
    expect(upgraded.recreated).toBe(true);
    expect(ids(upgraded, 'segredo')).toEqual([]);
    expect(() => checkFts(db)).not.toThrow();
  });

  it('rolls back a batch that fails half way', () => {
    expect(() =>
      engine.upsert([
        doc({ id: 'ok', body: 'parcial' }),
        { ...doc({ id: 'bad', body: 'x' }), uid: null as unknown as string },
      ])
    ).toThrow();
    expect(ids(engine, 'parcial')).toEqual([]);
  });
});

describe('e2eeSearch recent pagination', () => {
  let db: DatabaseSyncType;
  let engine: SearchEngine;

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    engine = createSearchEngine(db, { userId: 'contract-user' });
  });

  afterEach(() => db.close());

  const collectPages = (
    query: E2EESearchRecentQuery
  ): E2EESearchRecentPage[] => {
    const pages: E2EESearchRecentPage[] = [];
    let { cursor } = query;
    for (let index = 0; index < 210; index++) {
      const page = engine.searchRecentPage({ ...query, cursor });
      pages.push(page);
      if (!page.nextCursor) return pages;
      const last = page.hits[page.hits.length - 1];
      expect(page.nextCursor).toEqual({ ts: last.ts, id: last.id });
      expect(page.nextCursor).not.toEqual(cursor);
      cursor = page.nextCursor;
    }
    throw new Error('Recent pagination did not finish');
  };

  // These IDs, timestamps and page sizes follow the B1 recent-pages fixture.
  it('visits 205 matching timestamp ties once in insert order and preserves the room filter', () => {
    const documents = Array.from({ length: 205 }, (_, index) =>
      doc({
        id: `message-${String(index).padStart(3, '0')}`,
        rid: 'room-1',
        uid: 'user-1',
        username: 'user',
        body: 'needle',
      })
    );
    engine.upsert([
      ...[...documents].reverse(),
      { ...documents[0], id: 'excluded', rid: 'room-2' },
    ]);

    const pages = collectPages({ text: 'needle', rid: 'room-1', limit: 100 });
    const visited = pages.flatMap(({ hits }) => hits.map(({ id }) => id));
    expect(pages.map(({ hits }) => hits.length)).toEqual([100, 100, 5]);
    expect(visited).toEqual(documents.map(({ id }) => id));
    expect(new Set(visited).size).toBe(205);
    expect(pages[2]).not.toHaveProperty('nextCursor');
  });

  // A word search pages in rowid order: timestamp ties come newest insert
  // first. A filters-only page sorts the ties by ID.
  it.each(['needle', ''])(
    'orders timestamp ties by insert (words) or UTF-8 binary ID (filters only) (%j)',
    (text) => {
      const messageIds = ['a', 'z', 'é', '', '😀'];
      engine.upsert(
        [...messageIds]
          .reverse()
          .map((id) => doc({ id, rid: 'unicode-room', body: 'needle' }))
      );
      const byId = [...messageIds].sort((left, right) =>
        Buffer.compare(Buffer.from(right), Buffer.from(left))
      );
      expect(byId).not.toEqual([...messageIds].sort().reverse());
      const expected = text ? messageIds : byId;
      const pages = collectPages({ text, rid: 'unicode-room', limit: 1 });
      expect(pages.flatMap(({ hits }) => hits.map(({ id }) => id))).toEqual(
        expected
      );
      expect(pages).toHaveLength(messageIds.length);
    }
  );

  it.each(['needle', ''])(
    'applies room, sender and inclusive date filters to every page (%j)',
    (text) => {
      const matching = [
        doc({ id: 'lower', body: 'needle', ts: 1000 }),
        doc({ id: 'tie-a', body: 'needle', ts: 1500 }),
        doc({ id: 'tie-z', body: 'needle', ts: 1500, tmid: 'thread' }),
        doc({ id: 'upper', body: 'needle', ts: 2000 }),
      ];
      engine.upsert([
        ...matching,
        doc({ id: 'wrong-room', body: 'needle', rid: 'r2', ts: 1490 }),
        doc({ id: 'wrong-sender', body: 'needle', uid: 'u2', ts: 1490 }),
        doc({ id: 'too-old', body: 'needle', ts: 999 }),
        doc({ id: 'too-new', body: 'needle', ts: 2001 }),
        doc({ id: 'z-nonmatch', body: 'other', ts: 1490 }),
      ]);
      const pages = collectPages({
        text,
        rid: 'r1',
        uid: 'u1',
        from: 1000,
        to: 2000,
        limit: 2,
      });
      expect(pages.flatMap(({ hits }) => hits.map(({ id }) => id))).toEqual(
        text
          ? ['upper', 'tie-z', 'tie-a', 'lower']
          : ['upper', 'tie-z', 'tie-a', 'z-nonmatch', 'lower']
      );
      const threaded = pages[0].hits[1];
      expect(threaded).toMatchObject({
        tmid: 'thread',
        uid: 'u1',
        username: 'ana',
      });
      expect(threaded.snippet).toBe(text ? '<mark>needle</mark>' : 'needle');
      expect(pages[pages.length - 1]).not.toHaveProperty('nextCursor');
    }
  );

  it('continues below the cursor message, or below its ms when it is gone', () => {
    engine.upsert([
      doc({ id: 'older-z', body: 'needle', ts: 999.5 }),
      doc({ id: 'a', body: 'needle', ts: 1000.5 }),
      doc({ id: 'z', body: 'needle', ts: 1000.5 }),
      doc({ id: 'newer-a', body: 'needle', ts: 1001.5 }),
    ]);
    const nextIds = (cursor: E2EESearchRecentCursor) =>
      engine
        .searchRecentPage({ text: 'needle', cursor })
        .hits.map(({ id }) => id);
    expect(nextIds({ ts: 1000.5, id: 'z' })).toEqual(['a', 'older-z']);
    expect(nextIds({ ts: 1000.5, id: 'm' })).toEqual(['older-z']);
    expect(nextIds({ ts: 1000.5, id: 'a' })).toEqual(['older-z']);
    expect(nextIds({ ts: 1000, id: 'z' })).toEqual(['older-z']);
    expect(nextIds({ ts: 999.5, id: 'older-z' })).toEqual([]);
    expect(
      engine.searchRecentPage({ text: 'needle', from: 1001, to: 1000 })
    ).toEqual({ hits: [] });
  });

  it('returns every match once when the cursor message is deleted between pages', () => {
    engine.upsert(
      Array.from({ length: 30 }, (_, index) =>
        doc({ id: `m-${index}`, body: 'needle', ts: 1000 + index })
      )
    );
    const first = engine.searchRecentPage({ text: 'needle', limit: 7 });
    expect(first.nextCursor).toEqual({ ts: 1023, id: 'm-23' });
    engine.remove(['m-23']);
    const rest = collectPages({
      text: 'needle',
      limit: 7,
      cursor: first.nextCursor,
    });
    const visited = [first, ...rest].flatMap(({ hits }) =>
      hits.map(({ id }) => id)
    );
    expect(visited).toEqual(
      Array.from({ length: 30 }, (_, index) => `m-${29 - index}`)
    );
    expect(new Set(visited).size).toBe(visited.length);
  });

  it('pages a word search without sorting every match', () => {
    const plan = db
      .prepare(`EXPLAIN QUERY PLAN ${SEARCH_RECENT_PAGE_SQL}`)
      .all({
        match: 'needle',
        rid: 'r1',
        uid: null,
        username: null,
        from: 0,
        to: 2000,
        fromKey: 0,
        toKey: 2000,
        cursorId: 'a',
        cursorTs: 1000,
        cursorTsKey: 1000,
        rids: '["r1"]',
        limit: 51,
      }) as { detail: string }[];
    const details = plan.map(({ detail }) => detail).join('\n');
    expect(details).toContain('VIRTUAL TABLE');
    expect(details).not.toContain('TEMP B-TREE');
  });

  it.each([
    ['relevance with a filter', { text: 'needle', uid: 'u1' }],
    [
      'recent with a filter',
      { text: 'needle', uid: 'u1', order: 'recent' as const },
    ],
    ['filters only', { text: '', uid: 'u1' }],
  ])(
    'keeps a negative timestamp in a %s search with no from',
    (_name, query) => {
      engine.upsert([doc({ id: 'negative', body: 'needle', ts: -1 })]);
      expect(engine.search(query).map(({ id }) => id)).toContain('negative');
    }
  );

  it('refuses a timestamp past the safe integer range before the index holds it', () => {
    expect(() =>
      validateDocs([doc({ id: 'huge', body: 'needle', ts: 2 ** 53 + 2 })])
    ).toThrow(E2EESearchInputError);
    engine.upsert([doc({ id: 'ok', body: 'needle', ts: 5 })]);
    expect(() => engine.search({ text: 'needle' })).not.toThrow();
    expect(ids(engine, 'needle')).toEqual(['ok']);
  });

  it.each([
    ['a word', 'needle', {}],
    ['filters only', '', { uid: 'u1' }],
  ])(
    'pages %s search with no from through a negative timestamp',
    (_name, text, filters) => {
      engine.upsert([
        doc({ id: 'negative', body: 'needle', ts: -1 }),
        doc({ id: 'newer', body: 'needle', ts: 100 }),
      ]);
      const pages = collectPages({ text, ...filters, limit: 1 });
      expect(pages.length).toBeGreaterThanOrEqual(2);
      expect(pages.flatMap(({ hits }) => hits.map(({ id }) => id))).toEqual([
        'newer',
        'negative',
      ]);
    }
  );

  it('orders exact timestamps outside the rowid timestamp range', () => {
    const documents = [
      doc({ id: 'far-z', body: 'needle', ts: 2 ** 50 }),
      doc({ id: 'far-a', body: 'needle', ts: 2 ** 50 + 1 }),
      doc({ id: 'negative', body: 'needle', ts: -0.5 }),
      doc({ id: 'zero', body: 'needle', ts: 0 }),
    ];
    engine.upsert(documents);
    const pages = collectPages({ text: 'needle', from: -1, limit: 1 });
    expect(pages.flatMap(({ hits }) => hits.map(({ id }) => id))).toEqual([
      'far-a',
      'far-z',
      'zero',
      'negative',
    ]);
  });

  it('uses limit plus one only to detect another matching hit', () => {
    engine.upsert(
      Array.from({ length: 101 }, (_, index) =>
        doc({ id: `message-${index}`, body: 'needle' })
      )
    );
    const capped = engine.searchRecentPage({ text: 'needle', limit: 10_000 });
    expect(capped.hits).toHaveLength(100);
    expect(capped.nextCursor).toBeDefined();
    const final = engine.searchRecentPage({
      text: 'needle',
      limit: 100,
      cursor: capped.nextCursor,
    });
    expect(final.hits).toHaveLength(1);
    expect(final).not.toHaveProperty('nextCursor');
    expect(engine.searchRecentPage({ text: 'needle' }).hits).toHaveLength(50);
    for (const limit of [0, -5, 1, 1.9]) {
      expect(
        engine.searchRecentPage({ text: 'needle', limit }).hits
      ).toHaveLength(1);
    }
    expect(
      engine.searchRecentPage({ text: 'needle', limit: 2.9 }).hits
    ).toHaveLength(2);

    engine.remove(final.hits.map(({ id }) => id));
    const exact = engine.searchRecentPage({ text: 'needle', limit: 100 });
    expect(exact.hits).toHaveLength(100);
    expect(exact).not.toHaveProperty('nextCursor');
  });

  it('returns no cursor for no matches or an empty query without filters', () => {
    engine.upsert([doc({ id: 'a', body: 'needle' })]);
    for (const query of [
      { text: 'absent' },
      { text: '' },
      { text: '', cursor: { ts: 1000, id: 'z' } },
      { text: '?!', rid: 'r1' },
      { text: 'needle', rid: 'absent' },
    ]) {
      expect(engine.searchRecentPage(query)).toEqual({ hits: [] });
    }
  });

  it.each([
    null,
    [],
    'cursor',
    {},
    { ts: Infinity, id: 'a' },
    { ts: NaN, id: 'a' },
    { ts: 1000, id: '' },
    { ts: 1000, id: 'a'.repeat(MAX_ID_LENGTH + 1) },
  ])('rejects an invalid cursor before running a search (%j)', (cursor) => {
    expect(() =>
      engine.searchRecentPage({
        text: '',
        cursor: cursor as E2EESearchRecentCursor,
      })
    ).toThrow(E2EESearchInputError);
  });

  it('escapes snippets and orders timestamp ties like the recent search', () => {
    engine.upsert([
      doc({ id: 'z', body: '<img> needle & "quote"' }),
      doc({ id: 'a', body: 'needle' }),
    ]);
    expect(
      engine.search({ text: 'needle', order: 'recent' }).map(({ id }) => id)
    ).toEqual(['a', 'z']);
    const page = engine.searchRecentPage({ text: 'needle' });
    expect(page.hits.map(({ id }) => id)).toEqual(['a', 'z']);
    expect(page.hits[1].snippet).toBe(
      '&lt;img&gt; <mark>needle</mark> &amp; &quot;quote&quot;'
    );
    expect(
      engine.searchRecentPage({ text: '', rid: 'r1' }).hits[0].snippet
    ).toBe('&lt;img&gt; needle &amp; &quot;quote&quot;');
  });
});

// A server page fills the index through the bridge. Each upsert
// call is size-checked, but the index needs a total cap too, or one page
// fills the memory of the worker and the snapshot on disk.
// Main passes the rooms chosen in Settings. Rows of a removed room stay in
// the index until its removal succeeds.
describe('e2eeSearch chosen rooms', () => {
  let db: DatabaseSyncType;
  let engine: SearchEngine;
  const chosenIds = Array.from({ length: 12 }, (_, index) => `kept-${index}`);

  beforeEach(() => {
    db = new DatabaseSync(':memory:');
    engine = createSearchEngine(db, { userId: 'me' });
    engine.upsert([
      // Older and longer, so the matches of the removed room rank first.
      ...chosenIds.map((id, index) =>
        doc({ id, body: 'needle in a longer message body', ts: 100 + index })
      ),
      ...Array.from({ length: 15 }, (_, index) =>
        doc({
          id: `gone-${index}`,
          rid: 'gone',
          body: 'needle',
          ts: 500 + index,
        })
      ),
    ]);
  });

  afterEach(() => db.close());

  it.each([
    ['relevance', { text: 'needle' }],
    ['recent', { text: 'needle', order: 'recent' as const }],
    ['relevance with a filter', { text: 'needle', uid: 'u1' }],
    ['filters only', { text: '', uid: 'u1' }],
  ])('fills the limit from the chosen rooms in a %s search', (_name, query) => {
    const hits = engine.search({ ...query, limit: 10 }, ['r1']);
    expect(hits).toHaveLength(10);
    expect(hits.every(({ rid }) => rid === 'r1')).toBe(true);
  });

  it('keeps the fast relevance order when every match is in a chosen room', () => {
    expect(engine.search({ text: 'needle', limit: 5 }, ['r1', 'gone'])).toEqual(
      engine.search({ text: 'needle', limit: 5 })
    );
  });

  it('returns nothing for no chosen room', () => {
    expect(engine.search({ text: 'needle' }, [])).toEqual([]);
    expect(engine.searchRecentPage({ text: 'needle' }, [])).toEqual({
      hits: [],
    });
  });

  it('keeps a chosen-room match with a negative timestamp in the relevance fallback', () => {
    engine.upsert([
      doc({ id: 'negative', body: 'needle in a longer message body', ts: -1 }),
    ]);
    const hits = engine.search({ text: 'needle' }, ['r1']);
    expect(hits.map(({ id }) => id)).toContain('negative');
    expect(hits.every(({ rid }) => rid === 'r1')).toBe(true);
  });

  it.each([
    ['a word', 'needle'],
    ['filters only', ''],
  ])('pages %s through the chosen rooms only', (_name, text) => {
    const visited: string[] = [];
    let cursor: E2EESearchRecentCursor | undefined;
    for (let page = 0; page < 10; page++) {
      const result = engine.searchRecentPage(
        { text, uid: 'u1', limit: 5, cursor },
        ['r1']
      );
      expect(result.hits).toHaveLength(Math.min(5, 12 - visited.length));
      visited.push(...result.hits.map(({ id }) => id));
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    expect(visited).toEqual([...chosenIds].reverse());
  });
});

describe('e2eeSearch engine caps', () => {
  let db: DatabaseSyncType | undefined;

  afterEach(() => {
    db?.close();
    db = undefined;
  });

  const bulk = (prefix: string, count: number, body = 'texto') =>
    Array.from({ length: count }, (_, i) =>
      doc({ id: `${prefix}${i}`, body: `${body} ${i}` })
    );

  it('rejects an upsert that takes the index past maxDocs and keeps the docs before it', () => {
    db = new DatabaseSync(':memory:');
    const engine = createSearchEngine(db, { userId: 'me', maxDocs: 3 });
    engine.upsert(bulk('a', 3));
    expect(() => engine.upsert(bulk('b', 1))).toThrow(E2EESearchQuotaError);
    expect(engine.stats().docs).toBe(3);
    expect(ids(engine, 'texto')).toEqual(['a0', 'a1', 'a2']);
    // An update of a doc that is in the index adds no doc.
    engine.upsert([doc({ id: 'a0', body: 'novo', updatedAt: 2000 })]);
    expect(ids(engine, 'novo')).toEqual(['a0']);
    // A remove makes room again.
    engine.remove(['a1']);
    engine.upsert(bulk('c', 1));
    expect(engine.stats().docs).toBe(3);
  });

  it('rejects an upsert that takes the index past maxBytes, and freed pages count as room', () => {
    const memory = new DatabaseSync(':memory:');
    db = memory;
    const empty = createSearchEngine(memory, { userId: 'me' }).stats().bytes;
    const engine = createSearchEngine(memory, {
      userId: 'me',
      maxBytes: empty + 256 * 1024,
    });
    const big = (id: string) =>
      doc({ id, body: `${id} ${'x'.repeat(60 * 1024)}` });
    engine.upsert([big('k1')]);
    expect(() =>
      engine.upsert([big('k2'), big('k3'), big('k4'), big('k5')])
    ).toThrow(E2EESearchQuotaError);
    expect(engine.stats().docs).toBe(1);
    engine.remove(['k1']);
    engine.upsert([big('k6')]);
    expect(engine.stats().docs).toBe(1);
  });

  it('rejects a setRoomState for a new rid past maxRooms and keeps the rows before it', () => {
    db = new DatabaseSync(':memory:');
    const engine = createSearchEngine(db, { userId: 'me', maxRooms: 2 });
    engine.setRoomState('r1', { backfillDone: false });
    engine.setRoomState('r2', { backfillDone: false });
    expect(() => engine.setRoomState('r3', { backfillDone: false })).toThrow(
      E2EESearchQuotaError
    );
    const { rooms } = db
      .prepare('SELECT count(*) AS rooms FROM room_state')
      .get() as { rooms: number };
    expect(rooms).toBe(2);
    expect(engine.getRoomState('r3')).toBeUndefined();
    // An update of a room that has a row adds no row.
    engine.setRoomState('r1', { lastUpdate: 5, backfillDone: true });
    expect(engine.getRoomState('r1')).toEqual({
      lastUpdate: 5,
      backfillDone: true,
    });
    // A removeRoom makes room again.
    engine.removeRoom('r2');
    engine.setRoomState('r3', { backfillDone: false });
    expect(engine.getRoomState('r3')).toEqual({ backfillDone: false });
  });

  it('counts room_state in the maxBytes cap', () => {
    const memory = new DatabaseSync(':memory:');
    db = memory;
    const empty = createSearchEngine(memory, { userId: 'me' }).stats().bytes;
    const engine = createSearchEngine(memory, {
      userId: 'me',
      maxBytes: empty + 64 * 1024,
    });
    const cursor = 'c'.repeat(1024);
    let accepted = 0;
    expect(() => {
      for (let i = 0; i < 1000; i++) {
        engine.setRoomState(`room-${i}`, {
          backfillCursor: cursor,
          backfillDone: false,
        });
        accepted++;
      }
    }).toThrow(E2EESearchQuotaError);
    expect(accepted).toBeGreaterThan(0);
    expect(engine.getRoomState(`room-${accepted}`)).toBeUndefined();
    expect(engine.stats().bytes).toBeLessThanOrEqual(empty + 64 * 1024);
  });

  it('has default caps above a 500,000-doc index', () => {
    expect(MAX_INDEX_DOCS).toBeGreaterThanOrEqual(500_000);
    expect(MAX_INDEX_BYTES).toBeGreaterThanOrEqual(145 * 1024 * 1024);
    expect(MAX_INDEX_ROOMS).toBeGreaterThanOrEqual(10_000);
  });
});
