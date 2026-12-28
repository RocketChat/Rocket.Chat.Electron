/** Adds a space between the dictated text and a word right before the cursor. */
export const joinAtCursor = (before: string, text: string): string =>
  before.length > 0 && !/\s$/.test(before) && !/^[\s.,!?;:]/.test(text)
    ? ` ${text}`
    : text;
