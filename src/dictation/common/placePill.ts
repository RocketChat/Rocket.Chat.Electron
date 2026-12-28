type Rect = { top: number; bottom: number; left: number; width: number };
type Size = { width: number; height: number };

const GAP = 8;

/** Places the status pill centered 8px above the field, or below it when the top has no room, always inside the viewport. */
export const placePill = (
  field: Rect,
  pill: Size,
  viewport: Size
): { top: number; left: number } => {
  const above = field.top - GAP - pill.height;
  const top =
    above >= GAP
      ? above
      : Math.min(field.bottom + GAP, viewport.height - pill.height - GAP);
  const centered = field.left + field.width / 2 - pill.width / 2;
  const left = Math.max(
    GAP,
    Math.min(centered, viewport.width - pill.width - GAP)
  );
  return { top, left };
};
