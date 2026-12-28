import type { AgentEntry } from '../../../agent/common';
import {
  applyEntryPatch,
  conversationTitle,
  foldTurns,
  formatTurnElapsed,
  groupToolRuns,
  layoutMessages,
  permissionRequestId,
  sortPermissionOptions,
  turnStartedAt,
  withViewRooms,
} from './transcript';

const entry = (overrides: Partial<AgentEntry>): AgentEntry => ({
  kind: 'agent',
  ref: 'turn:1',
  text: '',
  data: undefined,
  createdAt: 1,
  ...overrides,
});

describe('formatTurnElapsed', () => {
  it('shows minutes and a two-digit second', () => {
    expect(formatTurnElapsed(0)).toBe('0:00');
    expect(formatTurnElapsed(42_999)).toBe('0:42');
    expect(formatTurnElapsed(65_000)).toBe('1:05');
    expect(formatTurnElapsed(725_000)).toBe('12:05');
  });

  it('shows 0:00 for a clock that runs behind the start', () => {
    expect(formatTurnElapsed(-5000)).toBe('0:00');
  });
});

describe('turnStartedAt', () => {
  it('is the time of the last message the user sent', () => {
    const entries = [
      entry({ kind: 'user', ref: null, createdAt: 1000 }),
      entry({ kind: 'agent', ref: 'turn:1', createdAt: 2000 }),
      entry({ kind: 'user', ref: null, createdAt: 3000 }),
      entry({ kind: 'tool', ref: 'tool:1', createdAt: 4000 }),
    ];
    expect(turnStartedAt(entries)).toBe(3000);
  });

  it('is undefined when the user has sent nothing', () => {
    expect(turnStartedAt([entry({ kind: 'agent', ref: 'turn:1' })])).toBe(
      undefined
    );
    expect(turnStartedAt([])).toBe(undefined);
  });
});

describe('applyEntryPatch', () => {
  it('adds a row for a ref it has not seen', () => {
    const entries = applyEntryPatch(
      [],
      { kind: 'agent', ref: 'turn:1', text: 'Hel', mode: 'append' },
      5
    );
    expect(entries).toEqual([
      {
        kind: 'agent',
        ref: 'turn:1',
        text: 'Hel',
        data: undefined,
        createdAt: 5,
      },
    ]);
  });

  it('appends streamed text to the row with the same ref', () => {
    const entries = applyEntryPatch([entry({ text: 'Hel' })], {
      kind: 'agent',
      ref: 'turn:1',
      text: 'lo',
      mode: 'append',
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].text).toBe('Hello');
    expect(entries[0].createdAt).toBe(1);
  });

  it('replaces the text and data of a row in place', () => {
    const before = [
      entry({ kind: 'user', ref: 'user:1', text: 'hi' }),
      entry({
        kind: 'tool',
        ref: 'tool:a',
        text: 'Read',
        data: { status: 'in_progress' },
      }),
      entry({ ref: 'turn:2', text: 'after' }),
    ];
    const after = applyEntryPatch(before, {
      kind: 'tool',
      ref: 'tool:a',
      text: 'Read room',
      data: { status: 'completed' },
      mode: 'replace',
    });
    expect(after.map(({ ref }) => ref)).toEqual(['user:1', 'tool:a', 'turn:2']);
    expect(after[1]).toMatchObject({
      text: 'Read room',
      data: { status: 'completed' },
    });
    expect(before[1].text).toBe('Read');
  });
});

describe('permission helpers', () => {
  it('reads the request id from the row ref', () => {
    expect(permissionRequestId('permission:42')).toBe('42');
    expect(permissionRequestId('tool:42')).toBeNull();
    expect(permissionRequestId(null)).toBeNull();
  });

  it('orders options from the safest to the riskiest', () => {
    const sorted = sortPermissionOptions([
      { kind: 'allow_always', optionId: 'a' },
      { kind: 'allow_once', optionId: 'b' },
      { kind: 'reject_once', optionId: 'c' },
    ]);
    expect(sorted.map(({ optionId }) => optionId)).toEqual(['c', 'b', 'a']);
  });
});

describe('conversationTitle', () => {
  it('keeps a short prompt unchanged, on one line', () => {
    expect(conversationTitle('  Summarize\n the   room ')).toBe(
      'Summarize the room'
    );
    expect(conversationTitle('x'.repeat(60))).toBe('x'.repeat(60));
  });

  it('cuts a long prompt after the last whole word that fits', () => {
    const title = conversationTitle(`${'word '.repeat(20)}end`);
    expect(title).toBe(`${'word '.repeat(11)}word…`);
    expect(title.length).toBeLessThanOrEqual(60);
    expect(conversationTitle(`  a\nb ${'x'.repeat(80)}`)).toBe('a b…');
  });

  it('keeps a word that ends just before the limit', () => {
    expect(conversationTitle(`${'x'.repeat(59)} more`)).toBe(
      `${'x'.repeat(59)}…`
    );
  });

  it('cuts one word longer than the limit in the middle', () => {
    expect(conversationTitle('x'.repeat(80))).toBe(`${'x'.repeat(59)}…`);
  });
});

