import { memo } from 'react';

import type { AgentEntry, AgentProvider } from '../../../agent/common';
import { AboutUserRoomsRow } from './AboutUserRoomsRow';
import { AboutUserRow } from './AboutUserRow';
import { ActionRow } from './ActionRow';
import { AgentRow } from './AgentRow';
import { ErrorRow } from './ErrorRow';
import { PermissionRow } from './PermissionRow';
import { ProposalRow } from './ProposalRow';
import { SavedNoteRow } from './SavedNoteRow';
import { SkillDraftRow } from './SkillDraftRow';
import { SourcesRow } from './SourcesRow';
import { ThoughtRow } from './ThoughtRow';
import { ToolRow } from './ToolRow';
import { UserRow } from './UserRow';
import { permissionRequestId } from './transcript';

type TranscriptRowProps = {
  entry: AgentEntry;
  agent: AgentProvider;
  conversationId: string | null;
  respondingRequests: ReadonlySet<string>;
  onRespondToPermission: (requestId: string, optionId: string | null) => void;
  onRetry?: () => void;
  onChooseModel?: () => void;
};

const TranscriptRowBody = ({
  entry,
  agent,
  conversationId,
  respondingRequests,
  onRespondToPermission,
  onRetry,
  onChooseModel,
}: TranscriptRowProps) => {
  switch (entry.kind) {
    case 'user':
      return <UserRow entry={entry} />;
    case 'agent':
      return <AgentRow entry={entry} conversationId={conversationId} />;
    case 'thought':
      return <ThoughtRow entry={entry} />;
    case 'tool':
      return <ToolRow entry={entry} />;
    case 'error':
      return (
        <ErrorRow
          entry={entry}
          agent={agent}
          onRetry={onRetry}
          onChooseModel={onChooseModel}
        />
      );
    case 'proposal':
      return <ProposalRow entry={entry} conversationId={conversationId} />;
    case 'action':
      return <ActionRow entry={entry} conversationId={conversationId} />;
    case 'aboutUser':
      return <AboutUserRow entry={entry} conversationId={conversationId} />;
    case 'aboutUserRooms':
      return (
        <AboutUserRoomsRow entry={entry} conversationId={conversationId} />
      );
    case 'savedNote':
      return <SavedNoteRow entry={entry} conversationId={conversationId} />;
    case 'skill':
      return <SkillDraftRow entry={entry} conversationId={conversationId} />;
    case 'sources':
      return <SourcesRow entry={entry} />;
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
