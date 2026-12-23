import {
  Badge,
  Box,
  Button,
  ContextualbarEmptyContent,
  ContextualbarSection,
  Icon,
  IconButton,
  Option,
  SelectLegacy,
  TextInput,
} from '@rocket.chat/fuselage';
import type { OptionProps } from '@rocket.chat/fuselage';
import { useDebouncedValue } from '@rocket.chat/fuselage-hooks';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type {
  AgentConversation,
  AgentConversationMatch,
  AgentScheduledMessage,
  AgentStatus,
} from '../../../agent/common';
import { taskTitle } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import { useIsTodoListEnabled } from '../../../todos/ui/useTodos';
import { DEFAULT_AGENT_LIST_WIDTH } from '../../reducers/agentListWidth';
import { ConversationRow } from './ConversationRow';
import { ListTabs } from './ListTabs';
import { ScheduledMessages } from './ScheduledMessages';
import { WorkspaceIcon } from './WorkspaceIcon';
import { ACTIVITY_BLUE, ActivityDot } from './styles';

type ConversationListProps = {
  workspaces: { url: string; title: string }[];
  workspaceUrl: string | null;
  /** Without it, the list stays on its workspace and shows no workspace picker. */
  onSelectWorkspace?: (url: string) => void;
  conversations: AgentConversation[];
  /** The messages that the user scheduled, shown over the conversations. */
  scheduledMessages?: AgentScheduledMessage[];
  onCancelScheduled?: (message: AgentScheduledMessage) => void;
  onChangeScheduledTime?: (
    message: AgentScheduledMessage,
    sendAt: number
  ) => void;
  selectedId: string | null;
  /** With the words of the search when they are in the conversation's messages. */
  onSelect: (id: string, term?: string) => void;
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

/** What the entry of a scheduled task shows of its runs, the most urgent first. */
const GROUP_STATES = ['waiting', 'cut', 'unread', 'working'] as const;

export type ConversationListTab = 'conversations' | 'todos';

export const ConversationList = ({
  workspaces,
  workspaceUrl,
  onSelectWorkspace,
  conversations,
  scheduledMessages = [],
  onCancelScheduled = () => undefined,
  onChangeScheduledTime = () => undefined,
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
  const { t } = useTranslation();
  const isTodoTab = !!todoList && tab === 'todos';
  const activity = useSelector(({ agentActivity }: RootState) => agentActivity);
  const unreadWorkspaces = new Set(
    Object.values(activity).flatMap(({ workspaceUrl, state }) =>
      state === 'unread' ? [workspaceUrl] : []
    )
  );
  const isArchiveOn = useSelector(
    ({ agentSettings }: RootState) =>
      agentSettings.archiveConversations !== false
  );
  const isGroupingOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.groupTaskRuns !== false
  );
  const isNeedsYouOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.needsYouFilter !== false
  );
  const tasks = useSelector(
    ({ agentSettings }: RootState) => agentSettings.scheduledTaskList
  );
  // The side panel closes the list for each conversation, so it comes back with the runs around it.
  const [openTaskIds, setOpenTaskIds] = useState(() =>
    conversations.flatMap(({ id, scheduledTaskId }) =>
      id === selectedId && scheduledTaskId ? [scheduledTaskId] : []
    )
  );
  const isArchived = ({ archivedAt }: AgentConversation) =>
    isArchiveOn && !!archivedAt;
  const archivedCount = conversations.filter(isArchived).length;
  const [isArchiveOpen, setIsArchiveOpen] = useState(false);
  // The last conversation restored leaves nothing to show there.
  const isArchiveView = isArchiveOpen && archivedCount > 0;
  const isWaiting = ({ id }: AgentConversation) =>
    activity[id]?.state === 'waiting';
  const waitingCount = conversations.filter(
    (conversation) => isWaiting(conversation) && !isArchived(conversation)
  ).length;
  const [isNeedsYouOpen, setIsNeedsYouOpen] = useState(false);
  const isNeedsYouView = isNeedsYouOn && isNeedsYouOpen && waitingCount > 0;
  // The filter ends with the last waiting conversation, so the next one shows the full list.
  useEffect(() => {
    if (waitingCount === 0) setIsNeedsYouOpen(false);
  }, [waitingCount]);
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
  const needsUser = (conversation: AgentConversation) =>
    Number(isWaiting(conversation));
  const shown = conversations
    .filter((conversation) => !isNeedsYouView || isWaiting(conversation))
    .filter(
      (conversation) =>
        // The search looks in the list and in the archive.
        (!term && isArchived(conversation) === isArchiveView) ||
        (!!term &&
          (conversation.title.toLowerCase().includes(term) ||
            snippets.has(conversation.id)))
    )
    .sort((a, b) => needsUser(b) - needsUser(a));
  // The search, the archive and a pin show each run on its own.
  const taskRuns = new Map<string, AgentConversation[]>();
  if (isGroupingOn && !term && !isArchiveView) {
    for (const conversation of shown) {
      const { scheduledTaskId, pinnedAt } = conversation;
      if (scheduledTaskId && pinnedAt === null) {
        taskRuns.set(scheduledTaskId, [
          ...(taskRuns.get(scheduledTaskId) ?? []),
          conversation,
        ]);
      }
    }
  }
  const termPattern = new RegExp(
    `(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
    'i'
  );
  // The words that match the search stand out.
  const highlight = (text: string) =>
    text.split(termPattern).map((part, index) =>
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

  const renderConversation = (conversation: AgentConversation) => {
    const status = statuses[conversation.id]?.status;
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
                if (event.nativeEvent.isComposing) return;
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
          <ConversationRow
            conversation={conversation}
            status={status}
            activity={activity[conversation.id]?.state}
            isSelected={conversation.id === selectedId}
            isArchived={!!term && isArchived(conversation)}
            match={snippet && highlight(snippet)}
            onSelect={(id) => (snippet ? onSelect(id, term) : onSelect(id))}
            onMenu={onMenu}
          />
        )}
      </li>
    );
  };

  const renderTaskRuns = (taskId: string, runs: AgentConversation[]) => {
    const newestFirst = [...runs].sort((a, b) => b.updatedAt - a.updatedAt);
    const [newest] = newestFirst;
    const task = tasks?.find(({ id }) => id === taskId);
    const name = task ? taskTitle(task) : newest.title;
    const isOpen =
      openTaskIds.includes(taskId) || runs.some(({ id }) => id === renamingId);
    const states = runs.map(({ id }) => activity[id]?.state);
    return (
      <li key={taskId}>
        <ConversationRow
          conversation={{ ...newest, title: name }}
          status={statuses[newest.id]?.status}
          activity={GROUP_STATES.find((state) => states.includes(state))}
          // An open entry shows which of its runs is selected.
          isSelected={!isOpen && runs.some(({ id }) => id === selectedId)}
          runs={{ count: runs.length, isOpen }}
          onSelect={() =>
            setOpenTaskIds(
              isOpen
                ? openTaskIds.filter((id) => id !== taskId)
                : [...openTaskIds, taskId]
            )
          }
          onMenu={onMenu}
        />
        {isOpen && (
          <Box
            is='ul'
            aria-label={name}
            margin={0}
            padding={0}
            paddingInlineStart={16}
            style={{ listStyle: 'none' }}
          >
            {newestFirst.map(renderConversation)}
          </Box>
        )}
      </li>
    );
  };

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
                  onClick={() => {
                    setIsArchiveOpen(false);
                    setIsNeedsYouOpen(false);
                    onNew();
                  }}
                />
              </Box>
            )}
          </Box>
        </ContextualbarSection>
      )}
      {isTodoTab && todoList}
      {!isTodoTab && !term && !isArchiveView && (
        <ScheduledMessages
          messages={scheduledMessages}
          onSelect={onSelect}
          onCancel={onCancelScheduled}
          onChangeTime={onChangeScheduledTime}
        />
      )}
      {!isTodoTab && isNeedsYouOn && waitingCount > 0 && (
        <Box
          display='flex'
          flexDirection='column'
          alignItems='flex-start'
          flexShrink={0}
          paddingInline={16}
          paddingBlock={4}
        >
          <Button
            size='small'
            variant={isNeedsYouView ? 'primary' : undefined}
            aria-pressed={isNeedsYouView}
            title={t('agent.needsYou.title', { count: waitingCount })}
            onClick={() => {
              setIsArchiveOpen(false);
              setIsNeedsYouOpen(!isNeedsYouView);
            }}
          >
            <Box is='span' display='flex' alignItems='center' gap={8}>
              {t('agent.needsYou.open')}
              <Badge>{waitingCount}</Badge>
            </Box>
          </Button>
        </Box>
      )}
      {!isTodoTab && !term && archivedCount > 0 && (
        <Box
          display='flex'
          flexDirection='column'
          alignItems='flex-start'
          flexShrink={0}
          paddingInline={16}
          paddingBlock={4}
        >
          <Button
            size='small'
            icon={isArchiveView ? 'arrow-back' : 'archive'}
            onClick={() => {
              setIsNeedsYouOpen(false);
              setIsArchiveOpen(!isArchiveView);
            }}
          >
            {isArchiveView
              ? t('agent.archived.back')
              : t('agent.archived.open', { count: archivedCount })}
          </Button>
          {isArchiveView && (
            <Box fontScale='c2' color='hint' paddingBlockStart={8}>
              {t('agent.archived.title')}
            </Box>
          )}
        </Box>
      )}
      {!isTodoTab && shown.length === 0 && setupStep}
      {!isTodoTab && shown.length === 0 && !setupStep && (
        <ContextualbarEmptyContent
          title={t(
            (term && 'agent.search.none') ||
              (archivedCount > 0 && 'agent.archived.all') ||
              'agent.noConversations'
          )}
        />
      )}
      {!isTodoTab && shown.length > 0 && (
        <Box
          is='ul'
          aria-label={t(
            isArchiveView && !term
              ? 'agent.archived.title'
              : 'agent.conversations'
          )}
          display='flex'
          flexDirection='column'
          flexGrow={1}
          margin={0}
          padding={0}
          style={{ listStyle: 'none', overflowY: 'auto', minHeight: 0 }}
        >
          {shown.map((conversation) => {
            const taskId = conversation.scheduledTaskId;
            const runs = taskId ? taskRuns.get(taskId) : undefined;
            if (!taskId || !runs?.includes(conversation) || runs.length < 2) {
              return renderConversation(conversation);
            }
            // The entry takes the place of the first of its runs in the list.
            return runs[0] === conversation && renderTaskRuns(taskId, runs);
          })}
        </Box>
      )}
    </Box>
  );
};
