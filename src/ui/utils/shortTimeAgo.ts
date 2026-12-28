const UNITS: [string, number][] = [
  ['week', 7 * 86_400_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** How long ago, in the short form of a chat list: 5m, 1h, 3d. */
export const shortTimeAgo = (
  time: number,
  language: string,
  now = Date.now()
) => {
  const elapsed = Math.max(0, now - time);
  if (elapsed >= 5 * UNITS[0][1]) {
    return new Date(time).toLocaleDateString(language, {
      month: 'short',
      day: 'numeric',
    });
  }
  const [unit, size] =
    UNITS.find(([, length]) => elapsed >= length) ?? UNITS[UNITS.length - 1];
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    unitDisplay: 'narrow',
  }).format(Math.max(1, Math.floor(elapsed / size)));
};
