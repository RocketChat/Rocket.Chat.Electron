import {
  Box,
  Icon,
  IconButton,
  Option,
  SelectLegacy,
  Tag,
  TextInput,
} from '@rocket.chat/fuselage';
import type { OptionProps } from '@rocket.chat/fuselage';
import { useDebouncedValue } from '@rocket.chat/fuselage-hooks';
import type { MouseEvent } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type {
  AgentConversation,
  AgentConversationMatch,
  AgentStatus,
} from '../../../agent/common';
import { AGENT_PROVIDER_NAMES } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { DEFAULT_AGENT_LIST_WIDTH } from '../../reducers/agentListWidth';
import { AgentActivityGlyph } from './AgentActivityGlyph';
import { viewIcon } from './OpenView';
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

type ConversationListProps = {
  workspaces: { url: string; title: string }[];
  workspaceUrl: string | null;
  /** Without it, the list stays on its workspace and shows no workspace picker. */
  onSelectWorkspace?: (url: string) => void;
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
  /** The width of the side column, in pixels. */
  width?: number;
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
  width = DEFAULT_AGENT_LIST_WIDTH,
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
  // The answers are searched once typing pauses; each result keeps its term, so a stale one is not shown.
  const debouncedTerm = useDebouncedValue(term, 200);
  const [found, setFound] = useState<{
    term: string;
    matches: AgentConversationMatch[];
  }>({ term: '', matches: [] });
  useEffect(() => {
    if (!workspaceUrl || debouncedTerm.length < 2) return undefined;
    let isCurrent = true;
    invoke('agent/search-conversations', workspaceUrl, debouncedTerm)
      .then(
        (matches) => isCurrent && setFound({ term: debouncedTerm, matches })
      )
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl, debouncedTerm]);
  const snippets = new Map(
    found.term === term && term.length >= 2
      ? found.matches.map(({ conversationId, snippet }) => [
          conversationId,
          snippet,
        ])
      : []
  );
  const shown = term
    ? conversations.filter(
        ({ id, title }) =>
          title.toLowerCase().includes(term) || snippets.has(id)
      )
    : conversations;
  const termPattern = new RegExp(
    `(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
    'i'
  );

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
      borderInlineEndWidth={fill ? 'none' : 'default'}
      borderColor='extra-light'
      style={
        fill
          ? { width: '100%', height: '100%', minHeight: 0 }
          : { width, minWidth: 0, maxWidth: '50%', flexShrink: 0, minHeight: 0 }
      }
    >
      {/* The Select grows to fill a flex column; its own row keeps its height. */}
      {/* The legacy Select's chevron takes the text color around it. */}
      {onSelectWorkspace && (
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
      )}
      <Box display='flex' alignItems='center' gap={4} flexShrink={0}>
        <TextInput
          small
          value={search}
          placeholder={t('agent.search.placeholder')}
          aria-label={t('agent.search.placeholder')}
          endAddon={<Icon name='magnifier' size='x16' />}
          onChange={(event) =>
            setSearch((event.target as HTMLInputElement).value)
          }
        />
        <IconButton
          size='small'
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
                // In a row the field takes the full width of the card, so the whole title stays readable.
                <Box display='flex' paddingBlock={4} paddingInline={4}>
                  <TextInput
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
                  {snippets.has(conversation.id) && (
                    <Box fontScale='c1' color='hint' withTruncatedText>
                      {/* The words that match the search stand out. */}
                      {(snippets.get(conversation.id) ?? '')
                        .split(termPattern)
                        .map((part, index) =>
                          index % 2 ? (
                            <Box
                              is='mark'
                              key={index}
                              fontWeight={700}
                              color='default'
                              style={{ backgroundColor: 'transparent' }}
                            >
                              {part}
                            </Box>
                          ) : (
                            part
                          )
                        )}
                    </Box>
                  )}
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
                    {/* Where the user was when the conversation started, as conversations can share a title. */}
                    {conversation.place && (
                      <Box display='flex' flexShrink={1} minWidth={0}>
                        <Tag
                          icon={
                            <Icon
                              name={viewIcon(conversation.place.link)}
                              size='x12'
                            />
                          }
                          title={conversation.place.label}
                        >
                          {conversation.place.label}
                        </Tag>
                      </Box>
                    )}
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
                      title={[
                        AGENT_PROVIDER_NAMES[conversation.agent],
                        conversation.model,
                      ]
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
