import {
  nextMondayMorning,
  toDateTimeLocal,
  tomorrowMorning,
} from './laterDates';

describe('laterDates', () => {
  it('finds tomorrow and the next Monday at 09:00 local time', () => {
    const tuesday = new Date(2026, 11, 8, 15, 30).getTime();
    const monday = new Date(2026, 11, 14, 8, 0).getTime();
    const sunday = new Date(2026, 11, 13, 22, 0).getTime();

    expect(tomorrowMorning(tuesday)).toBe(new Date(2026, 11, 9, 9).getTime());
    expect(nextMondayMorning(tuesday)).toBe(
      new Date(2026, 11, 14, 9).getTime()
    );
    expect(nextMondayMorning(monday)).toBe(new Date(2026, 11, 21, 9).getTime());
    expect(nextMondayMorning(sunday)).toBe(new Date(2026, 11, 14, 9).getTime());
    expect(tomorrowMorning(new Date(2026, 11, 31, 12).getTime())).toBe(
      new Date(2027, 0, 1, 9).getTime()
    );
  });

  it('writes a time as a datetime-local value', () => {
    expect(toDateTimeLocal(new Date(2026, 0, 5, 7, 4).getTime())).toBe(
      '2026-01-05T07:04'
    );
  });
});
