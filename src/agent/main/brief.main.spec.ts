import { DEFAULT_AGENT_SETTINGS } from '../common';
import { briefProvider, isBriefDue } from './brief';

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
