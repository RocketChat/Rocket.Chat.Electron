import {
  Box,
  Chip,
  Icon,
  States,
  StatesAction,
  StatesActions,
  StatesIcon,
  StatesSubtitle,
  StatesTitle,
  Throbber,
} from '@rocket.chat/fuselage';
import { useStableCallback } from '@rocket.chat/fuselage-hooks';
import type { KeyboardEvent, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type {
  AgentAboutUserRooms,
  AgentConfigOption,
  AgentConversation,
  AgentEntry,
  AgentErrorKind,
  AgentHandOff,
  AgentMessageTools,
  AgentPanelEvent,
  AgentPlanStep,
  AgentPromptInput,
  AgentProvider,
  AgentProviderStatus,
  AgentRuntimeMode,
  AgentScheduledMessage,
  AgentSettings,
  AgentSetupProblem,
  AgentStatus,
} from '../../../agent/common';
import {
  AGENT_SETTINGS_CHANGED,
  MAX_TYPED_ANSWER_LENGTH,
  TYPED_ANSWER,
  draftKey,
} from '../../../agent/common';
import { handle, invoke } from '../../../ipc/renderer';
import type { RootAction } from '../../../store/actions';
import type { RootState } from '../../../store/rootReducer';
import { TodoList } from '../../../todos/ui/TodoList';
import { AGENT_LIST_RESIZED, SIDE_BAR_SERVER_SELECTED } from '../../actions';
import { formatServerTitle } from '../utils/formatServerTitle';
import { AgentHeader } from './AgentHeader';
import { Composer } from './Composer';
import { ContextMeter } from './ContextMeter';
import { ConversationInstructions } from './ConversationInstructions';
import { ConversationInstructionsChip } from './ConversationInstructionsChip';
import { ConversationList } from './ConversationList';
import type { ConversationListTab } from './ConversationList';
import { CredentialsForm } from './CredentialsForm';
import { CutNotice, cutAnswers } from './CutNotice';
import { CanEditPromptContext } from './EditPromptAction';
import type { FindRequest } from './FindInConversation';
import { ListTabs } from './ListTabs';
import { mentionText } from './MentionPopup';
import { useOpenView } from './OpenView';
import { PlanList } from './PlanList';
import { QuestionCard, takesTypedAnswer } from './QuestionCard';
import { RelatedConversations } from './RelatedConversations';
import { ResizeHandle, useDragWidth } from './ResizeHandle';
import { supportedRuntimeMode } from './RuntimeModeMenu';
import { SetupGuide } from './SetupGuide';
import { TranscriptLog } from './TranscriptLog';
import { draftOfPrompt, inputOfPrompt } from './UserRow';
import {
  WorkspaceRefusalState,
  useWorkspaceRefusal,
} from './WorkspaceRefusalState';
import type { Draft } from './drafts';
import {
  EMPTY_DRAFT,
  changeDraft,
  isDraftEmpty,
  textWithPrompt,
  withSavedDraft,
} from './drafts';
import { errorMessage } from './errorMessage';
import { starterPromptsToShow } from './starterPrompts';
import {
  applyEntryPatch,
  conversationTitle,
  formatTurnElapsed,
  permissionRequestId,
  turnStartedAt,
  waitingQuestionOf,
  withoutRevisitedQuestions,
  withoutDockedQuestion,
} from './transcript';
import { Hour12Context, useAccountUser } from './useAccountUser';
import { useDrafts } from './useDrafts';
import { useQueuedPrompts } from './useQueuedPrompts';
import { useRecentConversationKeys } from './useRecentConversationKeys';

// The conversation list never takes more than half the view; its style caps that.
const MIN_LIST_WIDTH = 200;
const MAX_LIST_WIDTH = 480;

type ConversationStatus = {
  status: AgentStatus;
  message?: string;
  errorKind?: AgentErrorKind;
};

// Credentials saved without OAuth count as none, as in the main process.
const agentUserIdOf = (servers: RootState['servers'], url: string | null) => {
  const credentials = servers.find(
    (server) => server.url === url
  )?.agentCredentials;
  return credentials?.oauth ? credentials.userId : null;
};

// A hand-off made before the token user is known waits in this shape.
type PendingHandOff = {
  links: string[];
  quote: string | null;
  prompt?: string;
};

const withHandOff = (
  draft: Draft,
  { links, quote, prompt }: PendingHandOff
): Partial<Draft> => ({
  links: [...new Set([...draft.links, ...links])],
  quote: quote ?? draft.quote,
  text: textWithPrompt(draft.text, prompt),
});

type HandOffTarget = { workspaceUrl: string; conversationId: string };

const handedOffIdIn = (target: HandOffTarget | null, url: string | null) =>
  target?.workspaceUrl === url ? target.conversationId : null;

const quoteAsMarkdown = (quote: string) =>
  quote
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');

/**
 * The agent, mode and message tools of a new conversation: the picked ones, else the
 * defaults. An agent that cannot start gives way to the first ready one.
 */
const draftOf = (
  picked: {
    agent: AgentProvider | null;
    runtimeMode: AgentRuntimeMode | null;
    messageTools: AgentMessageTools | null;
  },
  defaults: Pick<
    AgentSettings,
    | 'defaultProvider'
    | 'defaultRuntimeMode'
    | 'draftToolEnabled'
    | 'sendToolEnabled'
    | 'actionGroupsEnabled'
  >,
  statuses: AgentProviderStatus[]
) => {
  const isNotReady = (provider: AgentProvider) =>
    statuses.some(
      (status) => status.provider === provider && status.state !== 'ready'
    );
  const agent =
    [picked.agent, defaults.defaultProvider].find(
      (provider): provider is AgentProvider =>
        !!provider && !isNotReady(provider)
    ) ??
    statuses.find(({ state }) => state === 'ready')?.provider ??
    defaults.defaultProvider;
  return {
    agent,
    runtimeMode: picked.runtimeMode ?? defaults.defaultRuntimeMode,
    messageTools: picked.messageTools ?? {
      draft: defaults.draftToolEnabled,
      send: defaults.sendToolEnabled,
      actions: defaults.actionGroupsEnabled ?? [],
    },
  };
};

type AgentViewProps = {
  /** The workspace to show until the reader or a hand-off picks one. */
  defaultWorkspaceUrl: string | null;
  /** Controls for the header, such as moving the view to another window. */
  headerActions?: ReactNode;
  /** Lets the host bring the view forward when "Send to agent" reaches it. */
  onHandOff?: () => void;
  /** False while the host hides the view; an answer that ends then is unread. */
  isVisible?: boolean;
  /** A narrow host, such as the side panel: the conversation list opens from the header. */
  isNarrow?: boolean;
  /** A host beside a workspace: the view shows that workspace and offers no other. */
  followsWorkspace?: boolean;
};

/** The agent: conversations per workspace, the transcript and the composer. */
export const AgentView = ({
  defaultWorkspaceUrl,
  headerActions,
  onHandOff,
  isVisible = true,
  isNarrow = false,
  followsWorkspace = false,
}: AgentViewProps) => {
  const { t } = useTranslation();
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const [isListOpen, setIsListOpen] = useState(!isNarrow);
  const [listTab, setListTab] = useState<ConversationListTab>('conversations');
  const listWidth = useSelector(
    ({ agentListWidth }: RootState) => agentListWidth
  );
  const [shownListWidth, setListDragWidth] = useDragWidth(listWidth);
  // A wide host shows the list; a narrow one starts with it closed.
  useEffect(() => setIsListOpen(!isNarrow), [isNarrow]);
  const servers = useSelector(({ servers }: RootState) => servers);
  const agentActivity = useSelector(
    ({ agentActivity }: RootState) => agentActivity
  );
  const savedStarterPrompts = useSelector(
    ({ agentSettings }: RootState) => agentSettings.starterPrompts
  );
  const defaultProvider = useSelector(
    ({ agentSettings }: RootState) => agentSettings.defaultProvider
  );
  const defaultRuntimeMode = useSelector(
    ({ agentSettings }: RootState) => agentSettings.defaultRuntimeMode
  );
  const draftToolEnabled = useSelector(
    ({ agentSettings }: RootState) => agentSettings.draftToolEnabled
  );
  const actionGroupsEnabled = useSelector(
    ({ agentSettings }: RootState) => agentSettings.actionGroupsEnabled
  );
  const canResumeTurns = useSelector(
    ({ agentSettings }: RootState) => agentSettings.resumeTurns !== false
  );
  const compactShare = useSelector(
    ({ agentSettings }: RootState) => agentSettings.compactShare
  );
  const isContextMeterOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.contextMeter !== false
  );
  const canRetryFailed = useSelector(
    ({ agentSettings }: RootState) => agentSettings.retryFailedAnswers !== false
  );
  const isPlanListOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.planList !== false
  );
  const canFind = useSelector(
    ({ agentSettings }: RootState) => agentSettings.findInConversation !== false
  );
  const hasRecentKeys = useSelector(
    ({ agentSettings }: RootState) =>
      agentSettings.recentConversationKeys !== false
  );
  const [findRequest, setFindRequest] = useState<FindRequest | null>(null);
  const hasConversationInstructions = useSelector(
    ({ agentSettings }: RootState) =>
      agentSettings.conversationInstructions !== false
  );
  const hasRoomInstructions = useSelector(
    ({ agentSettings }: RootState) =>
      agentSettings.conversationInstructions !== false &&
      agentSettings.roomInstructions !== false
  );
  const sendToolEnabled = useSelector(
    ({ agentSettings }: RootState) => agentSettings.sendToolEnabled
  );
  const workspaces = useMemo(
    () =>
      servers.map(({ url, title }) => ({
        url,
        title: formatServerTitle(title || url),
      })),
    [servers]
  );

  const [pickedWorkspaceUrl, setPickedWorkspaceUrl] = useState<string | null>(
    null
  );
  // A pick from the wide view does not outlive a move beside a workspace.
  useEffect(() => {
    if (followsWorkspace) setPickedWorkspaceUrl(null);
  }, [followsWorkspace]);
  const workspaceUrl =
    [
      followsWorkspace ? null : pickedWorkspaceUrl,
      defaultWorkspaceUrl,
      workspaces[0]?.url,
    ].find(
      (url) => !!url && workspaces.some((workspace) => workspace.url === url)
    ) ?? null;
  // Work in this workspace must not move when the main window shows another one.
  const stayOnWorkspace = useStableCallback(() => {
    if (!followsWorkspace) setPickedWorkspaceUrl(workspaceUrl);
  });

  const [conversations, setConversations] = useState<AgentConversation[]>([]);
  const [scheduledMessages, setScheduledMessages] = useState<
    AgentScheduledMessage[]
  >([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  // The conversation whose instructions the user edits in this view.
  const [instructionsId, setInstructionsId] = useState<string | null>(null);
  // A conversation belongs to one workspace: when the view moves to another, for
  // example because its workspace was removed, the conversation closes.
  const [selectedWorkspaceUrl, setSelectedWorkspaceUrl] =
    useState(workspaceUrl);
  // A hand-off that moves the panel to another workspace opens its conversation once the view gets there.
  const [handOffTarget, setHandOffTarget] = useState<HandOffTarget | null>(
    null
  );
  if (selectedWorkspaceUrl !== workspaceUrl) {
    setSelectedWorkspaceUrl(workspaceUrl);
    setSelectedId(handedOffIdIn(handOffTarget, workspaceUrl));
    setHandOffTarget(null);
  }
  useEffect(() => {
    if (selectedId) stayOnWorkspace();
  }, [selectedId, followsWorkspace, stayOnWorkspace]);
  const [entries, setEntries] = useState<AgentEntry[]>([]);
  // A message sent now would keep the agent busy when the app hands over what it read.
  const isReadingMessages = entries.some(
    ({ kind, data }) =>
      kind === 'aboutUserRooms' &&
      (data as AgentAboutUserRooms).status === 'reading'
  );
  const [statuses, setStatuses] = useState<Record<string, ConversationStatus>>(
    {}
  );
  const [suggestions, setSuggestions] = useState<
    ReadonlyMap<string | null, string | null>
  >(new Map());
  const [contexts, setContexts] = useState<
    ReadonlyMap<string, { used: number; size: number }>
  >(new Map());
  const [plans, setPlans] = useState<ReadonlyMap<string, AgentPlanStep[]>>(
    new Map()
  );
  const [error, setError] = useState<string | null>(null);
  const [hasCredentials, setHasCredentials] = useState<boolean | null>(null);
  // Set when the workspace view is not logged in as the token's user: the agent then does not work.
  // Undefined while the check runs.
  const [accountMismatch, setAccountMismatch] = useState<
    { agentUsername: string | null } | null | undefined
  >(undefined);
  const [viewUserChanges, setViewUserChanges] = useState(0);
  // The room or thread open in the workspace goes with each message, unless the user removed its chip.
  const { view, removedView, removeView, restoreView } =
    useOpenView(workspaceUrl);
  // The default prompts ask about the open room only while it goes with the message.
  // The room is open also after the user removed its chip, so its default can change.
  const openRoom = view ?? removedView;
  const starterPrompts = starterPromptsToShow(savedStarterPrompts, t, !!view);
  const isViewLoggedIn = servers.find(
    ({ url }) => url === workspaceUrl
  )?.userLoggedIn;
  // A view created after the first check, as at startup, can be logged in as the token's user.
  const viewWebContentsId = servers.find(
    ({ url }) => url === workspaceUrl
  )?.webContentsId;
  // What the user must install or do first; undefined until the first check ends.
  const [setupProblem, setSetupProblem] = useState<
    AgentSetupProblem | null | undefined
  >(undefined);
  const [isCheckingSetup, setIsCheckingSetup] = useState(false);
  const [respondingRequests, setRespondingRequests] = useState<
    ReadonlySet<string>
  >(new Set());

  // The composer shows the draft of the open conversation, or of a new one in this workspace.
  const shownDraftKey = draftKey(
    selectedId,
    workspaceUrl,
    agentUserIdOf(servers, workspaceUrl)
  );
  const queue = useQueuedPrompts(selectedId, (conversationId, message) => {
    if (conversationId === selectedId) setError(message);
  });
  // The unsent draft of the composer that holds a queued prompt for an edit.
  const [draftBeforeEdit, setDraftBeforeEdit] = useState<{
    key: string;
    draft: Draft;
  } | null>(null);
  const { drafts, setDrafts, receiveDraft, forgetDrafts } = useDrafts(
    shownDraftKey,
    accountMismatch,
    draftBeforeEdit?.key
  );
  // A hand-off to a workspace without a saved token waits here until its draft has a key.
  const [pendingHandOffs, setPendingHandOffs] = useState<
    Record<string, PendingHandOff>
  >({});
  useEffect(() => {
    const ready = Object.keys(pendingHandOffs).flatMap((url) => {
      const key = draftKey(null, url, agentUserIdOf(servers, url));
      return key ? [{ url, key }] : [];
    });
    if (ready.length === 0) return;
    setDrafts((current) =>
      ready.reduce(
        (next, { url, key }) =>
          changeDraft(next, key, (draft) =>
            withHandOff(draft, pendingHandOffs[url])
          ),
        current
      )
    );
    setPendingHandOffs((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([url]) => !ready.some((item) => item.url === url)
        )
      )
    );
  }, [pendingHandOffs, servers, setDrafts]);
  const shownDraft = (shownDraftKey && drafts[shownDraftKey]) || EMPTY_DRAFT;
  const { text, links, quote, images, mentions } = shownDraft;
  const updateDraft = (
    change: Partial<Draft> | ((draft: Draft) => Partial<Draft>),
    key = shownDraftKey
  ) => {
    if (key) setDrafts((current) => changeDraft(current, key, change));
    if (key === shownDraftKey) stayOnWorkspace();
  };
  // Undefined while the agent is asked for its options the first time.
  const [configs, setConfigs] = useState<
    Record<AgentProvider, AgentConfigOption[] | undefined>
  >({ claude: [], codex: [], grok: [], opencode: [] });
  const [providerStatuses, setProviderStatuses] = useState<
    AgentProviderStatus[]
  >([]);
  // The agent and the mode the user picked for a new conversation; null keeps the defaults.
  const [pickedProvider, setPickedProvider] = useState<AgentProvider | null>(
    null
  );
  const [pickedMode, setPickedMode] = useState<AgentRuntimeMode | null>(null);
  const [pickedMessageTools, setPickedMessageTools] =
    useState<AgentMessageTools | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const modelButtonRef = useRef<HTMLButtonElement>(null);
  // A hand-off can come before the composer shows; each render looks whether it does now.
  const focusWhenShown = useRef(false);
  useEffect(() => {
    if (!focusWhenShown.current || !isVisible || !inputRef.current) return;
    focusWhenShown.current = false;
    inputRef.current.focus();
  });
  // A conversation created by this view starts empty; loading it could drop the first patches.
  const createdConversationId = useRef<string | null>(null);
  // True while a send runs, so a second Enter cannot start a second conversation.
  const sendInFlight = useRef(false);

  const currentWorkspaceUrl = useRef(workspaceUrl);
  currentWorkspaceUrl.current = workspaceUrl;

  const reloadConversations = useStableCallback(async () => {
    if (!workspaceUrl) {
      setConversations([]);
      return;
    }
    const listedWorkspaceUrl = workspaceUrl;
    try {
      const listed = await invoke('agent/list-conversations', workspaceUrl);
      // The list of a workspace the view has left must not replace the current one.
      if (currentWorkspaceUrl.current === listedWorkspaceUrl) {
        setConversations(listed);
      }
    } catch (caught) {
      setError(errorMessage(caught));
    }
  });

  // The list is empty while Send later is off, so the switch reads it again.
  const isSendLaterOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.sendLater !== false
  );
  const reloadScheduled = useStableCallback(async () => {
    const listed = workspaceUrl
      ? await invoke('agent/scheduled-messages', workspaceUrl).catch(() => [])
      : [];
    if (currentWorkspaceUrl.current === workspaceUrl) {
      setScheduledMessages(listed);
    }
  });
  // A login, a logout or a deleted conversation changes the conversations, and with them this list.
  useEffect(() => {
    void reloadScheduled();
  }, [conversations, isSendLaterOn, reloadScheduled]);

  const checkSetup = useStableCallback(async () => {
    setIsCheckingSetup(true);
    try {
      setSetupProblem(await invoke('agent/check-setup'));
    } catch {
      // The agent start reports the problem itself.
      setSetupProblem(null);
    } finally {
      setIsCheckingSetup(false);
    }
  });

  useEffect(() => {
    void checkSetup();
  }, [checkSetup]);

  const checkProviders = useStableCallback(async (refresh?: boolean) => {
    try {
      setProviderStatuses(await invoke('agent/provider-status', refresh));
    } catch {
      // An agent that cannot start reports it when the conversation starts.
    }
  });

  // Settings > Agent or the model picker turns an agent on or off.
  const providerSettings = useSelector(
    ({ agentSettings }: RootState) => agentSettings.providers
  );
  useEffect(() => {
    void checkProviders();
  }, [checkProviders, providerSettings]);

  // The user installs an agent or changes Settings > Agent in another window.
  useEffect(() => {
    const recheck = () => void checkProviders();
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [checkProviders]);

  // The user fixes the setup in a terminal or an installer, then comes back to this window.
  useEffect(() => {
    if (!setupProblem) return undefined;
    const recheck = () => void checkSetup();
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [setupProblem, checkSetup]);

  useEffect(() => {
    setHasCredentials(null);
    if (!workspaceUrl) return undefined;
    let isCurrent = true;
    void reloadConversations();
    invoke('agent/has-credentials', workspaceUrl)
      .then((result) => isCurrent && setHasCredentials(result))
      .catch((caught) => isCurrent && setError(errorMessage(caught)));
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl, reloadConversations]);

  // A revoke, here or in the settings window, asks for access at once, and a connect
  // made in another window shows the conversations.
  const agentUserId = agentUserIdOf(servers, workspaceUrl);
  useEffect(() => {
    setHasCredentials((has) => (has === null ? has : agentUserId !== null));
    if (agentUserId === null) setError(null);
  }, [agentUserId]);

  // A login or a logout in the workspace view changes whose conversations show.
  useEffect(() => {
    setAccountMismatch(undefined);
    if (!workspaceUrl || !hasCredentials) return undefined;
    let isCurrent = true;
    invoke('agent/account-mismatch', workspaceUrl)
      .then((result) => {
        if (!isCurrent) return;
        setAccountMismatch(result);
        if (result) {
          setSelectedId(null);
          forgetDrafts();
          setDraftBeforeEdit(null);
        }
        void reloadConversations();
      })
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [
    workspaceUrl,
    hasCredentials,
    isViewLoggedIn,
    viewWebContentsId,
    viewUserChanges,
    reloadConversations,
    forgetDrafts,
  ]);

  // Who writes the prompts, for the name and the avatar on them.
  const accountUser = useAccountUser(
    workspaceUrl,
    hasCredentials === true && accountMismatch === null && !!isViewLoggedIn
  );

  const { refusal, checkAgain } = useWorkspaceRefusal(
    workspaceUrl,
    hasCredentials
  );

  useEffect(() => {
    if (!selectedId) {
      setEntries([]);
      return undefined;
    }
    if (createdConversationId.current === selectedId) {
      createdConversationId.current = null;
      return undefined;
    }
    // The rows of the last conversation must not show under this one while it loads.
    setEntries([]);
    let isCurrent = true;
    invoke('agent/get-entries', selectedId)
      .then((loaded) => isCurrent && setEntries(loaded))
      .catch((caught) => isCurrent && setError(errorMessage(caught)));
    return () => {
      isCurrent = false;
    };
  }, [selectedId]);

  const handleEvent = useStableCallback((event: AgentPanelEvent) => {
    if (event.type === 'config') {
      setConfigs((current) => ({
        ...current,
        [event.provider]: event.options,
      }));
    }
    // Any open view can delete a conversation; every view drops it.
    if (event.type === 'deleted') {
      if (event.conversationId === selectedId) setSelectedId(null);
      queue.drop(event.conversationId);
      updateDraft(EMPTY_DRAFT, event.conversationId);
      setDraftBeforeEdit((current) =>
        current?.key === event.conversationId ? null : current
      );
      void reloadConversations();
    }
    if (event.type === 'updated') void reloadConversations();
    if (event.type === 'view-user' && event.workspaceUrl === workspaceUrl) {
      setViewUserChanges((count) => count + 1);
    }
    if (event.type === 'queue') {
      queue.receive(event.conversationId, event.prompts);
    }
    if (event.type === 'hold-queue') queue.hold(event.conversationId);
    if (event.type === 'draft') {
      if (event.key === draftBeforeEdit?.key) {
        // The composer holds the edited prompt; the draft shows when the edit ends.
        const { images } = draftBeforeEdit.draft;
        setDraftBeforeEdit({
          key: event.key,
          draft: { ...EMPTY_DRAFT, ...event.draft, images },
        });
      } else receiveDraft(event.key, event.draft);
    }
    if (event.type === 'rename') {
      setIsListOpen(true);
      setRenamingId(event.conversationId);
    }
    if (event.type === 'instructions') {
      openConversation(event.conversationId);
      setInstructionsId(event.conversationId);
    }
    if (event.type === 'entry' && event.patch.kind === 'proposal') {
      void reloadScheduled();
    }
    if (event.type === 'entry' && event.conversationId === selectedId) {
      setEntries((current) => applyEntryPatch(current, event.patch));
    }
    if (event.type === 'suggestion') {
      setSuggestions((current) =>
        new Map(current).set(event.conversationId, event.text)
      );
    }
    if (event.type === 'context') {
      const { conversationId, used, size } = event;
      setContexts((current) => {
        const next = new Map(current).set(conversationId, { used, size });
        if (size === 0) next.delete(conversationId);
        return next;
      });
    }
    if (event.type === 'plan') {
      const { conversationId, steps } = event;
      setPlans((current) => new Map(current).set(conversationId, steps));
    }
    if (event.type === 'status') {
      setStatuses((current) => ({
        ...current,
        [event.conversationId]: {
          status: event.status,
          message: event.message,
          errorKind: event.errorKind,
        },
      }));
      if (event.status === 'ready') void reloadConversations();
      // A start can fail because a tool was removed or the login expired.
      if (event.status === 'error') {
        void checkSetup();
        void checkProviders(true);
      }
    }
  });

  const applyHandOff = useStableCallback((handOff: AgentHandOff) => {
    const isSameWorkspace = handOff.workspaceUrl === workspaceUrl;
    // In the side panel the list covers the composer, so a hand-off closes it.
    if (isNarrow) setIsListOpen(false);
    // Beside a workspace the tabs decide, and a pick would come back in the wide view.
    if (!followsWorkspace) setPickedWorkspaceUrl(handOff.workspaceUrl);
    // Beside a workspace, a hand-off for another one opens that workspace's tab.
    if (followsWorkspace && !isSameWorkspace) {
      dispatch({
        type: SIDE_BAR_SERVER_SELECTED,
        payload: handOff.workspaceUrl,
      });
    }
    if (handOff.conversationId) {
      if (followsWorkspace && !isSameWorkspace) {
        setHandOffTarget({
          workspaceUrl: handOff.workspaceUrl,
          conversationId: handOff.conversationId,
        });
      } else {
        // Set after the workspace, which closes the conversation of another workspace.
        setSelectedWorkspaceUrl(handOff.workspaceUrl);
        setSelectedId(handOff.conversationId);
      }
      setError(null);
      return;
    }
    // Keep the open conversation when the hand-off is about the same workspace.
    const keepsConversation = isSameWorkspace && !handOff.fresh;
    if (!keepsConversation) setSelectedId(null);
    const handedOff: PendingHandOff = {
      links: handOff.links,
      quote: handOff.quote ?? null,
      prompt: handOff.prompt,
    };
    const key = keepsConversation
      ? shownDraftKey
      : draftKey(
          null,
          handOff.workspaceUrl,
          agentUserIdOf(servers, handOff.workspaceUrl)
        );
    if (key) {
      updateDraft((draft) => withHandOff(draft, handedOff), key);
    } else {
      // Without a saved token the draft has no key yet, so the hand-off waits for it.
      setPendingHandOffs((current) => ({
        ...current,
        [handOff.workspaceUrl]: {
          links: [
            ...new Set([
              ...(current[handOff.workspaceUrl]?.links ?? []),
              ...handOff.links,
            ]),
          ],
          quote:
            handedOff.quote ?? current[handOff.workspaceUrl]?.quote ?? null,
          prompt: handedOff.prompt ?? current[handOff.workspaceUrl]?.prompt,
        },
      }));
    }
    setError(null);
    inputRef.current?.focus();
    focusWhenShown.current = !isVisible || !inputRef.current;
  });

  const notifyHandOff = useStableCallback(() => onHandOff?.());

  useEffect(() => {
    const unhandleEvent = handle('agent/event', async (event) =>
      handleEvent(event)
    );
    const unhandleHandOff = handle('agent/hand-off', async (handOff) => {
      applyHandOff(handOff);
      notifyHandOff();
    });
    invoke('agent/attach-view')
      .then((handOff) => handOff && applyHandOff(handOff))
      .catch((caught) => setError(errorMessage(caught)));
    return () => {
      unhandleEvent();
      unhandleHandOff();
    };
  }, [handleEvent, applyHandOff, notifyHandOff]);

  const selectWorkspace = (url: string) => {
    setPickedWorkspaceUrl(url);
    setSelectedId(null);
    setError(null);
  };

  // In the narrow panel the list covers most of the conversation, so a choice closes it.
  const closeListIfNarrow = () => {
    if (isNarrow) setIsListOpen(false);
  };

  const openConversation = (id: string, term?: string) => {
    // The view effect does not see the open conversation opened again, such as from the list over it.
    if (id === selectedId) {
      invoke('agent/view-conversation', id).catch(() => undefined);
    }
    setSelectedId(id);
    setFindRequest(term ? { conversationId: id, term } : null);
    setError(null);
    closeListIfNarrow();
  };

  const saveInstructions = (text: string) => {
    if (!selectedId) return;
    setInstructionsId(null);
    invoke('agent/set-instructions', selectedId, text).catch((caught) =>
      setError(errorMessage(caught))
    );
  };

  const startNewConversation = () => {
    setSelectedId(null);
    setError(null);
    closeListIfNarrow();
    inputRef.current?.focus();
  };

  // Stable, so a memoized transcript row does not render again on each view render.
  const replyWithQuote = useStableCallback((text: string) => {
    updateDraft({ quote: text });
    inputRef.current?.focus();
  });

  const editPrompt = useStableCallback((entry: AgentEntry) => {
    updateDraft(draftOfPrompt(entry));
    inputRef.current?.focus();
  });

  // Until the list of a new workspace arrives, the rows of the last one stay hidden.
  const shownConversations = conversations.filter(
    (conversation) => conversation.workspaceUrl === workspaceUrl
  );
  const selected = shownConversations.find(({ id }) => id === selectedId);

  const viewRef = useRef<HTMLElement>(null);
  const { handleKeyDown: handleRecentKeys, isStepping } =
    useRecentConversationKeys({
      conversationIds: shownConversations
        .filter(({ archivedAt }) => !archivedAt)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(({ id }) => id),
      selectedId,
      onOpen: openConversation,
    });

  // The main process marks an answer unread only when no view shows its conversation.
  // A conversation that the keys only pass keeps its unread mark.
  useEffect(() => {
    if (isStepping) return;
    invoke('agent/view-conversation', isVisible ? selectedId : null).catch(
      () => undefined
    );
  }, [isVisible, selectedId, isStepping]);
  const selectedContext = selectedId ? contexts.get(selectedId) : undefined;
  const selectedPlan = selectedId ? plans.get(selectedId) : undefined;

  const draft = draftOf(
    {
      agent: pickedProvider,
      runtimeMode: pickedMode,
      messageTools: pickedMessageTools,
    },
    {
      defaultProvider,
      defaultRuntimeMode,
      draftToolEnabled,
      sendToolEnabled,
      actionGroupsEnabled,
    },
    providerStatuses
  );
  // A started conversation keeps its own agent and mode.
  const shown = selected ?? draft;
  const shownProvider = shown.agent;
  const shownMode = supportedRuntimeMode(shownProvider, shown.runtimeMode);

  // The picker lists the models of every agent that can start, besides the shown one.
  const readyProviders = providerStatuses
    .filter(({ state }) => state === 'ready')
    .map(({ provider }) => provider)
    .join();
  useEffect(() => {
    const providers = new Set([
      shownProvider,
      ...(readyProviders.split(',').filter(Boolean) as AgentProvider[]),
    ]);
    for (const provider of providers) {
      setConfigs((current) =>
        current[provider]?.length
          ? current
          : { ...current, [provider]: undefined }
      );
      invoke('agent/get-config', provider)
        .then((options) =>
          setConfigs((current) => ({ ...current, [provider]: options }))
        )
        .catch((caught) => {
          setConfigs((current) => ({ ...current, [provider]: [] }));
          setError(errorMessage(caught));
        });
    }
  }, [shownProvider, readyProviders]);

  // The user can open another conversation while a prompt goes out.
  const showSendError = useStableCallback(
    (sentDraftKey: string | null, caught: unknown) => {
      if (sentDraftKey === shownDraftKey) setError(errorMessage(caught));
    }
  );

  // The agent can fail to start after the transcript has the prompt, which the user can edit there.
  const restoreDraft = async (
    conversationId: string,
    sentDraft: Draft,
    prompt: string
  ) => {
    const recorded = await invoke('agent/get-entries', conversationId).catch(
      () => []
    );
    const wentOut = recorded.some(
      ({ kind, ref, text }) =>
        kind === 'user' &&
        text === prompt &&
        !entries.some((entry) => entry.ref === ref)
    );
    if (wentOut) return;
    setDrafts((current) =>
      current[conversationId]
        ? current
        : changeDraft(current, conversationId, sentDraft)
    );
  };

  const composedInput = (): AgentPromptInput => {
    const prompt = [quote ? quoteAsMarkdown(quote) : '', text.trim()]
      .filter(Boolean)
      .join('\n\n');
    return {
      text: prompt,
      links,
      images,
      // A mention the user deleted from the text is not sent.
      mentions: mentions.filter((mention) =>
        prompt.includes(mentionText(mention))
      ),
      view,
    };
  };

  const sendPrompt = async () => {
    if (!workspaceUrl) return;
    const sentDraftKey = shownDraftKey;
    const sentDraft = sentDraftKey ? drafts[sentDraftKey] : undefined;
    const body = text.trim();
    const input = composedInput();
    const prompt = input.text;
    const sentLinks = links;
    const sentProvider = shownProvider;
    const sentMode = shownMode;
    const sentMessageTools = shown.messageTools;
    setError(null);
    let conversationId = selectedId;
    try {
      if (!conversationId) {
        const conversation = await invoke(
          'agent/create-conversation',
          workspaceUrl,
          conversationTitle(body || quote || sentLinks[0] || ''),
          sentProvider,
          sentMode,
          sentMessageTools,
          ...(hasRoomInstructions && view ? [view.link] : [])
        );
        conversationId = conversation.id;
        // The prompt still goes out, but a view that left the workspace does not open it.
        if (currentWorkspaceUrl.current === workspaceUrl) {
          createdConversationId.current = conversationId;
          setEntries([]);
          setSelectedId(conversationId);
          void reloadConversations();
        }
      }
      // An edit made while the conversation was created is not part of the prompt, so it stays.
      setDrafts((current) =>
        sentDraftKey && current[sentDraftKey] === sentDraft
          ? changeDraft(current, sentDraftKey, EMPTY_DRAFT)
          : current
      );
      const result = await invoke('agent/prompt', conversationId, input);
      if (!result.ok) throw new Error(result.error);
    } catch (caught) {
      // Without a conversation, the draft is still where the user wrote it.
      if (conversationId && sentDraft) {
        await restoreDraft(conversationId, sentDraft, prompt);
      }
      showSendError(conversationId ?? sentDraftKey, caught);
    }
  };

  // The agent gets the same conversation and picks up the answer that the app cut.
  const continueTurnIn = (conversationId: string) => {
    setError(null);
    invoke('agent/prompt', conversationId, {
      text: t('agent.note.continuePrompt'),
      links: [],
      images: [],
      mentions: [],
    })
      .then((result) => {
        if (!result.ok) setError(result.error);
      })
      .catch((caught) => setError(errorMessage(caught)));
  };
  const continueTurn = useStableCallback(() => {
    if (selectedId) continueTurnIn(selectedId);
  });

  // Each failed answer sends its prompt again once, however fast the clicks come.
  const retriedRef = useRef<string | null>(null);
  const retryFailed = useStableCallback(async () => {
    const failure = entries[entries.length - 1];
    const failedPrompt = entries.filter(({ kind }) => kind === 'user').pop();
    if (!selectedId || !failedPrompt || retriedRef.current === failure.ref) {
      return;
    }
    retriedRef.current = failure.ref;
    setError(null);
    try {
      const result = await invoke(
        'agent/prompt',
        selectedId,
        inputOfPrompt(failedPrompt)
      );
      if (!result.ok) throw new Error(result.error);
    } catch (caught) {
      retriedRef.current = null;
      showSendError(selectedId, caught);
    }
  });
  const openModelPicker = useStableCallback(() =>
    modelButtonRef.current?.click()
  );

  // The queued prompt goes into the composer and keeps its place; the end of the edit gives the
  // composer back.
  const editQueued = (id: string) => {
    const item = queue.shown.find((queued) => queued.id === id);
    if (!item || !shownDraftKey) return;
    if (!draftBeforeEdit) {
      setDraftBeforeEdit({ key: shownDraftKey, draft: shownDraft });
    }
    queue.setEditing(id);
    const { text, links, images, mentions } = item.input;
    updateDraft({ text, links, images, mentions, quote: null });
    inputRef.current?.focus();
  };
  const endEditQueued = () => {
    queue.setEditing(null);
    updateDraft(draftBeforeEdit?.draft ?? EMPTY_DRAFT);
    setDraftBeforeEdit(null);
  };
  // An edit can also end without the user: the conversation closes, or another view takes the prompt.
  useEffect(() => {
    if (!draftBeforeEdit) return;
    const { key, draft } = draftBeforeEdit;
    if (key === shownDraftKey && queue.editing) return;
    setDrafts((current) =>
      changeDraft(current, key, (edited) =>
        key === shownDraftKey
          ? {
              ...withSavedDraft(edited, draft),
              images: [...draft.images, ...edited.images],
            }
          : draft
      )
    );
    setDraftBeforeEdit(null);
  }, [draftBeforeEdit, shownDraftKey, queue.editing, setDrafts]);

  // The cut answer stays as it is; main clears its notice and list mark.
  const dismissCutIn = (conversationId: string) => {
    invoke('agent/dismiss-cut', conversationId).catch((caught) =>
      setError(errorMessage(caught))
    );
  };
  const dismissCut = useStableCallback(() => {
    if (selectedId) dismissCutIn(selectedId);
  });

  const clearContext = () => {
    if (!selectedId) return;
    inputRef.current?.focus();
    invoke('agent/clear-context', selectedId).catch((caught) =>
      setError(errorMessage(caught))
    );
  };

  const queuePrompt = () => {
    queue.add(composedInput());
    updateDraft(EMPTY_DRAFT);
  };

  const send = async () => {
    if (sendInFlight.current) return;
    sendInFlight.current = true;
    try {
      await sendPrompt();
    } finally {
      sendInFlight.current = false;
    }
  };

  const changeConfig = (
    provider: AgentProvider,
    configId: string,
    value: string
  ) => {
    invoke('agent/set-config', provider, configId, value)
      .then((options) =>
        setConfigs((current) => ({ ...current, [provider]: options }))
      )
      .catch((caught) => setError(errorMessage(caught)));
  };

  const changeRuntimeMode = (mode: AgentRuntimeMode) => {
    if (!selectedId) {
      setPickedMode(mode);
      return;
    }
    const conversationId = selectedId;
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? { ...conversation, runtimeMode: mode }
          : conversation
      )
    );
    invoke('agent/set-runtime-mode', conversationId, mode).catch((caught) => {
      setError(errorMessage(caught));
      void reloadConversations();
    });
  };

  const changeMessageTools = (tools: AgentMessageTools) => {
    // The workspace actions the user allows carry over to new conversations; each still asks.
    if (tools.actions.join() !== shown.messageTools.actions.join()) {
      dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { actionGroupsEnabled: tools.actions },
      });
    }
    if (!selectedId) {
      setPickedMessageTools(tools);
      return;
    }
    const conversationId = selectedId;
    setConversations((current) =>
      current.map((conversation) =>
        conversation.id === conversationId
          ? { ...conversation, messageTools: tools }
          : conversation
      )
    );
    invoke('agent/set-message-tools', conversationId, tools).catch((caught) => {
      setError(errorMessage(caught));
      void reloadConversations();
    });
  };

  const stop = () => {
    if (selectedId) {
      queue.pause();
      invoke('agent/cancel', selectedId).catch((caught) =>
        setError(errorMessage(caught))
      );
    }
  };

  const respondToPermission = useStableCallback(
    async (requestId: string, optionId: string | null) => {
      if (!selectedId) return;
      setRespondingRequests((current) => new Set(current).add(requestId));
      try {
        await invoke(
          'agent/respond-to-permission',
          selectedId,
          requestId,
          optionId
        );
      } catch (caught) {
        setError(errorMessage(caught));
      } finally {
        setRespondingRequests((current) => {
          const next = new Set(current);
          next.delete(requestId);
          return next;
        });
      }
    }
  );

  // The question that waits docks above the composer, so the transcript does not repeat it.
  const waitingQuestion = useMemo(() => waitingQuestionOf(entries), [entries]);
  const transcriptEntries = useMemo(
    () =>
      withoutDockedQuestion(
        withoutRevisitedQuestions(entries),
        waitingQuestion
      ),
    [entries, waitingQuestion]
  );
  // The composer is the answer box of a question that takes a typed answer.
  const answersQuestion =
    !!waitingQuestion && takesTypedAnswer(waitingQuestion);

  const status = selectedId ? statuses[selectedId] : undefined;
  // The shared activity knows a turn that started before this view opened.
  const activity = selectedId ? agentActivity[selectedId]?.state : undefined;
  // Until the user continues or dismisses it, a cut answer shows its notice.
  const isCutOpen = canResumeTurns && activity === 'cut';
  // An open cut conversation shows its own notice, so the start notice waits for the list.
  const cuts = isCutOpen
    ? []
    : cutAnswers(shownConversations, agentActivity, canResumeTurns);
  // A turn that waits for a permission is still running; the composer stays busy.
  const isWorking =
    status?.status === 'working' ||
    status?.status === 'starting' ||
    status?.status === 'waiting' ||
    activity === 'working' ||
    activity === 'waiting';
  // During an answer, the prompt waits in the queue when the switch is on.
  // An edited queued prompt goes back to its place, or starts now when no answer runs.
  const sendOrQueue = () => {
    const requestId =
      answersQuestion && permissionRequestId(waitingQuestion?.ref ?? null);
    const answer = text.trim().slice(0, MAX_TYPED_ANSWER_LENGTH);
    if (requestId && answer) {
      respondToPermission(requestId, `${TYPED_ANSWER}:${answer}`);
      updateDraft({ text: '' });
      return;
    }
    const { editing } = queue;
    // After a stop, Send puts the prompt last and the queue goes on from its first prompt.
    if (queue.isPaused && !editing) {
      queuePrompt();
      queue.resume();
      return;
    }
    if (editing) {
      queue.replace(editing, composedInput());
      endEditQueued();
      if (isWorking) return;
      queue.unpause();
      // From the queue, so that a prompt that fails to start goes back there.
      queue.sendNow(editing);
      return;
    }
    queue.unpause();
    if (isWorking && queue.canQueue) queuePrompt();
    else void send();
  };
  const lastPrompt =
    entries.filter(({ kind }) => kind === 'user').pop()?.text ?? null;

  // The turn timer counts each second while the agent works; a new turn starts it at zero.
  const [now, setNow] = useState(() => Date.now());
  const isTurnRunning = status?.status === 'working';
  useLayoutEffect(() => {
    if (!isTurnRunning) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isTurnRunning]);

  const statusLine = (() => {
    if (error) return { text: error, isError: true };
    switch (status?.status) {
      case 'starting':
        return { text: t('agent.status.starting'), isError: false };
      case 'working': {
        const startedAt = turnStartedAt(entries);
        const elapsed = startedAt === undefined ? 0 : now - startedAt;
        return {
          text: t('agent.status.working', {
            time: formatTurnElapsed(elapsed),
          }),
          isError: false,
        };
      }
      case 'error':
        // An error with a kind has its own row in the transcript.
        return status.errorKind
          ? null
          : { text: status.message || t('agent.status.error'), isError: true };
      default:
        return null;
    }
  })();

  // The guide is for Claude Code, also when no agent is ready for a new conversation.
  const needsClaudeCode =
    shownProvider === 'claude' ||
    (!selectedId && providerStatuses.length > 0 && !readyProviders);

  // The user installs the tools first, then connects the workspace.
  const setupStep = (() => {
    if (setupProblem && needsClaudeCode) {
      return (
        <SetupGuide
          // A new problem starts with no message from the last one.
          key={setupProblem}
          problem={setupProblem}
          isChecking={isCheckingSetup}
          onCheckAgain={() => void checkSetup()}
        />
      );
    }
    if (hasCredentials === false && workspaceUrl) {
      return (
        <CredentialsForm
          workspaceUrl={workspaceUrl}
          onSaved={() => setHasCredentials(true)}
        />
      );
    }
    if (accountMismatch) {
      const username = accountMismatch.agentUsername;
      return (
        <Box
          display='flex'
          flexGrow={1}
          alignItems='center'
          justifyContent='center'
          padding={24}
        >
          <States>
            <StatesIcon name='user' />
            <StatesTitle>{t('agent.accountMismatch.title')}</StatesTitle>
            <StatesSubtitle>
              {username
                ? t('agent.accountMismatch.description', { username })
                : t('agent.accountMismatch.descriptionUnknown')}
            </StatesSubtitle>
            <StatesActions>
              <StatesAction onClick={() => setHasCredentials(false)}>
                {t('agent.accountMismatch.connectAgain')}
              </StatesAction>
            </StatesActions>
          </States>
        </Box>
      );
    }
    if (refusal) {
      return (
        <WorkspaceRefusalState
          refusal={refusal}
          onConnectAgain={() => setHasCredentials(false)}
          onCheckAgain={checkAgain}
        />
      );
    }
    return null;
  })();

  if (workspaces.length === 0) {
    return (
      <Box
        display='flex'
        flexGrow={1}
        alignItems='center'
        justifyContent='center'
      >
        <States>
          <StatesIcon name='stars' />
          <StatesTitle>{t('agent.noWorkspaces')}</StatesTitle>
        </States>
      </Box>
    );
  }

  // In the side panel the list covers the conversation, and the header follows which one shows.
  const isPanelList = isNarrow && isListOpen;
  const isPanelConversation = isNarrow && !isListOpen;

  const conversationList = (
    <ConversationList
      workspaces={workspaces}
      workspaceUrl={workspaceUrl}
      onSelectWorkspace={followsWorkspace ? undefined : selectWorkspace}
      conversations={shownConversations}
      scheduledMessages={scheduledMessages}
      onCancelScheduled={({ conversationId, proposalId, text }) => {
        invoke(
          'agent/schedule-proposal',
          conversationId,
          proposalId,
          text,
          null
        ).catch((caught) => setError(errorMessage(caught)));
      }}
      onChangeScheduledTime={({ conversationId, proposalId, text }, sendAt) => {
        invoke(
          'agent/schedule-proposal',
          conversationId,
          proposalId,
          text,
          sendAt
        ).catch((caught) => setError(errorMessage(caught)));
      }}
      selectedId={selectedId}
      onSelect={openConversation}
      onMenu={(id) =>
        invoke('agent/conversation-menu', id).catch((caught) =>
          setError(errorMessage(caught))
        )
      }
      renamingId={renamingId}
      onRename={(id, title) => {
        setRenamingId(null);
        if (!title.trim()) return;
        invoke('agent/rename-conversation', id, title).catch((caught) =>
          setError(errorMessage(caught))
        );
      }}
      onCancelRename={() => setRenamingId(null)}
      onNew={startNewConversation}
      statuses={statuses}
      fill={isNarrow}
      setupStep={setupStep}
      width={shownListWidth}
      tab={listTab}
      onTabChange={setListTab}
      todoList={
        <TodoList
          workspaceUrl={workspaceUrl}
          onAskAgent={(todo) => {
            applyHandOff({
              workspaceUrl: todo.workspaceUrl,
              links: todo.permalink ? [todo.permalink] : [],
              quote: todo.permalink ? undefined : todo.note,
              fresh: true,
            });
          }}
          onReview={(list) => {
            if (!workspaceUrl) return;
            applyHandOff({
              workspaceUrl,
              links: [],
              prompt: list
                ? t('todos.reviewListPrompt', { list: list.name })
                : t('todos.reviewPrompt'),
              fresh: true,
            });
          }}
          onSuggest={() => {
            if (!workspaceUrl) return;
            applyHandOff({
              workspaceUrl,
              links: [],
              prompt: t('todos.suggestions.prompt'),
              fresh: true,
            });
          }}
        />
      }
    />
  );

  return (
    <Hour12Context.Provider value={accountUser?.hour12}>
      {/* The text color a Contextualbar gives its header and content. */}
      <Box
        display='flex'
        flexDirection='row'
        flexGrow={1}
        color='default'
        style={{ minHeight: 0, minWidth: 0, outline: 'none' }}
        ref={viewRef}
        // Focus that leaves the composer, also for another window, ends the pause in the typing.
        onBlur={() => {
          invoke('agent/flush-drafts').catch(() => undefined);
        }}
        // A click on plain text keeps the focus, and with it the keys, in the agent.
        tabIndex={hasRecentKeys ? -1 : undefined}
        onKeyDownCapture={
          hasRecentKeys
            ? (event: KeyboardEvent<HTMLElement>) => {
                if (!handleRecentKeys(event)) return;
                // The focused control can go away with its conversation.
                viewRef.current?.focus();
                inputRef.current?.focus();
              }
            : undefined
        }
      >
        {isListOpen && !isNarrow && (
          <>
            {conversationList}
            <ResizeHandle
              label={t('agent.resizeList')}
              width={shownListWidth}
              min={MIN_LIST_WIDTH}
              max={MAX_LIST_WIDTH}
              edge='end'
              getBox={(handle) => handle.previousElementSibling}
              onDrag={setListDragWidth}
              onResize={(width) =>
                dispatch({ type: AGENT_LIST_RESIZED, payload: width })
              }
            />
          </>
        )}
        <Box
          display='flex'
          flexDirection='column'
          flexGrow={1}
          style={{ minHeight: 0, minWidth: 0 }}
        >
          <AgentHeader
            title={selected?.title}
            tabs={<ListTabs tab={listTab} onTabChange={setListTab} inHeader />}
            isPanelList={isPanelList}
            isPanelConversation={isPanelConversation}
            onOpenList={() => setIsListOpen(true)}
            onNew={startNewConversation}
            actions={
              <>
                {isContextMeterOn && !isNarrow && selectedContext && (
                  <ContextMeter
                    {...selectedContext}
                    isWorking={isWorking}
                    compactShare={compactShare}
                    onClear={clearContext}
                  />
                )}
                {!isPanelList && selected?.scheduledTaskId && (
                  <Box
                    is='span'
                    role='img'
                    display='flex'
                    color='hint'
                    title={t('agent.scheduledMark')}
                    aria-label={t('agent.scheduledMark')}
                    data-qa='agent-scheduled-mark'
                  >
                    <Icon name='clock' size='x20' />
                  </Box>
                )}
                {!isPanelList && selected?.keptOut && (
                  <Box
                    is='span'
                    role='img'
                    display='flex'
                    color='hint'
                    title={t('agent.conversationMenu.keptOut')}
                    aria-label={t('agent.conversationMenu.keptOut')}
                    data-qa='agent-kept-out-mark'
                  >
                    <Icon name='eye-off' size='x20' />
                  </Box>
                )}
                {headerActions}
              </>
            }
          />
          {hasConversationInstructions &&
            !isPanelList &&
            !setupStep &&
            selected?.instructions && (
              // Below the header, so the title keeps its width.
              <ConversationInstructionsChip
                onClick={() => setInstructionsId(selected.id)}
              />
            )}
          {!setupStep && (
            <CutNotice
              cuts={cuts}
              onOpen={openConversation}
              onResumeAll={() =>
                cuts.forEach(({ conversation }) =>
                  continueTurnIn(conversation.id)
                )
              }
              onDismiss={() =>
                cuts.forEach(({ conversation }) =>
                  dismissCutIn(conversation.id)
                )
              }
            />
          )}
          <Box
            display='flex'
            flexDirection='column'
            flexGrow={1}
            position='relative'
            style={{ minHeight: 0 }}
          >
            {setupStep ? (
              <Box flexGrow={1} style={{ overflowY: 'auto', minHeight: 0 }}>
                {setupStep}
              </Box>
            ) : (
              <>
                {hasConversationInstructions &&
                  selected &&
                  instructionsId === selected.id && (
                    <ConversationInstructions
                      key={selected.id}
                      instructions={selected.instructions}
                      room={
                        hasRoomInstructions && workspaceUrl && openRoom
                          ? {
                              workspaceUrl,
                              view: openRoom,
                              onError: setError,
                            }
                          : undefined
                      }
                      onSave={saveInstructions}
                      onCancel={() => setInstructionsId(null)}
                    />
                  )}
                {selectedId ? (
                  <CanEditPromptContext.Provider
                    value={isDraftEmpty(shownDraft)}
                  >
                    <TranscriptLog
                      conversationId={selectedId}
                      workspaceUrl={workspaceUrl}
                      entries={transcriptEntries}
                      agent={selected?.agent ?? shownProvider}
                      user={accountUser}
                      isWorking={isWorking}
                      respondingRequests={respondingRequests}
                      onRespondToPermission={respondToPermission}
                      onReply={replyWithQuote}
                      onError={setError}
                      onEditPrompt={editPrompt}
                      onContinue={isCutOpen ? continueTurn : undefined}
                      onDismiss={isCutOpen ? dismissCut : undefined}
                      onRetry={canRetryFailed ? retryFailed : undefined}
                      onChooseModel={openModelPicker}
                      canFind={canFind}
                      isShown={isVisible && !isPanelList}
                      findRequest={
                        findRequest?.conversationId === selectedId
                          ? findRequest
                          : null
                      }
                    />
                  </CanEditPromptContext.Provider>
                ) : (
                  <Box
                    display='flex'
                    flexGrow={1}
                    justifyContent='center'
                    padding={24}
                    // A short window scrolls the prompts and keeps the composer in view.
                    style={{
                      alignItems: 'safe center',
                      overflowY: 'auto',
                      minHeight: 0,
                    }}
                  >
                    {/* A long conversation title must not widen the view past a narrow panel. */}
                    <States style={{ minWidth: 0 }}>
                      <StatesIcon name='stars' />
                      <StatesTitle>
                        {t('agent.empty.title', {
                          workspace:
                            workspaces.find(({ url }) => url === workspaceUrl)
                              ?.title ?? '',
                        })}
                      </StatesTitle>
                      <StatesSubtitle>
                        {t('agent.empty.description')}
                      </StatesSubtitle>
                      <RelatedConversations
                        conversations={shownConversations}
                        link={view?.link}
                        onSelect={openConversation}
                      />
                      {starterPrompts.length > 0 && (
                        <Box
                          display='flex'
                          flexWrap='wrap'
                          justifyContent='center'
                          gap={8}
                          marginBlockStart={16}
                        >
                          {starterPrompts.map((prompt) => (
                            <Chip
                              key={prompt}
                              renderDismissSymbol={() => null}
                              // The chip's fixed height would let a wrapped prompt spill out.
                              style={{ height: 'auto', paddingBlock: 4 }}
                              onClick={() => {
                                updateDraft({ text: prompt });
                                inputRef.current?.focus();
                              }}
                            >
                              {/* A long prompt wraps instead of ending in an ellipsis. */}
                              <Box is='span' style={{ whiteSpace: 'normal' }}>
                                {prompt}
                              </Box>
                            </Chip>
                          ))}
                        </Box>
                      )}
                    </States>
                  </Box>
                )}
                {isPlanListOn && selectedPlan && selectedPlan.length > 0 && (
                  <PlanList steps={selectedPlan} />
                )}
                {statusLine && (
                  <Box
                    display='flex'
                    alignItems='center'
                    gap={8}
                    paddingInline={24}
                    paddingBlock={4}
                    fontScale='c1'
                    color={statusLine.isError ? 'danger' : 'hint'}
                    role='status'
                  >
                    {!statusLine.isError && <Throbber size='x8' inheritColor />}
                    {statusLine.text}
                  </Box>
                )}
                {waitingQuestion && (
                  <QuestionCard
                    key={waitingQuestion.ref}
                    entry={waitingQuestion}
                    isResponding={respondingRequests.has(
                      permissionRequestId(waitingQuestion.ref) ?? ''
                    )}
                    onRespond={respondToPermission}
                  />
                )}
                <Composer
                  meter={
                    isContextMeterOn &&
                    isPanelConversation &&
                    selectedContext && (
                      <ContextMeter
                        {...selectedContext}
                        isCompact
                        isWorking={isWorking}
                        compactShare={compactShare}
                        onClear={clearContext}
                      />
                    )
                  }
                  text={text}
                  onTextChange={(next) => updateDraft({ text: next })}
                  suggestion={suggestions.get(selectedId)}
                  lastPrompt={lastPrompt}
                  view={view}
                  onRemoveView={removeView}
                  removedView={removedView}
                  onRestoreView={restoreView}
                  links={links}
                  onRemoveLink={(link) =>
                    updateDraft((draft) => ({
                      links: draft.links.filter((item) => item !== link),
                    }))
                  }
                  quote={quote}
                  onRemoveQuote={() => updateDraft({ quote: null })}
                  images={images}
                  onImagesChange={(change) =>
                    updateDraft((draft) => ({
                      images:
                        typeof change === 'function'
                          ? change(draft.images)
                          : change,
                    }))
                  }
                  provider={shownProvider}
                  providerStatuses={providerStatuses}
                  isProviderLocked={!!selectedId}
                  conversationId={selectedId}
                  onProviderChange={setPickedProvider}
                  runtimeMode={shownMode}
                  onRuntimeModeChange={changeRuntimeMode}
                  messageTools={shown.messageTools}
                  onMessageToolsChange={changeMessageTools}
                  configs={configs}
                  onConfigChange={changeConfig}
                  onError={setError}
                  onMention={(mention) =>
                    updateDraft((draft) => ({
                      mentions: draft.mentions.some(
                        ({ kind, id }) =>
                          kind === mention.kind && id === mention.id
                      )
                        ? draft.mentions
                        : [...draft.mentions, mention],
                    }))
                  }
                  workspaceUrl={workspaceUrl}
                  isWorking={isWorking}
                  answersQuestion={answersQuestion}
                  disabled={hasCredentials !== true || isReadingMessages}
                  canQueue={queue.canQueue}
                  queued={queue.shown}
                  queuePaused={queue.isPaused}
                  onResumeQueue={queue.resume}
                  onEditQueued={editQueued}
                  editingQueued={queue.editing}
                  onCancelEditQueued={endEditQueued}
                  onMoveQueued={queue.move}
                  onRemoveQueued={queue.remove}
                  onSendNowQueued={queue.sendNow}
                  onSend={sendOrQueue}
                  onStop={stop}
                  inputRef={inputRef}
                  modelButtonRef={modelButtonRef}
                />
              </>
            )}
            {/* In the side panel the list covers the conversation, which stays mounted under it. */}
            {isPanelList && (
              <Box
                position='absolute'
                backgroundColor='room'
                style={{ inset: 0, zIndex: 1 }}
              >
                {conversationList}
              </Box>
            )}
          </Box>
        </Box>
      </Box>
    </Hour12Context.Provider>
  );
};
