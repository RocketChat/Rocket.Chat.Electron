import { MessageBody } from '@rocket.chat/fuselage';

import type { AgentEntry } from '../../../agent/common';
import { AgentMarkdown } from './AgentMarkdown';
import { FIND_TEXT } from './findInLog';

export const AgentRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => (
  <MessageBody {...FIND_TEXT}>
    <AgentMarkdown text={entry.text} conversationId={conversationId} />
  </MessageBody>
);
