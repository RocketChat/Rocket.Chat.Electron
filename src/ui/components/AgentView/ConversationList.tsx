import {
  Box,
  Icon,
  IconButton,
  Option,
  SelectLegacy,
  TextInput,
} from '@rocket.chat/fuselage';
import type { OptionProps } from '@rocket.chat/fuselage';
import type { MouseEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentConversation, AgentStatus } from '../../../agent/common';
import type { RootState } from '../../../store/rootReducer';
import { AgentActivityGlyph } from './AgentActivityGlyph';
import { WorkspaceIcon } from './WorkspaceIcon';
import { ACTIVITY_BLUE, ActivityDot, ConversationCard } from './styles';

const UNITS: [string, number][] = [
  ['week', 7 * 86_400_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/** How long ago, in the short form of a chat list: 5m, 1h, 3d. */
export const shortTimeAgo = (
  time: number,
  language: string,
  now = Date.now()
) => {
  const elapsed = Math.max(0, now - time);
  if (elapsed >= 5 * UNITS[0][1]) {
    return new Date(time).toLocaleDateString(language, {
      month: 'short',
      day: 'numeric',
    });
  }
  const [unit, size] =
    UNITS.find(([, length]) => elapsed >= length) ?? UNITS[UNITS.length - 1];
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    unitDisplay: 'narrow',
  }).format(Math.max(1, Math.floor(elapsed / size)));
};

// The agent's command name, as a person reads it.
const agentName = (agent: string) =>
  agent.charAt(0).toUpperCase() + agent.slice(1);

