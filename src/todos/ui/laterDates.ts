const atNine = (date: Date) => date.setHours(9, 0, 0, 0);

/** Tomorrow at 09:00 local time. */
export const tomorrowMorning = (now = Date.now()) => {
  const date = new Date(now);
  date.setDate(date.getDate() + 1);
  return atNine(date);
};

/** The next Monday at 09:00 local time; on a Monday, the Monday after. */
export const nextMondayMorning = (now = Date.now()) => {
  const date = new Date(now);
  date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));
  return atNine(date);
};

/** The value a `datetime-local` input takes for this time. */
export const toDateTimeLocal = (time: number) => {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
