import {
  Box,
  IconButton,
  SidebarItem,
  SidebarItemAvatarWrapper,
  SidebarItemCol,
  SidebarItemContent,
  SidebarItemIcon,
  SidebarItemLink,
  SidebarItemMenu,
  SidebarItemRow,
  SidebarItemTimestamp,
  SidebarItemTitle,
} from '@rocket.chat/fuselage';
import type { MouseEvent, ReactNode } from 'react';
import { useContext } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentActivity,
  AgentConversation,
  AgentStatus,
} from '../../../agent/common';
import { AGENT_PROVIDER_NAMES } from '../../../agent/common';
import { chatListTime } from '../../utils/chatListTime';
import { AgentActivityGlyph } from './AgentActivityGlyph';
import { viewIcon } from './OpenView';
import { AgentAvatar } from './layout/AgentAvatar';
import { Hour12Context } from './useAccountUser';

type ConversationRowProps = {
  conversation: AgentConversation;
  status: AgentStatus | undefined;
  activity: AgentActivity[string]['state'] | undefined;
  isSelected: boolean;
  /** Marks a search result that the list does not show without the search. */
  isArchived?: boolean;
  /** Makes the row the entry of a scheduled task: it shows how many runs it holds, opens and closes them, and has no menu. */
  runs?: { count: number; isOpen: boolean };
  /** The text around a search match, which takes the place of the last answer. */
  match?: ReactNode;
  onSelect: (id: string) => void;
  onMenu: (id: string) => void;
};

/** A conversation as a row of the workspace's room list: the agent, the title and time, then the room and the last answer. */
export const ConversationRow = ({
  conversation: {
    id,
    title,
    agent,
    model,
    place,
    preview,
    pinnedAt,
    scheduledTaskId,
    keptOut,
    updatedAt,
  },
  status,
  activity,
  isSelected,
  isArchived = false,
  runs,
  match,
  onSelect,
  onMenu,
}: ConversationRowProps) => {
  const { t, i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const isWorking = activity === 'working';
  const isWaiting = activity === 'waiting';
  const isUnread = activity === 'unread';
  // An answer that the app closed during, until the user continues or dismisses it.
  const isCut = activity === 'cut';
  const isError = !isWorking && !isWaiting && status === 'error';
  const name = title || t('agent.newConversation');
  const statusText =
    (isWaiting && t('agent.activity.waiting')) ||
    (isWorking && t('agent.activity.working')) ||
    (isCut && t('agent.activity.cut')) ||
    (isError && t('agent.status.error')) ||
    null;
  const subtitle =
    match ||
    (statusText && (
      <Box
        is='span'
        color={
          (isError && 'danger') ||
          ((isWaiting || isCut) && 'status-font-on-warning') ||
          undefined
        }
      >
        {statusText}
      </Box>
    )) ||
    // Conversations can share a title, so the room comes before the answer.
    [place?.label, preview].filter(Boolean).join(': ');
  const runCount = runs && t('agent.taskRuns', { count: runs.count });
  const spokenStatus = statusText ?? (isUnread && t('agent.activity.unread'));
  // The entry of a scheduled task stands for all its runs, and the mark belongs to one.
  const keptOutText = keptOut && !runs && t('agent.conversationMenu.keptOut');

  return (
    <SidebarItem
      is='div'
      selected={isSelected}
      highlighted={isUnread || isWaiting || isCut}
      // The menu key and Shift+F10 open it from the keyboard too.
      onContextMenu={(event: MouseEvent) => {
        event.preventDefault();
        if (!runs) onMenu(id);
      }}
    >
      <SidebarItemAvatarWrapper>
        {/* The shared tooltip shows each line of the title on its own row. */}
        <AgentAvatar
          provider={agent}
          size='x36'
          title={[AGENT_PROVIDER_NAMES[agent], model]
            .filter(Boolean)
            .join('\n')}
        />
      </SidebarItemAvatarWrapper>
      <SidebarItemCol>
        <SidebarItemRow>
          {place && (
            <SidebarItemIcon icon={viewIcon(place.link)} label={place.label} />
          )}
          <SidebarItemTitle>
            <SidebarItemLink
              is='button'
              type='button'
              title={name}
              aria-label={[name, runCount, spokenStatus, keptOutText]
                .filter(Boolean)
                .join(', ')}
              aria-expanded={runs?.isOpen}
              aria-current={isSelected ? 'true' : undefined}
              onClick={() => onSelect(id)}
            >
              {name}
            </SidebarItemLink>
          </SidebarItemTitle>
          <SidebarItemTimestamp
            title={new Date(updatedAt).toLocaleString(i18n.language, {
              hour12,
            })}
          >
            {chatListTime(updatedAt, i18n.language, hour12)}
          </SidebarItemTimestamp>
        </SidebarItemRow>
        <SidebarItemRow>
          <SidebarItemContent>
            {runCount}
            {runCount && subtitle && ' · '}
            {subtitle}
          </SidebarItemContent>
          {scheduledTaskId && (
            <SidebarItemIcon icon='clock' label={t('agent.scheduledMark')} />
          )}
          {keptOutText && (
            <SidebarItemIcon icon='eye-off' label={keptOutText} />
          )}
          {isArchived && (
            <SidebarItemIcon icon='archive' label={t('agent.archived.title')} />
          )}
          {pinnedAt !== null && (
            <SidebarItemIcon
              icon='pin'
              label={t('agent.conversationMenu.pinned')}
            />
          )}
          {(isWorking || isWaiting || isUnread) && (
            <AgentActivityGlyph
              size='x16'
              working={isWorking}
              waiting={isWaiting}
              unread={isUnread}
            />
          )}
          {runs ? (
            <SidebarItemIcon
              icon={runs.isOpen ? 'chevron-down' : 'chevron-right'}
            />
          ) : (
            <SidebarItemMenu>
              <IconButton
                size='mini'
                icon='kebab'
                title={t('agent.conversationMenu.open')}
                aria-label={`${t('agent.conversationMenu.open')}: ${name}`}
                onClick={() => onMenu(id)}
              />
            </SidebarItemMenu>
          )}
        </SidebarItemRow>
      </SidebarItemCol>
    </SidebarItem>
  );
};
