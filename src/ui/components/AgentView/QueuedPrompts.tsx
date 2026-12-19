import { Box, IconButton } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentPromptInput } from '../../../agent/common';

/** A prompt the user sent during an answer; it starts when the answer ends. */
export type QueuedPrompt = { id: string; input: AgentPromptInput };

/** The prompts that wait for the answer to end, each with a button that removes it. */
export const QueuedPrompts = ({
  queued,
  onRemove,
}: {
  queued: QueuedPrompt[];
  onRemove: (id: string) => void;
}) => {
  const { t } = useTranslation();
  if (queued.length === 0) return null;
  return (
    <Box
      role='list'
      display='flex'
      flexDirection='column'
      gap={4}
      aria-label={t('agent.queue.title')}
    >
      {queued.map(({ id, input }) => (
        <Box
          role='listitem'
          key={id}
          display='flex'
          alignItems='center'
          gap={8}
          paddingInlineStart={8}
          borderInlineStartWidth='medium'
          borderColor='light'
          fontScale='p2'
        >
          <Box color='hint' flexShrink={0}>
            {t('agent.queue.label')}
          </Box>
          <Box flexGrow={1} withTruncatedText title={input.text}>
            {input.text || input.links[0] || t('agent.attach')}
          </Box>
          <IconButton
            size='tiny'
            icon='cross'
            title={t('agent.queue.remove')}
            aria-label={t('agent.queue.remove')}
            onClick={() => onRemove(id)}
          />
        </Box>
      ))}
    </Box>
  );
};
