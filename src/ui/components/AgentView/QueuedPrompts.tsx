import { Box, Button } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentPromptInput } from '../../../agent/common';
import { QueuedRow } from './QueuedRow';

/** A prompt the user sent during an answer; it starts when the answer ends. */
export type QueuedPrompt = { id: string; input: AgentPromptInput };

/**
 * The prompts that wait for the answer to end, in the order they start. The user can read
 * each one in full, change it in the composer, move it, or remove it.
 */
export const QueuedPrompts = ({
  queued,
  isPaused = false,
  onResume,
  onEdit,
  editingId = null,
  onCancelEdit,
  onMove,
  onRemove,
  onSendNow,
  isWorking,
  canQueue,
}: {
  queued: QueuedPrompt[];
  /** A stop holds the queue: nothing starts until Resume queue or the next Send. */
  isPaused?: boolean;
  onResume?: () => void;
  onEdit: (id: string) => void;
  editingId?: string | null;
  onCancelEdit?: () => void;
  onMove?: (id: string, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  /** Starts a queued prompt now; a running answer stops first. */
  onSendNow?: (id: string) => void;
  isWorking: boolean;
  /** With the queue on, Escape stops the answer, and a hint under the list tells it. */
  canQueue: boolean;
}) => {
  const { t } = useTranslation();
  // One hint line under the composer's queue: when the queue starts, and how to stop the answer.
  const hint = [
    queued.length > 0 &&
      t(isPaused ? 'agent.queue.pausedHint' : 'agent.queue.startsAfter'),
    isWorking && canQueue && t('agent.queue.escHint'),
  ]
    .filter(Boolean)
    .join(' · ');
  const hintLine = hint && (
    <Box color='hint' fontScale='c1' paddingInlineStart={8}>
      {hint}
    </Box>
  );
  if (queued.length === 0) return hintLine || null;
  return (
    <Box display='flex' flexDirection='column' gap={4}>
      {isPaused && (
        <Box
          display='flex'
          alignItems='center'
          justifyContent='space-between'
          gap={8}
          paddingInlineStart={8}
        >
          <Box fontScale='p2b' color='default'>
            {t('agent.queue.paused')}
          </Box>
          <Button size='small' variant='secondary' onClick={onResume}>
            {t('agent.queue.resume')}
          </Button>
        </Box>
      )}
      <Box
        role='list'
        display='flex'
        flexDirection='column'
        gap={4}
        aria-label={t('agent.queue.title')}
      >
        {queued.map((item, index) => (
          <QueuedRow
            key={item.id}
            item={item}
            position={index + 1}
            count={queued.length}
            isEditing={editingId === item.id}
            onEdit={onEdit}
            onCancelEdit={onCancelEdit}
            onMove={onMove}
            onRemove={onRemove}
            onSendNow={onSendNow}
            isWorking={isWorking}
          />
        ))}
      </Box>
      {hintLine}
    </Box>
  );
};
