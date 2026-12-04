import type { AgentEntry } from '../../../agent/common';
import { AgentMarkdown } from './AgentMarkdown';

// shortcut: not inside MessageBody, whose list styles expect the value attribute that marked does not write; move it in once AgentMarkdown numbers its list items.
export const AgentRow = ({
  entry,
  conversationId,
}: {
  entry: AgentEntry;
  conversationId: string | null;
}) => <AgentMarkdown text={entry.text} conversationId={conversationId} />;
