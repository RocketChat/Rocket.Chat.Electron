import { remember } from './boundedCache';

describe('remember', () => {
  it('keeps the newest 300 entries and drops the oldest', () => {
    const cache = new Map<number, number>();
    for (let key = 0; key < 305; key++) remember(cache, key, key);
    expect(cache.size).toBe(300);
    expect(cache.has(4)).toBe(false);
    expect(cache.has(5)).toBe(true);
  });

  it('counts a stored key again as new', () => {
    const cache = new Map<number, number>();
    for (let key = 0; key < 300; key++) remember(cache, key, key);
    remember(cache, 0, 0);
    remember(cache, 300, 300);
    expect(cache.has(0)).toBe(true);
    expect(cache.has(1)).toBe(false);
  });
});
