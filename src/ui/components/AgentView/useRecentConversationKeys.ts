import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { KeyboardEvent } from 'react';
import { useEffect, useRef, useState } from 'react';

type RecentConversationKeysOptions = {
  /** What the keys can open, the last updated first; it follows what this view opened. */
  conversationIds: string[];
  selectedId: string | null;
  onOpen: (id: string) => void;
};

/**
 * Ctrl+Tab and Ctrl+Shift+Tab step through the conversations, the last opened first.
 * The order stays the same until the user releases Ctrl.
 */
export const useRecentConversationKeys = ({
  conversationIds,
  selectedId,
  onOpen,
}: RecentConversationKeysOptions) => {
  const recent = useRef<string[]>([]);
  const steppedTo = useRef<string | null>(null);
  const [isStepping, setIsStepping] = useState(false);

  const settle = useStableCallback(() => {
    steppedTo.current = null;
    setIsStepping(false);
    if (selectedId) {
      recent.current = [...new Set([selectedId, ...recent.current])];
    }
  });

  useEffect(() => {
    if (!selectedId || selectedId !== steppedTo.current) settle();
  }, [selectedId, settle]);

  useEffect(() => {
    if (!isStepping) return undefined;
    const handleKeyUp = ({ key }: globalThis.KeyboardEvent) => {
      if (key === 'Control') settle();
    };
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', settle);
    return () => {
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', settle);
    };
  }, [isStepping, settle]);

  /** Returns whether the key was for this shortcut. */
  const handleKeyDown = (event: KeyboardEvent<HTMLElement>): boolean => {
    if (
      event.key !== 'Tab' ||
      !event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      // A dialog or a menu of the agent is outside its box and keeps its keys.
      !event.currentTarget.contains(event.target as Node)
    ) {
      return false;
    }
    // Also keeps the key from the menu shortcut that selects the next workspace.
    event.preventDefault();
    event.stopPropagation();
    const order = [...new Set([...recent.current, ...conversationIds])].filter(
      (id) => conversationIds.includes(id)
    );
    const index = selectedId ? order.indexOf(selectedId) : -1;
    const next = event.shiftKey
      ? order[(Math.max(index, 0) - 1 + order.length) % order.length]
      : order[(index + 1) % order.length];
    if (next && next !== selectedId) {
      steppedTo.current = next;
      setIsStepping(true);
      onOpen(next);
    }
    return true;
  };

  return { handleKeyDown, isStepping };
};