type ConversationListProps = {
  workspaces: { url: string; title: string }[];
  workspaceUrl: string | null;
  onSelectWorkspace: (url: string) => void;
  conversations: AgentConversation[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Opens the conversation's menu, where it can be renamed, pinned or deleted. */
  onMenu: (id: string) => void;
  /** The conversation whose title the user edits in place, or null. */
  renamingId: string | null;
  onRename: (id: string, title: string) => void;
  onCancelRename: () => void;
  onNew: () => void;
  statuses: Record<string, { status: AgentStatus }>;
  /** Takes the whole width of its container instead of a side column. */
  fill?: boolean;
};

export const ConversationList = ({
  workspaces,
  workspaceUrl,
  onSelectWorkspace,
  conversations,
  selectedId,
  onSelect,
  onMenu,
  renamingId,
  onRename,
  onCancelRename,
  onNew,
  statuses,
  fill = false,
}: ConversationListProps) => {
  const { t, i18n } = useTranslation();
  const activity = useSelector(({ agentActivity }: RootState) => agentActivity);
  const unreadWorkspaces = new Set(
    Object.values(activity).flatMap(({ workspaceUrl, state }) =>
      state === 'unread' ? [workspaceUrl] : []
    )
  );
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const shown = term
    ? conversations.filter(({ title }) => title.toLowerCase().includes(term))
    : conversations;

  // The legacy Select is the one that renders custom options; the value of each is the workspace URL.
  const renderWorkspaceOption = (props: OptionProps) => (
    <Option
      {...props}
      avatar={
        <Box is='span' position='relative' display='flex'>
          <WorkspaceIcon url={String(props.value)} />
          {unreadWorkspaces.has(String(props.value)) && (
            <ActivityDot size={8} />
          )}
        </Box>
      }
    />
  );

  // A dot after the name tells that another workspace has an unread answer.
  const renderSelectedWorkspace = ({
    value,
    label,
  }: {
    value: string;
    label: string;
  }) => (
    <Box
      is='span'
      display='flex'
      alignItems='center'
      flexGrow={1}
      gap={8}
      marginInline={4}
      minWidth={0}
      fontScale='p2'
      color='default'
    >
      <WorkspaceIcon url={value} />
      <Box is='span' withTruncatedText>
        {label}
      </Box>
      {[...unreadWorkspaces].some((url) => url !== value) && (
        <Box
          is='span'
          flexShrink={0}
          width={8}
          height={8}
          borderRadius='full'
          style={{ backgroundColor: ACTIVITY_BLUE }}
        />
      )}
    </Box>
  );

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      padding={12}
      borderInlineEndWidth={fill ? 0 : 1}
      borderColor='extra-light'
      style={
        fill
          ? { width: '100%', height: '100%', minHeight: 0 }
          : { width: 240, minWidth: 240, minHeight: 0 }
      }
    >
      {/* The Select grows to fill a flex column; its own row keeps its height. */}
      {/* The legacy Select's chevron takes the text color around it. */}
      <Box display='flex' flexShrink={0} color='default'>
        <SelectLegacy
          // It keeps its own value; a new key follows a change from outside, such as a hand-off.
          key={workspaceUrl}
          aria-label={t('agent.workspace')}
          options={workspaces.map(({ url, title }) => [url, title])}
          value={workspaceUrl ?? undefined}
          onChange={onSelectWorkspace}
          renderItem={renderWorkspaceOption}
          renderSelected={renderSelectedWorkspace}
        />
      </Box>
      <Box display='flex' alignItems='center' gap={4} flexShrink={0}>
        <TextInput
          small
          value={search}
          placeholder={t('agent.search.placeholder')}
          aria-label={t('agent.search.placeholder')}
          addon={<Icon name='magnifier' size='x16' />}
          onChange={(event) =>
            setSearch((event.target as HTMLInputElement).value)
          }
        />
        <IconButton
          small
          icon='edit-rounded'
          title={t('agent.newConversation')}
          aria-label={t('agent.newConversation')}
          onClick={onNew}
        />
      </Box>
      <Box
        is='ul'
        aria-label={t('agent.conversations')}
        display='flex'
        flexDirection='column'
        gap={4}
        margin={0}
        padding={0}
        style={{ listStyle: 'none', overflowY: 'auto', minHeight: 0 }}
      >
        {shown.length === 0 && (
          <Box is='li' fontScale='c1' color='hint' paddingBlock={8}>
            {t(term ? 'agent.search.none' : 'agent.noConversations')}
          </Box>
        )}
        {shown.map((conversation) => {
          const isSelected = conversation.id === selectedId;
          const status = statuses[conversation.id]?.status;
          const isWorking = activity[conversation.id]?.state === 'working';
          const isWaiting = activity[conversation.id]?.state === 'waiting';
          const isUnread = activity[conversation.id]?.state === 'unread';
          const isError = !isWorking && !isWaiting && status === 'error';
          const statusText =
            (isWaiting && t('agent.activity.waiting')) ||
            (isWorking && t('agent.activity.working')) ||
            (isError && t('agent.status.error')) ||
            (isUnread && t('agent.activity.unread')) ||
            null;
          return (
            <ConversationCard key={conversation.id} data-selected={isSelected}>
              {conversation.id === renamingId ? (
                <Box paddingBlock={4} paddingInline={4}>
                  <TextInput
                    small
                    autoFocus
                    defaultValue={conversation.title}
                    maxLength={60}
                    aria-label={t('agent.conversationMenu.rename')}
                    onFocus={(event) =>
                      (event.currentTarget as HTMLInputElement).select()
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        onRename(
                          conversation.id,
                          (event.currentTarget as HTMLInputElement).value
                        );
                      }
                      if (event.key === 'Escape') {
                        event.stopPropagation();
                        onCancelRename();
                      }
                    }}
                    onBlur={onCancelRename}
                  />
                </Box>
              ) : (
                <Box
                  is='button'
                  type='button'
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => onSelect(conversation.id)}
                  // The menu key and Shift+F10 open it from the keyboard too.
                  onContextMenu={(event: MouseEvent) => {
                    event.preventDefault();
                    onMenu(conversation.id);
                  }}
                  display='flex'
                  flexDirection='column'
                  gap={2}
                  width='full'
                  paddingBlock={8}
                  paddingInline={10}
                  color='default'
                  style={{
                    border: 0,
                    background: 'none',
                    textAlign: 'start',
                    cursor: 'pointer',
                  }}
                >
                  <Box display='flex' alignItems='center' gap={4} minWidth={0}>
                    <Box
                      fontScale='p2b'
                      flexGrow={1}
                      withTruncatedText
                      title={conversation.title || undefined}
                    >
                      {conversation.title || t('agent.newConversation')}
                    </Box>
                    {conversation.pinnedAt !== null && (
                      <Box
                        is='span'
                        display='flex'
                        flexShrink={0}
                        color='hint'
                        title={t('agent.conversationMenu.pinned')}
                      >
                        <Icon name='pin' size='x16' />
                      </Box>
                    )}
                  </Box>
                  <Box
                    display='flex'
                    alignItems='center'
                    gap={8}
                    minWidth={0}
                    fontScale='c1'
                    color='hint'
                  >
                    <Box
                      is='span'
                      flexShrink={0}
                      title={new Date(conversation.updatedAt).toLocaleString(
                        i18n.language
                      )}
                    >
                      {shortTimeAgo(conversation.updatedAt, i18n.language)}
                    </Box>
                    <Box
                      is='span'
                      display='flex'
                      alignItems='center'
                      gap={4}
                      flexGrow={1}
                      minWidth={0}
                      color={
                        (isError && 'danger') ||
                        (isWaiting && 'status-font-on-warning') ||
                        (isUnread && 'info') ||
                        'hint'
                      }
                    >
                      {isError && <Icon name='warning' size='x16' />}
                      {statusText && (
                        <Box is='span' withTruncatedText>
                          {statusText}
                        </Box>
                      )}
                    </Box>
                    {/* The shared tooltip shows each line of the title on its own row. */}
                    <Box
                      is='span'
                      display='flex'
                      flexShrink={0}
                      color='hint'
                      title={[agentName(conversation.agent), conversation.model]
                        .filter(Boolean)
                        .join('\n')}
                    >
                      <AgentActivityGlyph
                        size='x16'
                        working={isWorking}
                        waiting={isWaiting}
                        unread={isUnread}
                      />
                    </Box>
                  </Box>
                </Box>
              )}
            </ConversationCard>
          );
        })}
      </Box>
    </Box>
  );
};
