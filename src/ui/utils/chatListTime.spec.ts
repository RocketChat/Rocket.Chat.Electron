import { chatListTime } from './chatListTime';

describe('chatListTime', () => {
  const now = new Date(2026, 11, 12, 9, 30).getTime();
  const at = (...date: [number, number, number, number, number]) =>
    chatListTime(new Date(...date).getTime(), 'en-US', false, now);

  it('shows the time today, then the day, then the date', () => {
    expect(at(2026, 11, 12, 8, 5)).toBe('8:05');
    expect(at(2026, 11, 11, 23, 59)).toBe('Yesterday');
    expect(at(2026, 11, 10, 12, 0)).toBe('Thursday');
    expect(at(2026, 11, 6, 12, 0)).toBe('Sunday');
    expect(at(2026, 11, 5, 12, 0)).toBe('Dec 5');
    expect(at(2025, 11, 5, 12, 0)).toBe('Dec 5, 2025');
  });

  it('follows the clock that the user chose', () => {
    const time = new Date(2026, 11, 12, 8, 5).getTime();
    expect(chatListTime(time, 'en-US', true, now)).toMatch(/^8:05\sAM$/);
  });
});
