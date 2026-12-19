import { Box } from '@rocket.chat/fuselage';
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
  onEdit,
  editingId = null,
  onCancelEdit,
  onMove,
  onRemove,
  isWorking,
  canQueue,
}: {
  queued: QueuedPrompt[];
  onEdit: (id: string) => void;
  editingId?: string | null;
  onCancelEdit?: () => void;
  onMove?: (id: string, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  isWorking: boolean;
  /** With the queue on, Escape stops the answer, and a hint under the list tells it. */
  canQueue: boolean;
}) => {
  const { t } = useTranslation();
  // One hint line under the composer's queue: when the queue starts, and how to stop the answer.
  const hint = [
    queued.length > 0 && t('agent.queue.startsAfter'),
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
          />
        ))}
      </Box>
      {hintLine}
    </Box>
  );
};
