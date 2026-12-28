import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import type { RootState } from '../../../store/rootReducer';

const UNDO_SEND_MS = 5000;

/**
 * Holds a send for 5 s, so the user can undo it, when the "Undo send" switch is on.
 * A card that leaves the screen during that time still sends: the user chose to send.
 */
export const useUndoableSend = (send: (text: string) => void) => {
  const isOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.undoSend ?? true
  );
  const pendingText = useRef<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const flush = useStableCallback(() => {
    const text = pendingText.current;
    if (text === null) return;
    pendingText.current = null;
    setIsPending(false);
    send(text);
  });

  useEffect(() => {
    if (!isPending) return undefined;
    const timer = setTimeout(flush, UNDO_SEND_MS);
    return () => clearTimeout(timer);
  }, [isPending, flush]);

  useEffect(() => flush, [flush]);

  const start = (text: string) => {
    if (!isOn) {
      send(text);
      return;
    }
    // A second Send during the undo time keeps the first text: the user sees that one pending.
    if (pendingText.current !== null) return;
    pendingText.current = text;
    setIsPending(true);
  };

  const undo = () => {
    pendingText.current = null;
    setIsPending(false);
  };

  return { isPending, start, undo };
};
