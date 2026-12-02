import { memo } from 'react';

import type { AgentEntry } from '../../../agent/common';
import { AgentRow } from './AgentRow';
import { ErrorRow } from './ErrorRow';
import { PermissionRow } from './PermissionRow';
import { ThoughtRow } from './ThoughtRow';
import { ToolRow } from './ToolRow';
import { UserRow } from './UserRow';
import { permissionRequestId } from './transcript';

type TranscriptRowProps = {
  entry: AgentEntry;
  conversationId: string | null;
  respondingRequests: ReadonlySet<string>;
  onRespondToPermission: (requestId: string, optionId: string | null) => void;
  onReply: (text: string) => void;
};

const TranscriptRowBody = ({
  entry,
  conversationId,
  respondingRequests,
  onRespondToPermission,
  onReply,
}: TranscriptRowProps) => {
  switch (entry.kind) {
    case 'user':
      return <UserRow entry={entry} />;
    case 'agent':
      return (
        <AgentRow
          entry={entry}
          conversationId={conversationId}
          onReply={onReply}
        />
      );
    case 'thought':
      return <ThoughtRow entry={entry} />;
    case 'tool':
      return <ToolRow entry={entry} />;
    case 'error':
      return <ErrorRow entry={entry} />;
    case 'permission':
      return (
        <PermissionRow
          entry={entry}
          isResponding={respondingRequests.has(
            permissionRequestId(entry.ref) ?? ''
          )}
          onRespond={onRespondToPermission}
        />
      );
    default:
      return null;
  }
};

// The view re-renders each second for the turn timer; a row re-renders only when its props change.
export const TranscriptRow = memo(TranscriptRowBody);
