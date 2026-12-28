import type { KeyboardEvent } from 'react';

/** Moves through an open list with the keyboard; true when the key was for the list. */
export const handlePopupKey = <T>(
  { key }: Pick<KeyboardEvent, 'key'>,
  {
    items,
    active,
    onActive,
    onSelect,
  }: {
    items: T[];
    active: number;
    onActive: (index: number) => void;
    onSelect: (item: T) => void;
  }
): boolean => {
  if (active < 0) return false;
  switch (key) {
    case 'ArrowDown':
      onActive((active + 1) % items.length);
      return true;
    case 'ArrowUp':
      onActive((active - 1 + items.length) % items.length);
      return true;
    case 'Enter':
    case 'Tab':
      onSelect(items[active]);
      return true;
    default:
      return false;
  }
};
