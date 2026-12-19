import { Box, IconButton } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentPromptInput } from '../../../agent/common';

/** A prompt the user sent during an answer; it starts when the answer ends. */
export type QueuedPrompt = { id: string; input: AgentPromptInput };

/**
 * The prompts that wait for the answer to end, in the order they start. The user can read
 * each one in full, take it back into the composer to change it, or remove it.
 */
export const QueuedPrompts = ({
  queued,
  onEdit,
  onRemove,
  isWorking,
  canQueue,
}: {
  queued: QueuedPrompt[];
  onEdit: (id: string) => void;
  onRemove: (id: string) => void;
  isWorking: boolean;
  /** With the queue on, Escape stops the answer, and a hint under the list tells it. */
  canQueue: boolean;
}) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<string | null>(null);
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
        {queued.map(({ id, input }, index) => {
          const isExpanded = expanded === id;
          const toggle = () => setExpanded(isExpanded ? null : id);
          return (
            <Box
              role='listitem'
              key={id}
              display='flex'
              alignItems='flex-start'
              gap={8}
              paddingInlineStart={8}
              borderInlineStartWidth='medium'
              borderColor='light'
              fontScale='p2'
            >
              <Box color='hint' flexShrink={0}>
                {t('agent.queue.position', {
                  position: index + 1,
                  count: queued.length,
                })}
              </Box>
              <Box
                flexGrow={1}
                minWidth={0}
                role='button'
                tabIndex={0}
                aria-expanded={isExpanded}
                title={isExpanded ? undefined : input.text}
                withTruncatedText={!isExpanded}
                style={{
                  cursor: 'pointer',
                  whiteSpace: isExpanded ? 'pre-wrap' : undefined,
                }}
                onClick={toggle}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' && event.key !== ' ') return;
                  event.preventDefault();
                  toggle();
                }}
              >
                {input.text || input.links[0] || t('agent.attach')}
              </Box>
              <IconButton
                size='tiny'
                icon='edit'
                title={t('agent.queue.edit')}
                aria-label={t('agent.queue.edit')}
                onClick={() => onEdit(id)}
              />
              <IconButton
                size='tiny'
                icon='cross'
                title={t('agent.queue.remove')}
                aria-label={t('agent.queue.remove')}
                onClick={() => onRemove(id)}
              />
            </Box>
          );
        })}
      </Box>
      {hintLine}
    </Box>
  );
};
