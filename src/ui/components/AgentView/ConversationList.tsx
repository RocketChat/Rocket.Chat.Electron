import {
  Box,
  ContextualbarEmptyContent,
  ContextualbarSection,
  Icon,
  IconButton,
  Message,
  MessageBody,
  MessageContainer,
  MessageContainerFixed,
  MessageHeader,
  MessageLeftContainer,
  MessageName,
  MessageNameContainer,
  MessageStatusIndicator,
  MessageStatusIndicatorItem,
  MessageTimestamp,
  Option,
  SelectLegacy,
  Tag,
  TextInput,
} from '@rocket.chat/fuselage';
import type { OptionProps } from '@rocket.chat/fuselage';
import { useDebouncedValue } from '@rocket.chat/fuselage-hooks';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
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
import { useIsTodoListEnabled } from '../../../todos/ui/useTodos';
import { DEFAULT_AGENT_LIST_WIDTH } from '../../reducers/agentListWidth';
import { shortTimeAgo } from '../../utils/shortTimeAgo';
import { AgentActivityGlyph } from './AgentActivityGlyph';
import { ListTabs } from './ListTabs';
import { viewIcon } from './OpenView';
import { WorkspaceIcon } from './WorkspaceIcon';
import { AgentAvatar } from './layout/AgentAvatar';
import { ACTIVITY_BLUE, ActivityDot } from './styles';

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
  /** The To-do list, shown in its own tab beside the conversations. */
  todoList?: ReactNode;
  tab?: ConversationListTab;
  onTabChange?: (tab: ConversationListTab) => void;
  /** What the user must do before the agent can list the conversations; in the side panel it takes the place of an empty list, as the list covers the conversation. */
  setupStep?: ReactNode;
};

