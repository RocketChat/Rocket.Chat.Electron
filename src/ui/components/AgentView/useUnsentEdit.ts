import { useReducer } from 'react';

// A card unmounts when the user opens another conversation; the edit waits here.
const edits = new Map<string, string>();

/**
 * The text of a card that the user can change: their unsent edit, else the stored text.
 * `dropEdit` takes the text that went out, so a change made meanwhile stays.
 */
export const useUnsentEdit = (
  conversationId: string | null,
  ref: string | null,
  storedText: string
) => {
  const [, render] = useReducer((count: number) => count + 1, 0);
  const key = `${conversationId}:${ref}`;
  return {
    text: edits.get(key) ?? storedText,
    setText: (text: string) => {
      edits.set(key, text);
      render();
    },
    dropEdit: (usedText: string) => {
      if (edits.get(key) === usedText) edits.delete(key);
      render();
    },
  };
};
