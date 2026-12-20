import { fallbackLng, interpolation } from '../common';

// The byte/speed/percentage/duration formatters are not exported directly;
// they are reachable through interpolation.format(value, format, lng).
// Output of Intl formatters is locale-dependent, so assertions target stable
// structural markers (units, signs, magnitude) using the 'en' locale.
const format = (value: unknown, fmt?: string) =>
  interpolation!.format!(value, fmt, 'en');

describe('fallbackLng', () => {
  it('is "en"', () => {
    expect(fallbackLng).toBe('en');
  });
});

describe('interpolation', () => {
  it('disables HTML escaping', () => {
    expect(interpolation!.escapeValue).toBe(false);
  });

  describe('Date values', () => {
    it('formats a valid Date regardless of the requested format', () => {
      const date = new Date(2023, 0, 15);
      const out = format(date, 'byteSize');
      expect(typeof out).toBe('string');
      expect(out).toMatch(/2023/);
    });

    it('falls through to String() for an invalid Date', () => {
      const invalid = new Date('not-a-date');
      const out = format(invalid, 'byteSize');
      // Invalid Date is not handled by the Date branch; passes to formatBytes
      // (NaN bytes) which yields the '???' sentinel.
      expect(out).toBe('???');
    });
  });

  describe('byteSize', () => {
    it.each<[number, RegExp]>([
      // Intl compact/narrow form emits "byte" for the base unit, "kB"/"MB"/... above.
      [512, /byte|B/i],
      [1024, /kB/i],
      [1536, /kB/i],
      [1024 * 1024, /MB/i],
      [1024 * 1024 * 1024, /GB/i],
      [1024 ** 4, /TB/i],
      [1024 ** 5, /PB/i],
    ])('formats %d bytes with a unit matching %s', (bytes, unitRe) => {
      const out = format(bytes, 'byteSize');
      expect(typeof out).toBe('string');
      expect(out).toMatch(unitRe);
    });

    it('clamps orders beyond the largest unit to petabytes', () => {
      const huge = 1024 ** 8;
      expect(format(huge, 'byteSize')).toMatch(/PB/i);
    });

    it('formats 0 bytes using the base unit instead of the ??? sentinel', () => {
      // Math.log(0) === -Infinity, which previously produced an out-of-range
      // order and the '???' sentinel; 0 is now special-cased to the base unit.
      const out = format(0, 'byteSize');
      expect(out).not.toBe('???');
      expect(out).toMatch(/0\s*(byte|B)/i);
    });

    it('returns the ??? sentinel for non-finite input', () => {
      expect(format(NaN, 'byteSize')).toBe('???');
    });

    describe('in English', () => {
      // The byte formats use the default locale of the runtime, so the exact
      // text needs an English one.
      const { NumberFormat } = Intl;
      beforeEach(() => {
        jest
          .spyOn(Intl, 'NumberFormat')
          .mockImplementation(
            (locales, options) => new NumberFormat(locales ?? 'en-US', options)
          );
      });
      afterEach(() => {
        jest.restoreAllMocks();
      });

      it.each<[number, string]>([
        [0, '0 bytes'],
        [1, '1 byte'],
        [300, '300 bytes'],
        [1023, '1,023 bytes'],
      ])('writes %d with the long byte unit, not "byte"', (bytes, text) => {
        expect(format(bytes, 'byteSize')).toBe(text);
      });
    });
  });

  describe('byteSpeed', () => {
    it.each<[number, RegExp]>([
      [512, /byte|B/i],
      [1024, /kB/i],
      [1024 * 1024, /MB/i],
      [1024 * 1024 * 1024, /GB/i],
    ])('formats %d B/s including a per-second unit', (bps, unitRe) => {
      const out = format(bps, 'byteSpeed');
      expect(out).toMatch(unitRe);
      expect(out).toMatch(/\/s|per second/i);
    });

    it('returns the ??? sentinel for non-finite input', () => {
      expect(format(NaN, 'byteSpeed')).toBe('???');
    });
  });

  describe('percentage', () => {
    it.each<[number, RegExp]>([
      [0, /0\s*%/],
      [0.5, /50\s*%/],
      [1, /100\s*%/],
    ])('formats ratio %d as %s', (ratio, expectedRe) => {
      expect(format(ratio, 'percentage')).toMatch(expectedRe);
    });

    it('rounds to whole percent (no fraction digits)', () => {
      const out = format(0.123, 'percentage');
      expect(out).toMatch(/12\s*%/);
      expect(out).not.toMatch(/\./);
    });
  });

  // formatDuration uses RelativeTimeFormat narrow style and picks the unit from
  // the duration in days (week < 30 d, month < 365 d). Narrow 'en' output uses
  // single-letter units (5s, 5m, 5h, 3d, 2w) and 'mo'/'yr'.
  const DAY = 24 * 60 * 60 * 1000;
  describe('duration', () => {
    it('formats sub-minute durations in seconds', () => {
      const out = format(5000, 'duration'); // 5 s
      expect(out).toMatch(/\b5s\b|sec/i);
    });

    it('formats minute-scale durations in minutes', () => {
      const out = format(5 * 60 * 1000, 'duration'); // 5 min
      expect(out).toMatch(/\b5m\b|min/i);
    });

    it('formats hour-scale durations in hours', () => {
      const out = format(5 * 60 * 60 * 1000, 'duration'); // 5 h
      expect(out).toMatch(/\b5h\b|hr|hour/i);
    });

    it('formats day-scale durations in days', () => {
      const out = format(3 * DAY, 'duration'); // 3 days
      expect(out).toMatch(/\b3d\b|day/i);
    });

    it('formats week-scale durations in weeks', () => {
      const out = format(2 * 7 * DAY, 'duration'); // 2 weeks
      expect(out).toMatch(/\b2w\b|wk|week/i);
    });

    it('formats month-scale durations in months', () => {
      const out = format(300 * DAY, 'duration');
      expect(out).toMatch(/\b10\s?mo\b|month/i);
    });

    it('formats durations past 30 days in months, not weeks', () => {
      expect(format(10 * 7 * DAY, 'duration')).toMatch(/\b2\s?mo\b|month/i);
    });

    it('formats a one-year duration as 1 year', () => {
      expect(format(365 * DAY, 'duration')).toMatch(/\b1\s?y(r)?\b|year/i);
    });

    it('rounds to whole units', () => {
      expect(format(37_912, 'duration')).toMatch(/\b38\s?s\b|sec/i);
      expect(format(154_321, 'duration')).toMatch(/\b3\s?m\b|min/i);
      expect(format(154_321, 'duration')).not.toMatch(/\./);
    });

    it('shows at least 1 second for a positive sub-second duration', () => {
      expect(format(300, 'duration')).toMatch(/\b1\s?s(ec)?\b/i);
    });

    it('moves to the next unit when rounding reaches it', () => {
      expect(format(59.6 * 1000, 'duration')).toMatch(/\b1\s?m(in)?\b/i);
      expect(format(59.6 * 60 * 1000, 'duration')).toMatch(/\b1\s?h(r)?\b/i);
      expect(format(6.6 * DAY, 'duration')).toMatch(/\b1\s?w(k)?\b/i);
      expect(format(364 * DAY, 'duration')).toMatch(/\b1\s?y(r)?\b/i);
    });

    it('formats year-scale durations in years', () => {
      // 5000 days falls through all buckets into the year branch
      const out = format(5000 * DAY, 'duration');
      expect(out).toMatch(/\b[\d.]+y\b|yr|year/i);
    });

    it('formats a zero duration as seconds', () => {
      const out = format(0, 'duration');
      expect(out).toMatch(/\b0s\b|sec/i);
    });
  });

  describe('default branch', () => {
    it('stringifies values with no matching format', () => {
      expect(format(42)).toBe('42');
      expect(format('hello', 'unknownFormat')).toBe('hello');
      expect(format(true, 'byteSizeX')).toBe('true');
    });
  });
});
