/** The day and the time of a scheduled message, as the user reads them. */
export const scheduledTime = (
  ms: number,
  language: string,
  hour12: boolean | undefined
) =>
  new Date(ms).toLocaleString(language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12,
  });
