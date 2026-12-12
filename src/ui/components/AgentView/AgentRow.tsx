import { MessageBody } from '@rocket.chat/fuselage';

import type { AgentEntry } from '../../../agent/common';
import { AgentMarkdown } from './AgentMarkdown';

export const AgentRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => (
  <MessageBody>
    <AgentMarkdown text={entry.text} conversationId={conversationId} />
  </MessageBody>
);
