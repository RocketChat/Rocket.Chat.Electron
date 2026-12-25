import type { AnyAction } from 'redux';

import type {
  AgentConversation,
  AgentConversationMatch,
  AgentEntry,
  AgentHandOff,
  AgentConfigOption,
  AgentDraft,
  AgentDraftMode,
  AgentImageResolution,
  AgentMention,
  AgentMessagePreview,
  AgentMessageTools,
  AgentOAuthConsent,
  AgentUserCard,
  AgentPanelEvent,
  AgentPromptInput,
  AgentQueuedPrompt,
  AgentProvider,
  AgentProviderDetails,
  AgentProviderStatus,
  AgentRuntimeMode,
  AgentScheduledMessage,
  AgentScheduledTaskRun,
  AgentSetupProblem,
  AgentSkill,
  AgentSkillDraft,
  AgentWorkspaceRefusal,
} from '../agent/common';
import type { Download } from '../downloads/common';
import type {
  E2EESearchServerSettings,
  E2EESearchSettings,
  E2EESearchSettingsPatch,
} from '../e2eeSearch/types';
import type { OutlookEventsResponse } from '../outlookCalendar/type';
import type { MediaCaptureState, Server } from '../servers/common';
import type { TelephonyDiagnostics } from '../telephony/diagnostics';
import type { NamedList, NewTodo, Todo, TodoChanges } from '../todos/common';
import type {
  UiPreviewHistoryResult,
  UiPreviewResult,
} from '../ui/main/serverView/uiPreview';
import type { SystemIdleState } from '../userPresence/common';

