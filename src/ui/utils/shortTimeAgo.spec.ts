import { shortTimeAgo } from './shortTimeAgo';

describe('shortTimeAgo', () => {
  const now = Date.UTC(2026, 10, 29, 12);
  const ago = (ms: number) => shortTimeAgo(now - ms, 'en', now);

  it('uses the largest whole unit, at least one minute', () => {
    expect(ago(10_000)).toBe('1m');
    expect(ago(5 * 60_000)).toBe('5m');
    expect(ago(90 * 60_000)).toBe('1h');
    expect(ago(3 * 86_400_000)).toBe('3d');
    expect(ago(15 * 86_400_000)).toBe('2w');
  });

  it('shows the date after five weeks', () => {
    expect(ago(40 * 86_400_000)).toBe('Oct 20');
  });
});