describe('groupToolRuns', () => {
  const tool = (ref: string, status: string) =>
    entry({ kind: 'tool', ref, data: { status } });

  it('folds 2 or more successful calls and keeps failed and running calls alone', () => {
    const a = tool('a', 'completed');
    const b = tool('b', 'completed');
    const c = tool('c', 'completed');
    const failed = tool('d', 'failed');
    const single = tool('e', 'completed');
    const answer = entry({ ref: 'turn:2' });
    const running = tool('f', 'in_progress');
    expect(groupToolRuns([a, b, c, failed, single, answer, running])).toEqual([
      { tools: [a, b, c] },
      { entry: failed },
      { entry: single },
      { entry: answer },
      { entry: running },
    ]);
  });
});

describe('foldTurns', () => {
  it('keeps a note on a new model with the prompt, above the folded work', () => {
    const user = entry({ kind: 'user', ref: null, createdAt: 1 });
    const note = entry({ kind: 'note', ref: 'note:model:1', createdAt: 2 });
    const thought = entry({ kind: 'thought', ref: 'thought', createdAt: 3 });
    const answer = entry({ ref: 'answer', text: 'Hello', createdAt: 4 });

    expect(foldTurns([user, note, thought, answer], false)).toEqual([
      { entry: user },
      { entry: note },
      { work: [{ entry: thought }], ms: 3, failed: 0 },
      { entry: answer },
    ]);
  });

  it('drops the answer that only repeats the raw text of the error row', () => {
    const user = entry({ kind: 'user', ref: null, createdAt: 1 });
    const echo = entry({
      ref: 'echo',
      text: 'API Error: Connection refused (ECONNREFUSED)',
      createdAt: 2,
    });
    const error = entry({
      kind: 'error',
      ref: 'error:1',
      text: 'Internal error: API Error: Connection refused (ECONNREFUSED)',
      data: { errorKind: 'network' },
      createdAt: 3,
    });
    const answer = entry({ ref: 'answer', text: 'Hello', createdAt: 4 });

    expect(foldTurns([user, echo, error], false)).toEqual([
      { entry: user },
      { entry: error },
    ]);
    // A later answer is not an echo of an earlier error.
    expect(foldTurns([user, error, answer], false)).toEqual([
      { entry: user },
      { entry: error },
      { entry: answer },
    ]);
  });

  it('keeps an answer whose text an error of a later turn repeats', () => {
    const firstUser = entry({ kind: 'user', ref: null, createdAt: 1 });
    const firstAnswer = entry({
      ref: 'answer:1',
      text: 'Connection refused',
      createdAt: 2,
    });
    const secondUser = entry({ kind: 'user', ref: null, createdAt: 3 });
    const error = entry({
      kind: 'error',
      ref: 'error:2',
      text: 'Internal error: Connection refused',
      data: { errorKind: 'network' },
      createdAt: 4,
    });

    expect(
      foldTurns([firstUser, firstAnswer, secondUser, error], false)
    ).toEqual([
      { entry: firstUser },
      { entry: firstAnswer },
      { entry: secondUser },
      { entry: error },
    ]);
  });

  const prompt = entry({ kind: 'user', ref: null, createdAt: 1000 });
  const thought = entry({ kind: 'thought', ref: 'th', createdAt: 1100 });
  const note = entry({ ref: 'note', text: 'Let me look', createdAt: 1200 });
  const search = entry({
    kind: 'tool',
    ref: 's',
    createdAt: 1300,
    data: { status: 'completed', endedAt: 4000 },
  });
  const failed = entry({
    kind: 'tool',
    ref: 'f',
    createdAt: 1400,
    data: { status: 'failed' },
  });
  const permission = entry({ kind: 'permission', ref: 'permission:1' });
  const answer = entry({ ref: 'answer', createdAt: 3000 });

  it('folds a finished turn into one item after the prompt, until the answer or the last tool end', () => {
    expect(
      foldTurns(
        [prompt, thought, note, search, failed, permission, answer],
        false
      )
    ).toEqual([
      { entry: prompt },
      {
        work: [
          { entry: thought },
          { entry: note },
          { entry: search },
          { entry: failed },
        ],
        ms: 3000,
        failed: 1,
      },
      { entry: permission },
      { entry: answer },
    ]);
  });

  it('folds a step that the user allowed, and keeps a refusal and a send as the user in view', () => {
    const ask = (ref: string, data: unknown) =>
      entry({ kind: 'permission', ref, data, createdAt: 1350 });
    const allowed = ask('permission:2', { status: 'allow_once' });
    const refused = ask('permission:3', { status: 'reject_once' });
    const send = ask('permission:4', { status: 'allow_once', send: {} });
    expect(
      foldTurns([prompt, search, allowed, refused, send, answer], false)
    ).toEqual([
      { entry: prompt },
      { work: [{ entry: search }, { entry: allowed }], ms: 3000, failed: 0 },
      { entry: refused },
      { entry: send },
      { entry: answer },
    ]);
  });

  it('keeps a failure in view when no answer follows it', () => {
    expect(foldTurns([prompt, search, answer, failed], false)).toEqual([
      { entry: prompt },
      { work: [{ entry: search }], ms: 3000, failed: 0 },
      { entry: answer },
      { entry: failed },
    ]);
  });

  it('leaves the running turn and a turn with no answer or no work unfolded', () => {
    const second = entry({ kind: 'user', ref: null, createdAt: 5000 });
    expect(foldTurns([prompt, search, answer, second, search], true)).toEqual([
      { entry: prompt },
      { work: [{ entry: search }], ms: 3000, failed: 0 },
      { entry: answer },
      { entry: second },
      { entry: search },
    ]);
    expect(foldTurns([prompt, search], false)).toEqual([
      { entry: prompt },
      { entry: search },
    ]);
    expect(foldTurns([prompt, note, answer], false)).toEqual([
      { entry: prompt },
      { entry: note },
      { entry: answer },
    ]);
  });
});