type ChannelToArgsMap = {
  'redux/get-initial-state': () => unknown;
  'redux/action-dispatched': (action: AnyAction) => void;
  'servers/fetch-info': (urlHref: string) => [urlHref: string, version: string];
  'notifications/fetch-icon': (urlHref: string) => string;
  'power-monitor/get-system-idle-state': (
    idleThreshold: number
  ) => SystemIdleState;
  'downloads/open-file': (itemId: Download['itemId']) => void;
  'downloads/preview-file': (itemId: Download['itemId']) => void;
  'downloads/show-in-folder': (itemId: Download['itemId']) => void;
  'downloads/copy-link': (itemId: Download['itemId']) => void;
  'downloads/pause': (itemId: Download['itemId']) => void;
  'downloads/resume': (itemId: Download['itemId']) => void;
  'downloads/cancel': (itemId: Download['itemId']) => void;
  'downloads/retry': (itemId: Download['itemId']) => 'unavailable' | void;
  'downloads/remove': (itemId: Download['itemId']) => void;
  'certificatesManager/remove': (domain: string) => void;
  'server-view/get-url': () => Server['url'] | undefined;
  'ui-preview/apply': (
    serverUrl: Server['url'],
    input: string
  ) => UiPreviewResult;
  'ui-preview/restore': (serverUrl: Server['url']) => void;
  'ui-preview/add': (input: string) => UiPreviewHistoryResult;
  'ui-preview/refresh': (input: string) => UiPreviewHistoryResult;
  'server-view/ready': () => void;
  'dictation/is-available': () => {
    available: boolean;
    shortcut: string;
    labels: {
      listening: string;
      transcribing: string;
      failed: string;
      micBlocked: string;
      copied: string;
    };
  };
  'dictation/transcribe': (pcm: Float32Array) => string;
  'dictation/is-shortcut-taken': (accelerator: string) => boolean;
  'dictation/copy': (text: string) => void;
  'server-view/open-url-on-browser': (url: string) => void;
  'server-view/take-pending-conference': () => string | null;
  'video-call-window/open-window': (
    url: string,
    options?: {
      providerName?: string;
    }
  ) => void;
  'video-call-window/open-url': (url: string) => void;
  'video-call-window/open-in-main-window': (path: string) => void;
  'video-call-window/open-screen-picker': () => { success: boolean };
  'video-call-window/screen-sharing-source-responded': (source: string) => void;
  'video-call-window/screen-recording-is-permission-granted': () => boolean;
  'video-call-window/close-requested': () => { success: boolean };
  'video-call-window/open-webview-dev-tools': () => boolean;
  'video-call-window/handshake': () => { success: boolean; timestamp: number };
  'video-call-window/renderer-ready': () => { success: boolean };
  'video-call-window/request-url': () => {
    success: boolean;
    url: string | null;
    autoOpenDevtools: boolean;
    partition?: string;
  };
  'video-call-window/url-received': () => { success: boolean };
  'video-call-window/webview-created': () => { success: boolean };
  'video-call-window/webview-loading': () => { success: boolean };
  'video-call-window/webview-ready': () => { success: boolean };
  'video-call-window/webview-failed': (error: string) => { success: boolean };
  'video-call-window/get-language': () => {
    success: boolean;
    language: string;
  };
  'video-call-window/prewarm-capturer-cache': () => {
    success: boolean;
  };
  'video-call-window/media-capture-changed': (state: MediaCaptureState) => void;
  'jitsi-desktop-capturer-get-sources': (
    args: [options: Electron.SourcesOptions, jitsiDomain: string]
  ) => Electron.DesktopCapturerSource[];
  'desktop-capturer-get-sources': (
    options: Electron.SourcesOptions
  ) => Electron.DesktopCapturerSource[];
  'outlook-calendar/get-events': (date: Date) => OutlookEventsResponse;
  'outlook-calendar/set-exchange-url': (url: string, userId: string) => void;
  'outlook-calendar/has-credentials': () => boolean;
  'outlook-calendar/clear-credentials': () => void;
  'outlook-calendar/set-user-token': (token: string, userId: string) => void;
  'agent/list-conversations': (workspaceUrl?: string) => AgentConversation[];
  'agent/search-conversations': (
    workspaceUrl: string,
    term: string
  ) => AgentConversationMatch[];
  'agent/create-conversation': (
    workspaceUrl: string,
    title: string,
    provider: AgentProvider,
    runtimeMode: AgentRuntimeMode,
    messageTools: AgentMessageTools,
    /** The room or thread that the user starts it in, whose default instructions it gets. */
    roomLink?: string
  ) => AgentConversation;
  'agent/set-runtime-mode': (
    conversationId: string,
    runtimeMode: AgentRuntimeMode
  ) => void;
  'agent/set-message-tools': (
    conversationId: string,
    messageTools: AgentMessageTools
  ) => void;
  'agent/provider-status': (refresh?: boolean) => AgentProviderStatus[];
  'agent/provider-details': (provider: AgentProvider) => AgentProviderDetails;
  'agent/last-provider-details': (
    provider: AgentProvider
  ) => AgentProviderDetails | null;
  'agent/conversation-menu': (conversationId: string) => void;
  'agent/rename-conversation': (conversationId: string, title: string) => void;
  'agent/set-instructions': (conversationId: string, text: string) => void;
  /** The user's default instructions for the room that the link opens, or null. */
  'agent/room-instructions': (
    workspaceUrl: string,
    link: string
  ) => string | null;
  /** Saves the default instructions of a room, and answers what is saved; empty text removes them. */
  'agent/set-room-instructions': (
    workspaceUrl: string,
    link: string,
    text: string
  ) => string | null;
  /** The conversation a view shows to the user, or null while the view is hidden. */
  'agent/view-conversation': (conversationId: string | null) => void;
  'agent/dismiss-cut': (conversationId: string) => void;
  'agent/clear-context': (conversationId: string) => void;
  'agent/get-entries': (conversationId: string) => AgentEntry[];
  'agent/prompt': (
    conversationId: string,
    input: AgentPromptInput,
    /** The queued prompt that starts; a second start of the same one sends nothing. */
    queuedId?: string
  ) => { ok: true } | { ok: false; error: string };
  /** The queued prompts that the last view saved, in their order. */
  'agent/get-queue': (conversationId: string) => AgentQueuedPrompt[];
  'agent/save-queue': (
    conversationId: string,
    prompts: AgentQueuedPrompt[]
  ) => void;
  /** The draft with this `draftKey`; it fails unless its user is logged in to the workspace. */
  'agent/get-draft': (key: string) => AgentDraft | null;
  /** Each change of a draft; null once it is sent or empty. */
  'agent/save-draft': (key: string, draft: AgentDraft | null) => void;
  /** Writes the changed drafts to the disk without the pause that a key press waits for. */
  'agent/flush-drafts': () => void;
  /** The skills that `/` offers in the composer, then the commands of the conversation's agent. */
  'agent/list-skills': (conversationId: string | null) => AgentSkill[];
  /** Shows the folder where the user keeps their own skills. */
  'agent/open-skills-folder': () => void;
  /** Runs a scheduled task now in a new conversation; false when no workspace is connected. */
  'agent/run-scheduled-task': (taskId: string) => boolean;
  'agent/scheduled-task-runs': () => Record<string, AgentScheduledTaskRun>;
  'agent/open-conversation': (conversationId: string) => void;
  /** Adds one of the user's MCP servers; the token stays in the main process, encrypted. Gives why it cannot. */
  'agent/add-mcp-server': (server: {
    name: string;
    url: string;
    token: string;
  }) => 'name' | 'taken' | 'url' | 'insecure' | 'full' | undefined;
  /** Deletes one of the user's MCP servers and its token. */
  'agent/delete-mcp-server': (id: string) => void;
  /** Opens a conversation that writes "How I work" from the user's own messages. */
  'agent/write-about-user': () => void;
  /** Adds the rooms where the user wrote most to the question which ones the agent reads. */
  'agent/load-about-user-rooms': (conversationId: string) => void;
  /** Answers that question, the app reads the messages, up to a year of them with `isDeep`, and the agent starts. */
  'agent/start-about-user': (
    conversationId: string,
    mentions: AgentMention[],
    isDeep: boolean
  ) => void;
  /** Ends that reading early; the agent starts with the messages read so far. */
  'agent/stop-about-user-reading': (conversationId: string) => void;
  'agent/save-about-user': (
    conversationId: string,
    id: string,
    text: string
  ) => void;
  /** Saves a note that the agent proposed, as the user left it on its card. */
  'agent/save-note': (conversationId: string, id: string, text: string) => void;
  /** False when a skill or a command already has the name. */
  'agent/save-skill': (
    conversationId: string,
    id: string,
    skill: AgentSkillDraft
  ) => boolean;
  'agent/search-mentions': (
    workspaceUrl: string,
    kind: AgentMention['kind'],
    term: string
  ) => AgentMention[];
  /** The name of the open direct message or omnichannel room; null when unknown. */
  'agent/view-label': (workspaceUrl: string, link: string) => string | null;
  /** The message that a link of the workspace points at; null when it cannot be read. */
  'agent/message-preview': (
    workspaceUrl: string,
    link: string
  ) => AgentMessagePreview | null;
  'agent/mention-avatar': (
    workspaceUrl: string,
    mention: AgentMention
  ) => string | null;
  /**
   * The token's user, who writes the prompts, with the avatar as a data URL.
   * `realNames` is true when the workspace shows people by their full name.
   * `hour12` is the clock that the user chose in the workspace, if any.
   */
  'agent/account-user': (workspaceUrl: string) => {
    username: string;
    name?: string;
    avatar: string | null;
    realNames: boolean;
    hour12?: boolean;
  } | null;
  'agent/user-card': (
    conversationId: string,
    username: string
  ) => AgentUserCard | null;
  'agent/stored-user-card': (
    conversationId: string,
    username: string
  ) => AgentUserCard | null;
  'agent/seen-people': (
    conversationId: string
  ) => { username: string; name?: string }[];
  'agent/get-config': (provider: AgentProvider) => AgentConfigOption[];
  'agent/set-config': (
    provider: AgentProvider,
    configId: string,
    value: string
  ) => AgentConfigOption[];
  'agent/cancel': (conversationId: string, sentNow?: string) => void;
  'agent/respond-to-permission': (
    conversationId: string,
    requestId: string,
    optionId: string | null
  ) => void;
  /** Puts a text on a proposal card for a room; nothing is sent. */
  'agent/propose-text': (
    conversationId: string,
    roomId: string,
    text: string
  ) => void;
  /** Runs a workspace action that the agent asked for; the card shows the result. */
  'agent/approve-action': (conversationId: string, actionId: string) => void;
  'agent/deny-action': (conversationId: string, actionId: string) => void;
  'agent/send-proposal': (
    conversationId: string,
    proposalId: string,
    text: string
  ) => void;
  /** Keeps the message to send at `sendAt`, in ms; null cancels that. */
  'agent/schedule-proposal': (
    conversationId: string,
    proposalId: string,
    text: string,
    sendAt: number | null
  ) => void;
  /** The user's messages that wait for their time or missed it, the earliest first. */
  'agent/scheduled-messages': (workspaceUrl: string) => AgentScheduledMessage[];
  'agent/draft-proposal': (
    conversationId: string,
    proposalId: string,
    text: string,
    mode: AgentDraftMode
  ) => { conflict: string } | null;
  'agent/check-setup': () => AgentSetupProblem | null;
  'agent/install-claude-code': () => { ok: boolean; output: string };
  'agent/open-claude-login': () => void;
  /** Asks the user for a folder; null when they cancel. */
  'agent/choose-folder': () => string | null;
  'agent/has-credentials': (workspaceUrl: string) => boolean;
  'agent/account-mismatch': (
    workspaceUrl: string
  ) => { agentUsername: string | null } | null;
  /** Why the workspace refuses the agent of the saved token; null when it lets it in. */
  'agent/workspace-access': (
    workspaceUrl: string
  ) => AgentWorkspaceRefusal | null;
  /** Registers the agent as an OAuth client and reads what the consent shows. */
  'agent/oauth-consent': (
    workspaceUrl: string
  ) => { ok: true; consent: AgentOAuthConsent } | { ok: false; error: string };
  /** Gives the consent the user gave in the agent view and saves the token. */
  'agent/connect-oauth': (
    workspaceUrl: string
  ) => { ok: true } | { ok: false; error: string };
  /** Deletes the agent's authorization for the workspace from this computer. */
  'agent/revoke-access': (workspaceUrl: string) => void;
  'agent/event': (event: AgentPanelEvent) => void;
  'agent/hand-off': (handOff: AgentHandOff) => void;
  'agent/attach-view': () => AgentHandOff | null;
  'agent/resolve-image': (
    conversationId: string,
    src: string,
    approved: boolean
  ) => AgentImageResolution;
  'agent/save-image': (dataUrl: string, name: string) => boolean;
  /** A link clicked in an answer: a workspace link opens in that workspace's view. */
  'agent/open-link': (href: string) => void;
  /** The To-do items of all workspaces. */
  'todos/list': () => Todo[];
  /** The lists the user made, by name. */
  'todos/lists': () => NamedList[];
  /** Makes a list, or renames the list with this ID. A name in use gives the list that has it. */
  'todos/save-list': (id: string | null, name: string) => NamedList | null;
  /** Removes the list; its items go back to the Inbox. */
  'todos/remove-list': (id: string) => void;
  'todos/add': (todo: Omit<NewTodo, 'createdBy'>) => Todo;
  /** Null when the item no longer exists. */
  'todos/update': (id: string, changes: TodoChanges) => Todo | null;
  'todos/remove': (id: string) => void;
  /** Shows the item's message in its workspace. */
  'todos/open': (id: string) => void;
  'agent/image-context-menu': (
    dataUrl: string,
    name: string,
    x: number,
    y: number,
    svgAsPng: string | null
  ) => void;
  'browser/open-url': (url: string) => void;
  'document-viewer/open-window': (
    url: string,
    format: string,
    options: any
  ) => void;
  'document-viewer/fetch-content': (url: string, serverUrl: string) => string;
  'log-viewer-window/open-window': () => void;
  'log-viewer-window/close-requested': () => void;
  'log-viewer-window/select-log-file': () => {
    success: boolean;
    filePath?: string;
    fileName?: string;
    canceled?: boolean;
    error?: string;
  };
  'log-viewer-window/read-logs': (options?: {
    filePath?: string;
    limit?: number | 'all';
  }) => {
    success: boolean;
    logs?: string;
    filePath?: string;
    fileName?: string;
    isDefaultLog?: boolean;
    lastModifiedTime?: number;
    error?: string;
  };
  'log-viewer-window/stat-log': (options?: { filePath?: string }) => {
    success: boolean;
    lastModifiedTime?: number;
    size?: number;
    error?: string;
  };
  'log-viewer-window/read-logs-tail': (options: {
    fromByte: number;
    filePath?: string;
  }) => {
    success: boolean;
    logs?: string;
    newSize?: number;
    lastModifiedTime?: number;
    error?: string;
  };
  'log-viewer-window/reveal-log-file': (options?: { filePath?: string }) => {
    success: boolean;
    error?: string;
  };
  'log-viewer-window/confirm-clear-logs': () => boolean;
  'log-viewer-window/clear-logs': () => { success: boolean; error?: string };
  'log-viewer-window/save-logs': (options: {
    content: string;
    defaultFileName: string;
  }) => {
    success: boolean;
    filePath?: string;
    canceled?: boolean;
    error?: string;
  };
  'log-viewer-window/get-server-mapping': () => {
    success: boolean;
    mapping: Record<string, string>;
  };
  'settings-window/open-window': () => void;
  'settings-window/close-requested': () => void;
  'settings-window/confirm-remove-certificate': (domain: string) => boolean;
  'settings-window/reset-window-bounds': () => void;
  'e2ee-search-settings/get': () => E2EESearchServerSettings[];
  'e2ee-search-settings/update': (
    serverUrl: string,
    userId: string,
    patch: E2EESearchSettingsPatch
  ) => E2EESearchSettings;
  'downloads-window/open-window': () => void;
  'downloads-window/close-requested': () => void;
  'downloads-window/confirm-clear-all': () => boolean;
  'document-viewer-window/close-requested': () => void;
  'document-viewer-window/open-link': (url: string) => void;
  'document-viewer-window/save-document': (
    url: string,
    server: string
  ) => {
    success: boolean;
    canceled?: boolean;
    error?: string;
  };
  'secondary-window/minimize': () => void;
  'secondary-window/toggle-maximize': () => void;
  'secondary-window/close': () => void;
  'secondary-window/is-maximized': () => boolean;
  'screen-picker/open': () => void;
  'screen-picker/source-responded': (sourceId: string | null) => void;
  'screen-picker/screen-recording-is-permission-granted': () => boolean;
  'screen-picker/open-url': (url: string) => void;
  'telephony/get-diagnostics': () => TelephonyDiagnostics;
  'presence/change-requested': (
    status: NonNullable<Server['presence']>,
    statusText?: string,
    customStatusId?: string
  ) => void;
};

export type Channel = keyof ChannelToArgsMap;
export type Handler<N extends Channel> = ChannelToArgsMap[N];