export type ConversationListTab = 'conversations' | 'todos';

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
  todoList: givenTodoList,
  tab = 'conversations',
  onTabChange,
  setupStep: shownSetupStep,
}: ConversationListProps) => {
  // With the To-do list off, the conversations are the only list.
  const todoList = useIsTodoListEnabled() ? givenTodoList : undefined;
  const setupStep = fill ? shownSetupStep : undefined;
  const { t, i18n } = useTranslation();
  const isTodoTab = !!todoList && tab === 'todos';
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
  // The ones that wait for the user come first, also before the pinned ones.
  const needsUser = ({ id }: AgentConversation) =>
    Number(activity[id]?.state === 'waiting');
  const shown = conversations
    .filter(
      ({ id, title }) =>
        !term || title.toLowerCase().includes(term) || snippets.has(id)
    )
    .sort((a, b) => needsUser(b) - needsUser(a));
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
      borderInlineEndWidth={fill ? 'none' : 'default'}
      borderColor='extra-light'
      style={
        fill
          ? { width: '100%', height: '100%', minHeight: 0 }
          : { width, minWidth: 0, maxWidth: '50%', flexShrink: 0, minHeight: 0 }
      }
    >
      {/* The search and the filter over the list, as over the workspace's thread list. */}
      {/* Its class lets it grow, which would split the free height with a short list. */}
      {(onSelectWorkspace || (todoList && !fill) || !isTodoTab) && (
        <ContextualbarSection style={{ flexGrow: 0 }}>
          <Box
            display='flex'
            flexDirection='column'
            gap={8}
            flexGrow={1}
            minWidth={0}
          >
            {/* The legacy Select's chevron takes the text color around it. */}
            {onSelectWorkspace && (
              <Box display='flex' color='default'>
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
            {/* In the side panel the tabs sit in the header instead. */}
            {todoList && !fill && (
              <ListTabs tab={tab} onTabChange={onTabChange} />
            )}
            {!isTodoTab && (
              <Box display='flex' alignItems='center' gap={4}>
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
            )}
          </Box>
        </ContextualbarSection>
      )}
      {isTodoTab && todoList}
      {!isTodoTab && shown.length === 0 && setupStep}
      {!isTodoTab && shown.length === 0 && !setupStep && (
        <ContextualbarEmptyContent
          title={t(term ? 'agent.search.none' : 'agent.noConversations')}
        />
      )}
      {!isTodoTab && shown.length > 0 && (
        <Box
          is='ul'
          aria-label={t('agent.conversations')}
          display='flex'
          flexDirection='column'
          flexGrow={1}
          margin={0}
          padding={0}
          style={{ listStyle: 'none', overflowY: 'auto', minHeight: 0 }}
        >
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
            const snippet = snippets.get(conversation.id);
            return (
              <li key={conversation.id}>
                {conversation.id === renamingId ? (
                  // In a row the field takes the full width, so the whole title stays readable.
                  <Box display='flex' paddingBlock={8} paddingInline={16}>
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
                  // A row of the workspace's thread list: the agent as the avatar, the title, then where it started.
                  <Message
                    clickable
                    isSelected={isSelected}
                    role='button'
                    tabIndex={0}
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => onSelect(conversation.id)}
                    onKeyDown={(event: KeyboardEvent) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        onSelect(conversation.id);
                      }
                    }}
                    // The menu key and Shift+F10 open it from the keyboard too.
                    onContextMenu={(event: MouseEvent) => {
                      event.preventDefault();
                      onMenu(conversation.id);
                    }}
                  >
                    <MessageLeftContainer>
                      {/* The shared tooltip shows each line of the title on its own row. */}
                      <AgentAvatar
                        provider={conversation.agent}
                        title={[
                          AGENT_PROVIDER_NAMES[conversation.agent],
                          conversation.model,
                        ]
                          .filter(Boolean)
                          .join('\n')}
                      />
                    </MessageLeftContainer>
                    <MessageContainer>
                      <MessageHeader>
                        <MessageNameContainer>
                          <MessageName title={conversation.title || undefined}>
                            {conversation.title || t('agent.newConversation')}
                          </MessageName>
                        </MessageNameContainer>
                        <MessageTimestamp
                          title={new Date(
                            conversation.updatedAt
                          ).toLocaleString(i18n.language)}
                        >
                          {shortTimeAgo(conversation.updatedAt, i18n.language)}
                        </MessageTimestamp>
                        {conversation.pinnedAt !== null && (
                          <MessageStatusIndicator>
                            <MessageStatusIndicatorItem
                              name='pin'
                              title={t('agent.conversationMenu.pinned')}
                            />
                          </MessageStatusIndicator>
                        )}
                      </MessageHeader>
                      {snippet && (
                        <MessageBody clamp={2}>
                          {/* The words that match the search stand out. */}
                          {snippet.split(termPattern).map((part, index) =>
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
                        </MessageBody>
                      )}
                      {(conversation.place || statusText) && (
                        <Box
                          display='flex'
                          alignItems='center'
                          gap={8}
                          minWidth={0}
                          marginBlockStart={4}
                          fontScale='c1'
                        >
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
                          {statusText && (
                            <Box
                              is='span'
                              display='flex'
                              alignItems='center'
                              gap={4}
                              minWidth={0}
                              color={
                                (isError && 'danger') ||
                                (isWaiting && 'status-font-on-warning') ||
                                (isUnread && 'info') ||
                                'hint'
                              }
                            >
                              {isError && <Icon name='warning' size='x16' />}
                              <Box is='span' withTruncatedText>
                                {statusText}
                              </Box>
                            </Box>
                          )}
                        </Box>
                      )}
                    </MessageContainer>
                    {(isWorking || isWaiting || isUnread) && (
                      <MessageContainerFixed>
                        <AgentActivityGlyph
                          size='x16'
                          working={isWorking}
                          waiting={isWaiting}
                          unread={isUnread}
                        />
                      </MessageContainerFixed>
                    )}
                  </Message>
                )}
              </li>
            );
          })}
        </Box>
      )}
    </Box>
  );
};
