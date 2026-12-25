import { css } from '@rocket.chat/css-in-js';
import { Box, Button, IconButton } from '@rocket.chat/fuselage';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { QueuedPrompt } from './QueuedPrompts';

/** Whether the text of the node is cut at its end; it follows the node's width. */
const useIsCut = () => {
  const [isCut, setIsCut] = useState(false);
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node) return undefined;
    const measure = () => setIsCut(node.scrollWidth > node.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, isCut] as const;
};

// The place, move and Send now show on row hover or focus, so a narrow row keeps room for its
// text. Hidden, they stay in the Tab order and screen readers still read them.
const rowStyle = css`
  &:not(:hover):not(:focus-within) [data-queue-hover] {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
`;

/**
 * One queued prompt: its place, its text (cut to one line until the user expands it), and the
 * controls to move, edit or remove it. While the composer holds it, the row says so and offers
 * Cancel in place of Edit and the move controls. Send now starts it before the others.
 */
export const QueuedRow = ({
  item: { id, input },
  position,
  count,
  isEditing,
  onEdit,
  onCancelEdit,
  onMove,
  onRemove,
  onSendNow,
  isWorking,
}: {
  item: QueuedPrompt;
  position: number;
  count: number;
  isEditing: boolean;
  onEdit: (id: string) => void;
  onCancelEdit?: () => void;
  onMove?: (id: string, by: -1 | 1) => void;
  onRemove: (id: string) => void;
  onSendNow?: (id: string) => void;
  /** During an answer, Send now stops it first, and its label says so. */
  isWorking: boolean;
}) => {
  const { t } = useTranslation();
  const sendNowLabel = t(
    isWorking ? 'agent.queue.stopAndSendNow' : 'agent.queue.sendNow'
  );
  const [isExpanded, setExpanded] = useState(false);
  const [textRef, isCut] = useIsCut();
  const toggle = () => setExpanded(!isExpanded);
  const expandLabel = t(
    isExpanded ? 'agent.queue.collapse' : 'agent.queue.expand'
  );
  return (
    <Box
      role='listitem'
      className={rowStyle}
      position='relative'
      display='flex'
      alignItems='flex-start'
      gap={4}
      paddingInlineStart={8}
      borderInlineStartWidth='medium'
      borderColor='light'
      fontScale='p2'
    >
      <Box
        color='hint'
        flexShrink={0}
        marginInlineEnd={4}
        data-queue-hover={(!isEditing && !isExpanded) || undefined}
      >
        {t('agent.queue.position', { position, count })}
      </Box>
      {isEditing ? (
        <Box flexGrow={1} minWidth={0} color='hint' withTruncatedText>
          {t('agent.queue.editing')}
        </Box>
      ) : (
        <Box
          ref={textRef}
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
      )}
      {/* One line hides the line breaks of a longer prompt even when its words fit. */}
      {!isEditing && (isCut || isExpanded || input.text.includes('\n')) && (
        <IconButton
          size='tiny'
          icon={isExpanded ? 'chevron-up' : 'chevron-down'}
          title={expandLabel}
          aria-label={expandLabel}
          onClick={toggle}
        />
      )}
      {!isEditing && (
        <Box display='flex' gap={4} data-queue-hover>
          {onMove && position > 1 && (
            <IconButton
              size='tiny'
              icon='arrow-up'
              title={t('agent.queue.moveUp')}
              aria-label={t('agent.queue.moveUp')}
              onClick={() => onMove(id, -1)}
            />
          )}
          {onMove && position < count && (
            <IconButton
              size='tiny'
              icon='arrow-down'
              title={t('agent.queue.moveDown')}
              aria-label={t('agent.queue.moveDown')}
              onClick={() => onMove(id, 1)}
            />
          )}
          {onSendNow && (
            <IconButton
              size='tiny'
              icon='lightning'
              title={sendNowLabel}
              aria-label={sendNowLabel}
              onClick={() => onSendNow(id)}
            />
          )}
        </Box>
      )}
      {isEditing ? (
        <Button size='small' variant='secondary' onClick={onCancelEdit}>
          {t('agent.queue.cancelEdit')}
        </Button>
      ) : (
        <IconButton
          size='tiny'
          icon='edit'
          title={t('agent.queue.edit')}
          aria-label={t('agent.queue.edit')}
          onClick={() => onEdit(id)}
        />
      )}
      <IconButton
        size='tiny'
        icon='cross'
        title={t('agent.queue.remove')}
        aria-label={t('agent.queue.remove')}
        onClick={() => onRemove(id)}
      />
    </Box>
  );
};
