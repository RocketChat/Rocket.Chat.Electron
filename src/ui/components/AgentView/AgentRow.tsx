import { Box } from '@rocket.chat/fuselage';

import type { AgentEntry } from '../../../agent/common';
import { AgentMarkdown } from './AgentMarkdown';
import { CopyButton } from './CopyButton';

export const AgentRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => (
  <Box
    display='flex'
    flexDirection='column'
    gap={4}
    color='default'
    fontScale='p2'
  >
    <AgentMarkdown text={entry.text} conversationId={conversationId} />
    <Box display='flex'>
      <CopyButton text={entry.text} />
    </Box>
  </Box>
);
