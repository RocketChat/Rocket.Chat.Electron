import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import type { AgentPromptInput } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import type { QueuedPrompt } from './QueuedPrompts';

const NONE: QueuedPrompt[] = [];

/**
 * The prompts that the user sends during an answer, by conversation. When an answer ends,
 * the first prompt of its conversation starts. A prompt that fails to start goes back first
 * in the queue, and the next answer that ends tries it again.
 */
export const useQueuedPrompts = (
  selectedId: string | null,
  onError: (conversationId: string, message: string) => void
) => {
  const isOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.queueWhileWorking ?? true
  );
  const activity = useSelector(({ agentActivity }: RootState) => agentActivity);
  const [queued, setQueued] = useState<Record<string, QueuedPrompt[]>>({});

  const change = (
    conversationId: string,
    next: (items: QueuedPrompt[]) => QueuedPrompt[]
  ) =>
    setQueued((current) => ({
      ...current,
      [conversationId]: next(current[conversationId] ?? NONE),
    }));

  const start = useStableCallback(async (conversationId: string) => {
    const next = queued[conversationId]?.[0];
    if (!next) return;
    change(conversationId, (items) => items.filter((item) => item !== next));
    const failure = await invoke('agent/prompt', conversationId, next.input)
      .then((result) => (result.ok ? null : result.error))
      .catch((caught: unknown) =>
        caught instanceof Error ? caught.message : String(caught)
      );
    if (failure === null) return;
    change(conversationId, (items) => [next, ...items]);
    onError(conversationId, failure);
  });

  // An answer ends when its conversation leaves the working and waiting states.
  const answeringIds = Object.entries(activity)
    .filter(([, { state }]) => state === 'working' || state === 'waiting')
    .map(([id]) => id)
    .sort()
    .join();
  const wasAnswering = useRef<string[] | null>(null);
  useEffect(() => {
    const answering = answeringIds.split(',').filter(Boolean);
    const before = wasAnswering.current;
    wasAnswering.current = answering;
    before
      ?.filter((id) => !answering.includes(id))
      .forEach((id) => void start(id));
  }, [answeringIds, start]);

  return {
    /** Whether Send during an answer queues the prompt in the open conversation. */
    canQueue: isOn && !!selectedId,
    shown: (selectedId && queued[selectedId]) || NONE,
    add: (input: AgentPromptInput) => {
      if (selectedId) {
        change(selectedId, (items) => [
          ...items,
          { id: crypto.randomUUID(), input },
        ]);
      }
    },
    remove: (id: string) => {
      if (selectedId) {
        change(selectedId, (items) => items.filter((item) => item.id !== id));
      }
    },
    drop: (conversationId: string) =>
      setQueued(({ [conversationId]: _dropped, ...rest }) => rest),
  };
};
