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
 * in the queue, and the next answer that ends tries it again. A prompt that the user edits in
 * the composer keeps its place and does not start until the edit ends. A stop pauses the queue
 * of its conversation: nothing starts until the user resumes it or sends again. Send now on a
 * prompt stops the answer and starts that prompt next; the others keep their place.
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
  const [editing, setEditing] = useState<string | null>(null);
  const [paused, setPaused] = useState<Record<string, true>>({});
  // The prompt that starts when the stopped answer ends, by conversation, even in a paused queue.
  const [startsNext, setStartsNext] = useState<Record<string, string>>({});
  // The composer edits a prompt of the open conversation only.
  useEffect(() => setEditing(null), [selectedId]);

  const change = (
    conversationId: string,
    next: (items: QueuedPrompt[]) => QueuedPrompt[]
  ) =>
    setQueued((current) => ({
      ...current,
      [conversationId]: next(current[conversationId] ?? NONE),
    }));

  const start = useStableCallback(
    async (conversationId: string, promptId?: string) => {
      const next = queued[conversationId]?.find(({ id }) =>
        promptId ? id === promptId : id !== editing
      );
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
    }
  );

  const setPausedIn = (conversationId: string, isPaused: boolean) =>
    setPaused(({ [conversationId]: _was, ...rest }) =>
      isPaused ? { ...rest, [conversationId]: true } : rest
    );

  const onAnswerEnd = useStableCallback((conversationId: string) => {
    const promptId = startsNext[conversationId];
    if (promptId) {
      setStartsNext(({ [conversationId]: _started, ...rest }) => rest);
    }
    // A prompt removed after Send now leaves the queue to go on as usual.
    if (promptId && queued[conversationId]?.some(({ id }) => id === promptId)) {
      void start(conversationId, promptId);
    } else if (!paused[conversationId]) void start(conversationId);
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
    before?.filter((id) => !answering.includes(id)).forEach(onAnswerEnd);
  }, [answeringIds, onAnswerEnd]);
  const isAnswering = (conversationId: string) =>
    answeringIds.split(',').includes(conversationId);
  const shown = (selectedId && queued[selectedId]) || NONE;

  return {
    /** Whether Send during an answer queues the prompt in the open conversation. */
    canQueue: isOn && !!selectedId,
    shown,
    /** Whether a stop holds the queue of the open conversation. */
    isPaused: !!selectedId && !!paused[selectedId] && shown.length > 0,
    /** Holds the queue of the open conversation; call it before the answer stops. */
    pause: () => {
      if (isOn && selectedId && shown.length > 0) setPausedIn(selectedId, true);
    },
    /** Ends the pause and starts nothing; the queue goes on when the next answer ends. */
    unpause: () => {
      if (selectedId) setPausedIn(selectedId, false);
    },
    /** Ends the pause; the first queued prompt starts now when no answer runs. */
    resume: () => {
      if (!selectedId) return;
      setPausedIn(selectedId, false);
      if (!isAnswering(selectedId)) void start(selectedId);
    },
    /** Starts the queued prompt now; a running answer stops first. The pause does not change. */
    sendNow: (id: string) => {
      if (!selectedId) return;
      // An empty queue has nothing to hold.
      if (shown.every((item) => item.id === id)) {
        setPausedIn(selectedId, false);
      }
      if (!isAnswering(selectedId)) {
        void start(selectedId, id);
        return;
      }
      const conversationId = selectedId;
      setStartsNext((current) => ({ ...current, [conversationId]: id }));
      const sentNow = shown.find((item) => item.id === id)?.input.text;
      invoke('agent/cancel', conversationId, sentNow).catch((caught: unknown) =>
        onError(
          conversationId,
          caught instanceof Error ? caught.message : String(caught)
        )
      );
    },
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
        // An empty queue has nothing to hold.
        if (shown.every((item) => item.id === id)) {
          setPausedIn(selectedId, false);
        }
      }
      setEditing((current) => (current === id ? null : current));
    },
    /** The queued prompt that the composer holds now, if any. */
    editing,
    setEditing,
    /** Puts the edited text in place of the queued prompt, at the same position. */
    replace: (id: string, input: AgentPromptInput) => {
      if (selectedId) {
        change(selectedId, (items) =>
          items.map((item) => (item.id === id ? { id, input } : item))
        );
      }
    },
    /** Moves a queued prompt one place earlier (-1) or later (1). */
    move: (id: string, by: -1 | 1) => {
      if (!selectedId) return;
      change(selectedId, (items) => {
        const from = items.findIndex((item) => item.id === id);
        const to = from + by;
        if (from < 0 || to < 0 || to >= items.length) return items;
        const next = [...items];
        [next[from], next[to]] = [next[to], next[from]];
        return next;
      });
    },
    drop: (conversationId: string) => {
      setQueued(({ [conversationId]: _dropped, ...rest }) => rest);
      setPausedIn(conversationId, false);
      setStartsNext(({ [conversationId]: _dropped, ...rest }) => rest);
    },
  };
};
