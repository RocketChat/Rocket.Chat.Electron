const DAY_MS = 86_400_000;

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);

/** A time of day as the workspace writes it: 9:38 on a 24-hour clock, or as the language does. */
export const clockTime = (time: number, language: string, hour12?: boolean) => {
  const date = new Date(time);
  return hour12 === false
    ? `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
    : date.toLocaleTimeString(language, {
        hour: 'numeric',
        minute: '2-digit',
        hour12,
      });
};

/** When a chat was last active, as the workspace's room list shows it: 15:43, Yesterday, Thursday, Dec 8. */
export const chatListTime = (
  time: number,
  language: string,
  hour12?: boolean,
  now = Date.now()
) => {
  const date = new Date(time);
  // Rounded, as a day with a clock change has 23 or 25 hours.
  const days = Math.round((startOfDay(now) - startOfDay(time)) / DAY_MS);
  if (days <= 0) return clockTime(time, language, hour12);
  if (days === 1) {
    const yesterday = new Intl.RelativeTimeFormat(language, {
      numeric: 'auto',
    }).format(-1, 'day');
    return yesterday.charAt(0).toLocaleUpperCase(language) + yesterday.slice(1);
  }
  if (days < 7) return date.toLocaleDateString(language, { weekday: 'long' });
  return date.toLocaleDateString(language, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== new Date(now).getFullYear() && {
      year: 'numeric',
    }),
  });
};
