import { Box, IconButton } from '@rocket.chat/fuselage';
import { clipboard } from 'electron';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { useCopiedFeedback } from '../../windowChrome/useCopiedFeedback';
import { AgentMarkdown } from './AgentMarkdown';

export const AgentRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => {
  const { t } = useTranslation();
  const [hasCopied, acknowledgeCopy] = useCopiedFeedback(t('agent.copied'));

  const copy = () => {
    clipboard.writeText(entry.text);
    acknowledgeCopy();
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={4}
      color='default'
      fontScale='p2'
    >
      <AgentMarkdown text={entry.text} conversationId={conversationId} />
      <Box display='flex'>
        <IconButton
          tiny
          icon={hasCopied ? 'check' : 'copy'}
          title={t('agent.copy')}
          aria-label={t('agent.copy')}
          onClick={copy}
        />
      </Box>
    </Box>
  );
};