describe('withViewRooms', () => {
  const DM = 'https://chat.example.com/direct/69664bc87fbb8044a00d5b46';
  const user = entry({
    kind: 'user',
    ref: 'user:1',
    data: { view: { link: DM, label: 'Ann Brown, Carl Diaz' } },
  });
  const tool = (url: string, room?: string) =>
    entry({
      kind: 'tool',
      ref: `tool:${url}`,
      text: 'rocketchat: open_url',
      data: { status: 'failed', input: JSON.stringify({ url }), room },
    });

  it('names a link to the room of the view, for a message and a thread', () => {
    const [, message, thread] = withViewRooms([
      user,
      tool(`${DM}?msg=M1`),
      tool(`${DM}/thread/T1`),
    ]);

    expect(message.data).toMatchObject({ room: 'Ann Brown, Carl Diaz' });
    expect(thread.data).toMatchObject({ room: 'Ann Brown, Carl Diaz' });
  });

  it('keeps the room of a result, and names no link to another room', () => {
    const [, named, other] = withViewRooms([
      user,
      tool(`${DM}?msg=M1`, 'From the result'),
      tool('https://chat.example.com/direct/aaaaaaaaaaaaaaaaaaaaaaaa?msg=M2'),
    ]);

    expect(named.data).toMatchObject({ room: 'From the result' });
    expect((other.data as { room?: string }).room).toBeUndefined();
  });
});

describe('layoutMessages', () => {
  const at = (kind: AgentEntry['kind'], createdAt: number): AgentEntry => ({
    kind,
    ref: null,
    text: kind,
    data: null,
    createdAt,
  });
  const day1 = new Date(2026, 11, 3, 10).getTime();
  const day2 = new Date(2026, 11, 4, 10).getTime();

  it('groups a turn under one header per author and starts a new header on a new day', () => {
    const layout = layoutMessages([
      { entry: at('user', day1) },
      { work: [{ entry: at('tool', day1 + 1) }], ms: 5, failed: 0 },
      { entry: at('agent', day1 + 2) },
      { entry: at('user', day1 + 3) },
      { entry: at('agent', day2) },
    ]);
    expect(
      layout.map(({ author, startsDay, sequential }) => [
        author,
        startsDay,
        sequential,
      ])
    ).toEqual([
      ['user', true, false],
      ['agent', false, false],
      ['agent', false, true],
      ['user', false, false],
      ['agent', true, false],
    ]);
  });

  it('shows a note on its own, and starts a new header after it', () => {
    const layout = layoutMessages([
      { entry: at('agent', day1) },
      { entry: at('note', day1 + 1) },
      { entry: at('agent', day1 + 2) },
    ]);
    expect(
      layout.map(({ author, sequential }) => [author, sequential])
    ).toEqual([
      ['agent', false],
      ['note', false],
      ['agent', false],
    ]);
  });

  it('takes the time of a folded item from its first entry', () => {
    expect(
      layoutMessages([{ tools: [at('tool', day1), at('tool', day2)] }])[0]
        .createdAt
    ).toBe(day1);
  });
});
