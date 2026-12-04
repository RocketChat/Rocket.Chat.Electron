import { Box, IconButton } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { AgentMarkdown } from './AgentMarkdown';
import { CopyButton } from './CopyButton';

export const AgentRow = ({
  entry,
  conversationId,
  onReply,
}: {
  entry: AgentEntry;
  conversationId: string | null;
  onReply: (text: string) => void;
}) => {
  const { t } = useTranslation();

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={4}
      color='default'
      fontScale='p2'
    >
      <AgentMarkdown text={entry.text} conversationId={conversationId} />
      <Box display='flex' gap={4}>
        <CopyButton text={entry.text} />
        <IconButton
          size='tiny'
          icon='reply'
          title={t('agent.reply')}
          aria-label={t('agent.reply')}
          onClick={() => onReply(entry.text)}
        />
      </Box>
    </Box>
  );
};
