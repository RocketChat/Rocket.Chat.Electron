import { DEFAULT_AGENT_SETTINGS } from '../common';
import {
  briefProvider,
  dueTasks,
  heldStarts,
  isBriefDue,
  isUrgentAnswer,
  nextHold,
  unattendedHold,
} from './brief';

// 2026-12-14 is a Monday.
const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}:00`);

describe('isBriefDue', () => {
  const brief = {
    enabled: true,
    time: '08:30',
    since: at(11, '12:00').getTime(),
  };
  const friday = at(11, '08:30').getTime();

  it.each([
    ['before its time', at(14, '08:29'), friday, {}, false],
    ['at its time', at(14, '08:30'), friday, {}, true],
    ['when the app opens later that day', at(14, '17:00'), friday, {}, true],
    [
      'a second time that day',
      at(14, '17:00'),
      at(14, '08:30').getTime(),
      {},
      false,
    ],
    ['on a Saturday', at(12, '09:00'), friday, {}, false],
    ['on a Sunday', at(13, '09:00'), friday, {}, false],
    ['while it is off', at(14, '09:00'), friday, { enabled: false }, false],
    [
      'with a time that is not whole',
      at(14, '09:00'),
      friday,
      { time: '' },
      false,
    ],
    [
      'on the day the user chose a time that had passed',
      at(14, '15:01'),
      friday,
      { since: at(14, '15:00').getTime() },
      false,
    ],
    [
      'the day after the user chose a time that had passed',
      at(15, '08:30'),
      friday,
      { since: at(14, '15:00').getTime() },
      true,
    ],
  ])('%s', (_, now, lastRun, changes, due) => {
    expect(isBriefDue({ ...brief, ...changes }, lastRun, now)).toBe(due);
  });
});

describe('dueTasks', () => {
  const task = {
    id: 't1',
    prompt: '/follow-ups',
    days: [1, 3],
    time: '10:00',
    since: at(11, '12:00').getTime(),
  };
  const due = (
    now: Date,
    lastRun: number,
    changes: object = {},
    settings: object = {}
  ) =>
    dueTasks(
      {
        ...DEFAULT_AGENT_SETTINGS,
        scheduledTaskList: [{ ...task, ...changes }],
        ...settings,
      },
      { t1: lastRun },
      now
    ).map(({ id }) => id);

  it.each([
    ['before its time', at(14, '09:59'), 0, {}, {}, []],
    ['at its time on one of its days', at(14, '10:00'), 0, {}, {}, ['t1']],
    [
      'later that day when the app opens then',
      at(16, '18:00'),
      0,
      {},
      {},
      ['t1'],
    ],
    [
      'a second time that day',
      at(14, '11:00'),
      at(14, '10:00').getTime(),
      {},
      {},
      [],
    ],
    ['on a day it does not run', at(15, '10:00'), 0, {}, {}, []],
    ['while it is paused', at(14, '10:00'), 0, { paused: true }, {}, []],
    [
      'on the day it was added after its time',
      at(14, '10:30'),
      0,
      { since: at(14, '10:15').getTime() },
      {},
      [],
    ],
    [
      'while its switch is off',
      at(14, '10:00'),
      0,
      {},
      { scheduledTasks: false },
      [],
    ],
  ])('%s', (_, now, lastRun, changes, settings, ids) => {
    expect(due(now, lastRun, changes, settings)).toEqual(ids);
  });

  describe('every N hours', () => {
    const every2 = { time: '09:00', everyHours: 2 };

    it.each([
      [
        'at its next start after a run',
        at(14, '11:30'),
        at(14, '09:00'),
        ['t1'],
      ],
      ['not twice at one start', at(14, '11:30'), at(14, '11:05'), []],
      ['once for the starts missed while closed', at(14, '18:00'), 0, ['t1']],
      [
        'not after the start that ran late',
        at(14, '18:30'),
        at(14, '18:00'),
        [],
      ],
      ['not before its first start', at(14, '08:59'), at(11, '23:00'), []],
      ['not on a day it does not run', at(15, '11:00'), 0, []],
    ])('%s', (_, now, lastRun, ids) => {
      expect(due(now, Number(lastRun), every2)).toEqual(ids);
    });

    it('holds a start inside quiet hours and runs it once when they end', () => {
      const quiet = {
        unattendedLimits: true,
        quietHours: { enabled: true, start: '10:30', end: '11:30' },
      };
      const settings = {
        ...DEFAULT_AGENT_SETTINGS,
        ...quiet,
        scheduledTaskList: [{ ...task, ...every2, everyHours: 1 }],
      };

      expect(unattendedHold(settings, at(14, '11:00'))).toBe('quiet');
      expect(unattendedHold(settings, at(14, '11:31'))).toBeUndefined();
      expect(
        dueTasks(settings, { t1: at(14, '10:00').getTime() }, at(14, '11:31'))
      ).toHaveLength(1);
      expect(
        dueTasks(settings, { t1: at(14, '11:31').getTime() }, at(14, '11:45'))
      ).toHaveLength(0);
    });
  });
});

describe('holds', () => {
  const quietHours = { enabled: true, start: '22:00', end: '07:00' };
  const settings = { ...DEFAULT_AGENT_SETTINGS, quietHours };
  const time = (day: number, clock: string) => at(day, clock).getTime();

  it.each([
    ['last night, also with the app closed', at(14, '23:00'), {}, true],
    ['yesterday outside the quiet hours', at(14, '21:59'), {}, false],
    ['the night before', at(13, '23:00'), {}, false],
    [
      'with the switch off',
      at(14, '23:00'),
      { unattendedLimits: false },
      false,
    ],
    [
      'in quiet hours that ended yesterday',
      at(14, '13:30'),
      { quietHours: { ...quietHours, start: '13:00', end: '14:00' } },
      false,
    ],
  ])('a start %s', (_, start, changes, held) => {
    expect(
      heldStarts({ ...settings, ...changes }, undefined, at(15, '09:00'))(start)
    ).toBe(held);
  });

  it('ends a pause now, and quiet hours at the last check that saw them', () => {
    const from = time(14, '22:00');

    expect(
      nextHold({ reason: 'paused', from }, undefined, time(18, '09:00'), 0)
    ).toEqual({ reason: 'paused', from, until: time(18, '09:00') });
    expect(
      nextHold(
        { reason: 'quiet', from },
        undefined,
        time(18, '09:00'),
        time(14, '23:30')
      )
    ).toEqual({ reason: 'quiet', from, until: time(14, '23:30') });
  });
});

describe('briefProvider', () => {
  const withOn = (...on: string[]) => ({
    ...DEFAULT_AGENT_SETTINGS,
    providers: Object.fromEntries(
      Object.entries(DEFAULT_AGENT_SETTINGS.providers).map(([name, value]) => [
        name,
        { ...value, enabled: on.includes(name) },
      ])
    ) as typeof DEFAULT_AGENT_SETTINGS.providers,
  });

  it('uses the default agent, and never Grok, which does not ask before it acts', () => {
    expect(
      briefProvider({ ...withOn('claude', 'codex'), defaultProvider: 'codex' })
    ).toBe('codex');
    expect(
      briefProvider({ ...withOn('grok', 'codex'), defaultProvider: 'grok' })
    ).toBe('codex');
    expect(
      briefProvider({ ...withOn('grok'), defaultProvider: 'grok' })
    ).toBeUndefined();
  });
});

describe('unattendedHold', () => {
  const quiet = { enabled: true, start: '22:00', end: '07:00' };

  it.each([
    ['nothing set', at(14, '23:00'), {}, undefined],
    ['Pause all', at(14, '12:00'), { pauseUnattended: true }, 'paused'],
    [
      'quiet hours, before midnight',
      at(14, '23:00'),
      { quietHours: quiet },
      'quiet',
    ],
    [
      'quiet hours, after midnight',
      at(15, '06:59'),
      { quietHours: quiet },
      'quiet',
    ],
    [
      'the end of the quiet hours',
      at(15, '07:00'),
      { quietHours: quiet },
      undefined,
    ],
    [
      'before the quiet hours',
      at(14, '21:59'),
      { quietHours: quiet },
      undefined,
    ],
    [
      'quiet hours inside one day',
      at(14, '12:30'),
      { quietHours: { enabled: true, start: '12:00', end: '13:00' } },
      'quiet',
    ],
    [
      'quiet hours that are off',
      at(14, '23:00'),
      { quietHours: { ...quiet, enabled: false } },
      undefined,
    ],
    [
      'a start equal to the end',
      at(14, '22:00'),
      { quietHours: { ...quiet, end: '22:00' } },
      undefined,
    ],
    [
      'the switch off',
      at(14, '23:00'),
      { unattendedLimits: false, pauseUnattended: true, quietHours: quiet },
      undefined,
    ],
  ])('%s', (_, now, settings, hold) => {
    expect(
      unattendedHold({ ...DEFAULT_AGENT_SETTINGS, ...settings }, now)
    ).toBe(hold);
  });
});

describe('isUrgentAnswer', () => {
  it.each([
    ['Bob asks for the release notes.\nURGENT: yes', true],
    ['Bob asks for the release notes.\n\n**URGENT: yes**\n', true],
    ['Nothing new.\nURGENT: no', false],
    ['URGENT: yes\nThe rest can wait.', false],
    ['', false],
  ])('%j is urgent: %s', (text, urgent) => {
    expect(isUrgentAnswer(text)).toBe(urgent);
  });
});
