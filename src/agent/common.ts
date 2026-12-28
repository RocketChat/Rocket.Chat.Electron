import type { Server } from '../servers/common';
import type { ParsedLink } from '../servers/messageLinks';
import { parseWorkspaceLink } from '../servers/messageLinks';

/**
 * How the agent reads a workspace: an OAuth access token and what renews it. Each secret is
 * encrypted with the OS keychain, in base64.
 */
export type AgentCredentials = {
  userId: string;
  token: string;
  oauth: {
    refreshToken: string;
    /** When the access token stops working, in milliseconds since the epoch. */
    expiresAt: number;
    clientId: string;
    clientSecret: string;
  };
};

export const AGENT_CREDENTIALS_SAVED = 'agent/credentials-saved';
export const AGENT_ACTIVITY_CHANGED = 'agent/activity-changed';
export const AGENT_SETTINGS_CHANGED = 'agent/settings-changed';
/** A watch whose room the agent cannot read, after a few refused checks in a row; in memory only. */
export const AGENT_WATCH_UNREADABLE_CHANGED = 'agent/watch-unreadable-changed';

/** The coding agents that the panel can run, each one installed by the user. */
export const AGENT_PROVIDERS = ['claude', 'codex', 'grok', 'opencode'] as const;
export type AgentProvider = (typeof AGENT_PROVIDERS)[number];

export const AGENT_PROVIDER_NAMES: Record<AgentProvider, string> = {
  claude: 'Claude Agent',
  codex: 'Codex',
  grok: 'Grok',
  opencode: 'OpenCode',
};

/** The program that the user installs for each agent, for the texts about its setup. */
export const AGENT_PROGRAM_NAMES: Record<AgentProvider, string> = {
  ...AGENT_PROVIDER_NAMES,
  claude: 'Claude Code',
};

/** How much the agent may do before it asks the user, from the strictest to the freest. */
export const AGENT_RUNTIME_MODES = [
  'approval-required',
  'auto-accept-edits',
  'auto',
  'full-access',
] as const;
export type AgentRuntimeMode = (typeof AGENT_RUNTIME_MODES)[number];

/** The modes each agent can run in. Grok has no mode that only accepts edits. */
export const PROVIDER_RUNTIME_MODES: Record<
  AgentProvider,
  readonly AgentRuntimeMode[]
> = {
  claude: AGENT_RUNTIME_MODES,
  codex: AGENT_RUNTIME_MODES,
  grok: ['approval-required', 'auto', 'full-access'],
  opencode: AGENT_RUNTIME_MODES,
};

/** The agents whose access modes make them ask before a tool call: only these may send as the user or run unwatched. */
export const ASKS_BEFORE_TOOLS: readonly AgentProvider[] = [
  'claude',
  'codex',
  'opencode',
];

export type AgentProviderSettings = {
  enabled: boolean;
  /** The agent's executable; empty means the one found on PATH. */
  binaryPath: string;
  /** The agent's own configuration folder (CLAUDE_CONFIG_DIR, CODEX_HOME); empty means its default. Grok and OpenCode have none. */
  homePath: string;
  /** More arguments for the agent, as the user types them in a terminal. Grok and OpenCode have none. */
  launchArgs: string;
  /**
   * Load the user's own setup (CLAUDE.md, settings, hooks, skills, plugins). Only Claude Code has
   * the setting, off when absent. False keeps it out of Codex too, for a run that nobody watches.
   */
  userSetup?: boolean;
};

/** A folder of code on this computer that the agent can read, with what it holds in the user's words. */
export type AgentCodeFolder = { path: string; about: string };

/** A summary of what waits for the user, which the app asks an agent for each weekday. */
export type AgentDailyBrief = {
  enabled: boolean;
  /** The local time to start, as HH:MM. */
  time: string;
  /** The workspace it reads; absent means the first one that the agent is connected to. */
  workspaceUrl?: string;
  /** When the user last changed these settings, so a time that already passed waits a day. */
  since: number;
};

/** A prompt or a `/skill` that the app runs in a new conversation on the chosen days and time. */
export type AgentScheduledTask = {
  id: string;
  prompt: string;
  /** The days of the week to run, 0 for Sunday as `Date.getDay` counts. */
  days: number[];
  /** The local time to start, as HH:MM. */
  time: string;
  paused?: boolean;
  /** When the user added or resumed the task, so a time that already passed waits a day. */
  since: number;
  /** A check-in: the agent reads the unread mentions, and the user hears only of an urgent answer. */
  onlyUrgent?: boolean;
  /** Runs again every this many hours after `time`, until midnight; absent means once a day. */
  everyHours?: number;
  /** The workspace it runs in; absent means the first one that the agent is connected to. */
  workspaceUrl?: string;
};

/** The name of a scheduled task, also the title of its runs: the first line of its prompt. */
export const taskTitle = ({ prompt }: Pick<AgentScheduledTask, 'prompt'>) =>
  prompt.trim().split('\n')[0].slice(0, 80);

/** The repeats that the add form offers, in hours. */
export const TASK_REPEAT_HOURS = [1, 2, 4, 8];

/** The start times of a task on the date of `day`: its time, then every `everyHours` hours until midnight. */
export const taskSlots = (
  { time, everyHours }: Pick<AgentScheduledTask, 'time' | 'everyHours'>,
  day: Date
) => {
  const [hours, minutes] = time.split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return [];
  const step = everyHours && everyHours > 0 ? everyHours : 24;
  const slots: Date[] = [];
  for (let hour = hours; hour < 24; hour += step) {
    slots.push(new Date(new Date(day).setHours(hour, minutes, 0, 0)));
  }
  return slots;
};

/** The last conversation that a scheduled task started, and how its answer ended. */
export type AgentScheduledTaskRun = {
  conversationId: string;
  at: number;
  /** A check-in answer is `urgent` (notified) or `quiet` (no notification). */
  result: 'running' | 'answered' | 'failed' | 'urgent' | 'quiet';
};

/** A room that the agent watches for the user: a new message that matches wakes it. */
// The active watches of one workspace, with room under its default limit of 10 reads a minute.
export const MAX_WATCHES = 8;

export type AgentWatch = {
  id: string;
  workspaceUrl: string;
  /** The conversation that the watch wakes, where the user approved it. */
  conversationId: string;
  roomId: string;
  /** The room's name, as the workspace named it when the user approved the watch. */
  roomName: string;
  /** A word or phrase that a message must contain, in any case. */
  keyword?: string;
  /** A message must mention the user. */
  mention?: boolean;
  /** The room is the user's DM with themselves, where their own messages count. */
  selfRoom?: boolean;
  paused?: boolean;
  /** Messages sent before this time never wake the watch. */
  since: number;
};

/** Daily hours, 'HH:mm' in local time; an end before the start goes past midnight. */
export type AgentQuietHours = {
  enabled: boolean;
  start: string;
  end: string;
};

/** An MCP server of the user's own that each new conversation gets next to the workspace. */
export type AgentMcpServer = {
  id: string;
  /** Letters, digits, `_` and `-`; the agent names its tools after it. */
  name: string;
  /** The server's HTTP URL. */
  url: string;
  enabled: boolean;
  /** A token is saved for it in the main process; the token itself never leaves there. */
  hasToken?: boolean;
};

// The app's own workspace server; its tools skip the permission question by this name.
const RESERVED_MCP_SERVER_NAME = 'rocketchat_desktop';

/** The most MCP servers of the user's own that the list holds. */
export const MAX_MCP_SERVERS = 20;

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** Why a new MCP server cannot be added, or undefined when it can. */
export const mcpServerProblem = (
  servers: AgentMcpServer[],
  name: string,
  url: string,
  withToken = false
): 'name' | 'taken' | 'url' | 'insecure' | 'full' | undefined => {
  if (servers.length >= MAX_MCP_SERVERS) return 'full';
  const toolPrefix = `${name.toLowerCase().replace(/-/g, '_')}_`;
  // A name like the app's own would let its tools skip the permission question. OpenCode names a
  // tool `<server>_<tool>`, so a name that starts `rocketchat_desktop_` (rocketchat) is refused too.
  if (
    !/^[A-Za-z0-9_-]{1,32}$/.test(name) ||
    toolPrefix.startsWith(RESERVED_MCP_SERVER_NAME) ||
    `${RESERVED_MCP_SERVER_NAME}_`.startsWith(toolPrefix)
  )
    return 'name';
  if (
    servers.some((server) => server.name.toLowerCase() === name.toLowerCase())
  )
    return 'taken';
  try {
    if (url.length > 2048) return 'url';
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'http:' && protocol !== 'https:') return 'url';
    // Over plain http, anyone on the network path could read the token.
    if (withToken && protocol === 'http:' && !LOOPBACK_HOSTS.includes(hostname))
      return 'insecure';
  } catch {
    return 'url';
  }
  return undefined;
};

export type AgentSettings = {
  /** The folder where the agent runs; empty means the agent's own folder. */
  workingFolder: string;
  /** The folders of code that the agent checks for questions about their projects. */
  codeFolders: AgentCodeFolder[];
  /** How the user works and writes, in their own words; each new conversation starts with it. */
  aboutUser?: string;
  /** When `aboutUser` last changed, in ms; absent for a text saved before dates were kept. */
  aboutUserSavedAt?: number;
  /** Whether the agent suggests the user's next message; it costs one more request for each answer. */
  suggestReplies?: boolean;
  /** The morning brief; off when absent. */
  dailyBrief?: AgentDailyBrief;
  /** The prompts a new conversation offers, one per entry; absent means the translated defaults. */
  starterPrompts?: string[];
  providers: Record<AgentProvider, AgentProviderSettings>;
  /** The agent and the mode of a new conversation. */
  defaultProvider: AgentProvider;
  defaultRuntimeMode: AgentRuntimeMode;
  /** The models the user starred in the model picker, by agent and model value. */
  favoriteModels?: { provider: AgentProvider; model: string }[];
  /** Whether the panel has the To-do list; off keeps its items but hides them from the user and the agents. */
  todosEnabled: boolean;
  /** The message tools of a new conversation: whether its agent can save a draft by itself. */
  draftToolEnabled: boolean;
  /** The message tools of a new conversation: whether its agent can send by itself. */
  sendToolEnabled: boolean;
  /** The groups of workspace actions that a new conversation allows. */
  actionGroupsEnabled: AgentActionGroup[];
  /** Experiment: Send during an answer queues the prompt, which starts when the answer ends; on when absent. */
  queueWhileWorking?: boolean;
  /** Experiment: Send on a proposal card waits 5 s behind an Undo control; on when absent. */
  undoSend?: boolean;
  /** Experiment: a proposal card offers Send later, and the app sends the message at that time; on when absent. */
  sendLater?: boolean;
  /** Experiment: the "Only when it needs me" choice for turn notifications; on when absent. */
  notificationChoice?: boolean;
  /** With `notificationChoice`: no notification for a plain answer, only for a permission request or a failure. */
  notifyOnlyWhenNeeded?: boolean;
  /** Experiment: the /follow-ups skill and its tool, which list the mentions the user did not answer; on when absent. */
  followUps?: boolean;
  /** Experiment: the agent can search the user's other agent conversations on this device; off when absent. */
  pastConversations?: boolean;
  /** Experiment: the agent asks a question with options on a card that the user answers by a click; on when absent. */
  askQuestions?: boolean;
  /** Experiment: a turn that the app closed during shows a Continue action at the next start; on when absent. */
  resumeTurns?: boolean;
  /** Experiment, with `resumeTurns`: the app continues a cut answer at the next start with no click; off when absent. */
  resumeOnStart?: boolean;
  /** Experiment: the user's scheduled tasks run at their time; on when absent. */
  scheduledTasks?: boolean;
  /** The tasks of `scheduledTasks`. */
  scheduledTaskList?: AgentScheduledTask[];
  /** Experiment: a scheduled task runs in the workspace that the user chose for it; on when absent. */
  taskWorkspace?: boolean;
  /** Experiment: the add form of a scheduled task offers three starters; on when absent. */
  scheduledTaskStarters?: boolean;
  /** Experiment: the agent proposes watches, and a matching message wakes it; on when absent. */
  watches?: boolean;
  /** The watches of `watches`, each added by a click on its card. */
  watchList?: AgentWatch[];
  /** Experiment: the computer does not sleep while a turn runs; on when absent. */
  keepAwake?: boolean;
  /** Experiment: each conversation can keep instructions that every turn of it follows; on when absent. */
  conversationInstructions?: boolean;
  /** Experiment, with `conversationInstructions`: the user saves default instructions for a room, which new conversations started there begin with; on when absent. */
  roomInstructions?: boolean;
  /** Experiment: the conversation header shows how much of the model's context the session holds; on when absent. */
  contextMeter?: boolean;
  /** The share of the model's context from which the app shortens a session; `CONTEXT_COMPACT_SHARE` when absent. */
  compactShare?: number;
  /** Experiment: the steps of the agent's plan show above the composer; on when absent. */
  planList?: boolean;
  /** Experiment: Pause all and quiet hours hold the runs that nobody starts; on when absent. */
  unattendedLimits?: boolean;
  /** No scheduled task, morning brief or watch starts while this is on. */
  pauseUnattended?: boolean;
  /** Hours when no scheduled task, morning brief or watch starts; off when absent. */
  quietHours?: AgentQuietHours;
  /** Experiment: new conversations get the user's own MCP servers of `mcpServerList`; on when absent. */
  extraMcpServers?: boolean;
  /** The servers of `extraMcpServers`. */
  mcpServerList?: AgentMcpServer[];
  /** Experiment: the To-do list asks the agent for tasks found in the rooms, shown as suggestions; on when absent. */
  suggestedTodos?: boolean;
  /** Experiment: the message menu offers Ask about this thread, which starts a new conversation about the thread; on when absent. */
  askAboutThread?: boolean;
  /** Experiment: the message menu offers Translate, which asks the agent to translate the message into the app's language; on when absent. */
  translateMessage?: boolean;
  /** Experiment: Cmd/Ctrl+F in the agent finds words in the open conversation; on when absent. */
  findInConversation?: boolean;
  /** Experiment: a conversation can move out of the list into the Archived view; on when absent. */
  archiveConversations?: boolean;
  /** Experiment: the runs of a scheduled task show as one entry in the conversation list; on when absent. */
  groupTaskRuns?: boolean;
  /** Experiment: the conversation list has a Needs you filter, with the count of the conversations that wait for the user; on when absent. */
  needsYouFilter?: boolean;
  /** Experiment: the agent gives a new conversation a short title after its first answer; on when absent. */
  autoTitles?: boolean;
  /** Experiment: Ctrl+Tab in the agent opens the conversation used before; on when absent. */
  recentConversationKeys?: boolean;
  /** Experiment: the last failed answer has a button that sends its prompt again, or opens the model picker; on when absent. */
  retryFailedAnswers?: boolean;
  /** Experiment: the conversation menu offers Mark as unread; on when absent. */
  markUnread?: boolean;
  /** Experiment: Reply on an answer quotes only the text selected in it; on when absent. */
  quoteSelection?: boolean;
  /** Experiment: the conversation menu offers Keep out of past conversations; on when absent. Off hides only the menu item: the marks still count. */
  keepOut?: boolean;
  /** Experiment: the agent proposes notes, and new conversations of the workspace get the ones that the user saved; on when absent. */
  savedNotes?: boolean;
  /** The notes of `savedNotes`, each saved by a click on its card. */
  noteList?: AgentSavedNote[];
};

/** A fact that the user keeps for their later conversations of one workspace. */
export type AgentSavedNote = {
  /** The ID of the card that saved it, so a changed card changes the same note. */
  id: string;
  workspaceUrl: string;
  userId: string;
  text: string;
  savedAt: number;
};

/**
 * The kinds of workspace action that the user can let an agent do without a card. The workspace
 * lists its tools, and each one falls into a group by its name. Any other action that no rule
 * names always shows a card, and one that deletes, removes or restricts is never offered.
 */
export const AGENT_ACTION_GROUPS = ['personal', 'membership', 'rooms'] as const;
export type AgentActionGroup = (typeof AGENT_ACTION_GROUPS)[number];

/** What the agent of one conversation can do by itself in a room; off, it only proposes messages. */
export type AgentMessageTools = {
  draft: boolean;
  send: boolean;
  actions: AgentActionGroup[];
};

const providerDefaults = (enabled: boolean): AgentProviderSettings => ({
  enabled,
  binaryPath: '',
  homePath: '',
  launchArgs: '',
});

/** The most characters of `aboutUser` that an agent gets. */
export const MAX_ABOUT_USER_LENGTH = 2000;

/** The most characters of a saved note, and the most notes of one user in one workspace. */
export const MAX_NOTE_LENGTH = 300;
export const MAX_NOTES = 50;

export const MAX_SKILL_NAME_LENGTH = 40;
export const MAX_SKILL_DESCRIPTION_LENGTH = 200;
export const MAX_SKILL_LENGTH = 8_000;

/** A skill that the agent wrote and that the user can save. */
export type AgentSkillDraft = {
  name: string;
  description: string;
  instructions: string;
};

/** What a skill card keeps besides its instructions, which are the text of its entry. */
export type AgentSkillCard = Omit<AgentSkillDraft, 'instructions'> & {
  isSaved: boolean;
};

/** The most characters of a conversation's instructions. */
export const MAX_CONVERSATION_INSTRUCTIONS_LENGTH = 2000;

export const DEFAULT_AGENT_SETTINGS: AgentSettings = {
  workingFolder: '',
  codeFolders: [],
  providers: {
    claude: providerDefaults(true),
    codex: providerDefaults(true),
    grok: providerDefaults(false),
    opencode: providerDefaults(false),
  },
  defaultProvider: 'claude',
  // Workspace messages from other people reach the agent, so it asks before it acts.
  defaultRuntimeMode: 'approval-required',
  todosEnabled: true,
  // Experiments: workspace messages from other people reach the agent, so it does not write by itself.
  draftToolEnabled: false,
  sendToolEnabled: false,
  actionGroupsEnabled: [],
};

/** One limit of the agent's plan, such as its 5-hour session or its week. */
export type AgentUsageWindow = {
  kind: 'session' | 'weekly' | 'monthly';
  /** The model that this limit covers alone, by the agent's own name for it. */
  model?: string;
  usedPercent: number;
  /** Epoch milliseconds, or null when the agent does not say. */
  resetsAt: number | null;
};

/** What Settings shows about an agent besides whether it can start. */
export type AgentProviderDetails = {
  provider: AgentProvider;
  /** The newer version that the user can install, or null when the installed one is current or unknown. */
  update: { version: string; command: string } | null;
  /** Null when this login reports no limits or the check failed. */
  usage: AgentUsageWindow[] | null;
};

/** Whether an agent can start, from its version and login checks. */
export type AgentProviderStatus = {
  provider: AgentProvider;
  state: 'ready' | 'disabled' | 'not-installed' | 'not-authenticated' | 'error';
  version: string | null;
  /** How the agent logs in, by product name, such as "Claude Team Subscription"; null when unknown. */
  authLabel: string | null;
  /** What the user must do, in English, for a state other than ready. */
  message: string | null;
  /** For an agent that is turned off: true when its program is on this computer. */
  installed?: boolean;
};

/**
 * The conversations that need a mark in the UI, by id: a turn still running, a turn
 * that waits for the user's permission, or an answer that ended while no open view
 * showed its conversation, or an answer that the app closed during and that the user did
 * not continue or dismiss yet. The user can also mark a conversation unread.
 */
export type AgentActivity = Record<
  string,
  {
    workspaceUrl: Server['url'];
    state: 'working' | 'waiting' | 'unread' | 'cut';
    /** For a cut answer: whether the app quit or stopped unexpectedly, and when. */
    cut?: AgentCut;
    /** For a cut answer: the start of the prompt that the user sent for it. */
    prompt?: string;
  }
>;

/** How the last run of the app cut an answer: a quit, or a stop it could not record (a crash). */
export type AgentCut = { cause: 'quit' | 'crash'; at: number };

export type AgentActionTypeToPayloadMap = {
  [AGENT_CREDENTIALS_SAVED]: {
    url: Server['url'];
    agentCredentials: AgentCredentials | undefined;
  };
  [AGENT_ACTIVITY_CHANGED]: AgentActivity;
  [AGENT_SETTINGS_CHANGED]: Partial<AgentSettings>;
  [AGENT_WATCH_UNREADABLE_CHANGED]: { watchId: string; unreadable: boolean };
};

export type AgentConversation = {
  id: string;
  workspaceUrl: string;
  title: string;
  agent: AgentProvider;
  runtimeMode: AgentRuntimeMode;
  messageTools: AgentMessageTools;
  /** The model of the last prompt, as the agent names it. */
  model: string | null;
  /** When the user pinned the conversation to the top of the list, or null. */
  pinnedAt: number | null;
  /** When the user moved the conversation out of the list, or null. */
  archivedAt: number | null;
  /** What the user told the agent to do in each turn of this conversation, or null. */
  instructions: string | null;
  /** The room or thread open in the workspace view at the first prompt. */
  place: AgentPromptView | null;
  /** The start of the last answer, as plain text on one line. */
  preview: string | null;
  /** The scheduled task that started the conversation; absent for one that the user started. */
  scheduledTaskId?: string;
  /** The user keeps the conversation out of what the agent finds in past conversations; absent otherwise. */
  keptOut?: true;
  createdAt: number;
  updatedAt: number;
};

/** A conversation whose prompts or answers contain a search term. */
export type AgentConversationMatch = {
  conversationId: string;
  /** The text around the first match, on one line. */
  snippet: string;
};

export type AgentEntryKind =
  | 'user'
  | 'agent'
  | 'thought'
  | 'tool'
  | 'permission'
  | 'proposal'
  | 'action'
  | 'aboutUser'
  | 'aboutUserRooms'
  | 'savedNote'
  | 'skill'
  | 'sources'
  | 'note'
  | 'error';

/** A line of the conversation that only the user reads: what changed between the turns. */
export type AgentNote =
  | { type: 'modelChanged'; from: string; to: string }
  /** `sentNow` is the start of the queued prompt that the user sent in place of the answer. */
  | { type: 'stopped'; sentNow?: string }
  | ({ type: 'interrupted' } & Partial<AgentCut>)
  /** The app continued the cut answer by itself at the start. */
  | { type: 'resumed' }
  /** The agent starts empty here: it does not know the messages above. */
  | { type: 'contextCleared' };

/** A room whose messages the agent read for an answer. */
export type AgentSource = {
  rid?: string;
  /** Opens the room, or the message when the agent read only one. */
  link: string;
  /** The name that the user reads; a direct message has none. */
  name?: string;
  messages: number;
};

/** A message the agent wrote for a room or a thread; the user sends it or keeps it as a draft. */
export type AgentProposal = {
  status:
    | 'proposed'
    | 'scheduled'
    | 'sending'
    | 'saving'
    | 'sent'
    | 'draft'
    | 'failed';
  rid: string;
  tmid?: string;
  /** `name` is what the user reads; `slug` is the name in the room's links. */
  room: { name: string; slug: string; type: string };
  /** The start of the thread's first message. */
  thread?: string;
  text: string;
  /** The ID the message gets when it is sent, so a second send cannot post it again. */
  messageId: string;
  /** The sent message, or the room of the saved draft. */
  link?: string;
  error?: string;
  /** Set when the agent sent the message or saved the draft by itself. */
  byAgent?: boolean;
  /** The time, in ms, that the user chose for the send; a card that is open again with it missed that time. */
  sendAt?: number;
};

/** A message that waits for its time, or that did not go out at it. */
export type AgentScheduledMessage = {
  conversationId: string;
  proposalId: string;
  room: string;
  text: string;
  sendAt: number;
  notSent: boolean;
};

/** A workspace action that the agent asked for; it runs only when the user approves it. */
export type AgentActionProposal = {
  status: 'proposed' | 'running' | 'done' | 'denied' | 'failed';
  /** The tool that runs the action, with the arguments the agent gave. */
  tool: string;
  args: Record<string, unknown>;
  group: AgentActionGroup | 'other';
  /** What the action does, such as "Teams: add members". */
  title: string;
  /** The room the action is for, by the name the user sees. */
  room?: string;
  /** The other arguments, as the user reads them. */
  details: { label: string; value: string }[];
  result?: string;
  error?: string;
  /** Whether the agent learned how the user answered; else its next prompt says it. */
  reported?: boolean;
};

/** A room or a direct message where the user wrote; `messages` is null when it could not be counted. */
export type AgentWrittenRoom = {
  mention: AgentMention;
  messages: number | null;
  /** The count stopped at the limit of a search. */
  hasMore?: boolean;
};

/** The question which rooms the agent reads for "How I work"; the agent starts after the answer. */
export type AgentAboutUserRooms = {
  status: 'choosing' | 'reading' | 'started';
  workspaceUrl: string;
  /** How many messages the app read so far, while it reads. */
  messages?: number;
  /** Where the user wrote most; absent until the app looked. */
  rooms?: AgentWrittenRoom[];
  /** The other rooms where the user ever wrote, which they can add. */
  others?: AgentMention[];
};

/** A text the agent wrote for "How I work"; only the user saves it. */
export type AgentAboutUser = {
  status: 'proposed' | 'saved';
  text: string;
  /** The rooms behind the text: the agent names them, and the app keeps those that it read. */
  sources: AgentSource[];
};

/** How a draft treats the draft that the room already has. */
export type AgentDraftMode = 'ask' | 'replace' | 'both';

/** What went wrong with the agent, for a message that says what to do. */
export type AgentErrorKind =
  | 'login'
  | 'model'
  | 'token'
  | 'access'
  | 'mcpOff'
  | 'network'
  | 'rateLimit'
  | 'tooLong'
  | 'folder'
  | 'workspace'
  | 'notice'
  | 'other';

/** Why the workspace refuses the agent: its token, the user's `access-mcp` permission, or MCP itself. */
export type AgentWorkspaceRefusal = Extract<
  AgentErrorKind,
  'token' | 'access' | 'mcpOff'
>;

export type AgentEntry = {
  kind: AgentEntryKind;
  ref: string | null;
  text: string;
  data: unknown;
  createdAt: number;
};

/** The option of an agent's question that takes a typed answer; the answer's id is `typed:<text>`. */
export const TYPED_ANSWER = 'typed';

export const MAX_TYPED_ANSWER_LENGTH = 2000;

export type AgentPermissionOption = {
  optionId: string;
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always';
  name: string;
};

export type AgentStatus =
  | 'starting'
  | 'ready'
  | 'working'
  | 'waiting'
  | 'stopped'
  | 'error';

/** A user or a room the user picked with `@` or `#` in the composer. */
export type AgentPresence = 'online' | 'away' | 'busy' | 'offline';

export type AgentMention =
  | {
      kind: 'user';
      id: string;
      username: string;
      name?: string;
      status?: AgentPresence;
      /** The room ID of the user's direct messages with them, when the user has them. */
      roomId?: string;
    }
  | {
      kind: 'room';
      id: string;
      name: string;
      fname?: string;
      /** `c` for a public room, `p` for a private one. */
      type: 'c' | 'p';
      team?: boolean;
    };

/** What the card of a person named in an answer shows. */
export type AgentUserCard = {
  username: string;
  name?: string;
  status?: AgentPresence;
  statusText?: string;
  /** Hours from UTC of the person's clock. */
  utcOffset?: number;
  /** The avatar as a data URL; null when it does not load. */
  avatar: string | null;
  /** Opens the direct message with the person in the workspace view; absent when the user cannot open one. */
  directMessageUrl?: string;
};

/** What the agent view shows to ask for OAuth consent, as the workspace's consent page does. */
export type AgentOAuthConsent = {
  appName: string;
  user: Omit<AgentUserCard, 'status' | 'directMessageUrl'> & {
    roles?: string[];
  };
};

/** A prompt that waits until the answer of its conversation ends. */
export type AgentQueuedPrompt = { id: string; input: AgentPromptInput };

/** One message from the composer. */
export type AgentPromptInput = {
  text: string;
  links: string[];
  /** Data URLs of the images the user attached. */
  images: string[];
  mentions: AgentMention[];
  /** The room or thread open in the workspace view, which "this thread" or "here" means. */
  view?: AgentPromptView;
};

/** What the composer holds and the user did not send, without its images. */
export type AgentDraft = Pick<
  AgentPromptInput,
  'text' | 'links' | 'mentions'
> & { quote: string | null };

/**
 * A conversation keeps its own draft. A new conversation has one draft for each
 * workspace and token user, and none while that user is unknown, so that another
 * user of the workspace never sees it.
 */
export const draftKey = (
  conversationId: string | null,
  workspaceUrl: string | null,
  tokenUserId: string | null
): string | null => {
  if (conversationId) return conversationId;
  return workspaceUrl && tokenUserId
    ? `new:${workspaceUrl}:${tokenUserId}`
    : null;
};

/** The workspace of the draft of a new conversation; undefined for the draft of a conversation. */
export const newDraftWorkspace = (key: string) =>
  /^new:(.+):[^:]+$/.exec(key)?.[1];

/** A saved instruction that the user runs with `/` and its name. */
export type AgentSkill = {
  /** What the user types after `/`. */
  name: string;
  description: string;
  /** Set for a command of the agent itself, which no skill of the app runs. */
  agent?: AgentProvider;
  /** Set for one of the last few that the user ran. */
  recent?: boolean;
};

export type AgentPromptView = {
  /** A link that `viewLinkOf` made. */
  link: string;
  /** What the panel shows for it, such as "#general"; the agent does not get it. */
  label: string;
};

/** The most images one message can carry. */
export const MAX_PROMPT_IMAGES = 10;

/** A choice the agent offers for its sessions, such as the model or its effort. */
export type AgentConfigOption = {
  id: string;
  name: string;
  /** ACP category, such as `model`, `thought_level` or `speed`. */
  category: string;
  /** Why the option is limited, such as Fast mode on a plan that does not have it. */
  description?: string | null;
  currentValue: string;
  options: { value: string; name: string; description?: string | null }[];
};

/** A change to one transcript row, for the store and the panel. */
export type AgentEntryPatch = {
  kind: AgentEntryKind;
  ref: string;
  text: string;
  data?: unknown;
  mode: 'append' | 'replace';
};

/** What the user must install or do before the agent can start. */
export type AgentSetupProblem = 'claude' | 'claude-broken' | 'login';

/** What the main process tells the panel while an agent works. */
export type AgentPanelEvent =
  | { type: 'deleted'; conversationId: string }
  /** The user changed the title or the pin of a conversation. */
  | { type: 'updated'; conversationId: string }
  /** The user chose Rename in the conversation menu of this view. */
  | { type: 'rename'; conversationId: string }
  /** The user chose Instructions in the conversation menu of this view. */
  | { type: 'instructions'; conversationId: string }
  | { type: 'entry'; conversationId: string; patch: AgentEntryPatch }
  /** Another view changed the queued prompts of a conversation. */
  | { type: 'queue'; conversationId: string; prompts: AgentQueuedPrompt[] }
  /** The user stops the answer in another view, so that view alone starts what comes next. */
  | { type: 'hold-queue'; conversationId: string }
  /** Another view changed, sent or emptied a draft. */
  | { type: 'draft'; key: string; draft: AgentDraft | null }
  /** Another user, or nobody, is now logged in to the workspace view. */
  | { type: 'view-user'; workspaceUrl: string }
  | {
      type: 'status';
      conversationId: string;
      status: AgentStatus;
      message?: string;
      errorKind?: AgentErrorKind;
    }
  /** What the agent thinks the user asks next; null when it suggests nothing. */
  | { type: 'suggestion'; conversationId: string; text: string | null }
  /** The tokens the session holds and the model's context size, from the agent's last usage report. */
  /** A size of 0 is a session that did not start yet. */
  | { type: 'context'; conversationId: string; used: number; size: number }
  /** The steps of the agent's plan, whole; an empty list removes the plan. */
  | { type: 'plan'; conversationId: string; steps: AgentPlanStep[] }
  | { type: 'config'; provider: AgentProvider; options: AgentConfigOption[] };

/**
 * A session that holds more than this share of the model's context is compacted before a turn, so
 * the turn has room for its reading budget. The user can only choose a smaller share.
 */
export const CONTEXT_COMPACT_SHARE = 0.5;
export const CONTEXT_COMPACT_SHARES = [
  0.1,
  0.2,
  0.3,
  0.4,
  CONTEXT_COMPACT_SHARE,
];

export type AgentPlanStep = {
  text: string;
  status: 'pending' | 'in_progress' | 'completed';
};

/** What "Send to agent" hands to the panel. */
export type AgentHandOff = {
  workspaceUrl: string;
  links: string[];
  quote?: string;
  /** A question to put in the composer; text the user already wrote there stays. */
  prompt?: string;
  /** Opens this conversation, for example from a notification, and leaves the composer as it is. */
  conversationId?: string;
  /** Starts a new conversation, also when one of the same workspace is open: a To-do item is a task of its own. */
  fresh?: boolean;
};

export type { ParsedLink } from '../servers/messageLinks';

/** True when the link has an ID where a user expects a name: a direct message, an omnichannel room or a discussion. */
export const showsIdInLink = ({ roomType, room }: ParsedLink) =>
  roomType === 'direct' ||
  roomType === 'live' ||
  /^[2-9A-HJ-NP-Za-km-z]{17}$/.test(room);

export {
  findWorkspaceOf,
  linkForContextMenu,
  parseWorkspaceLink,
} from '../servers/messageLinks';

/**
 * The room or thread that a page of the workspace shows, as a link the agent can open.
 * Undefined for a page that is not a room, such as Home or Administration.
 */
export const viewLinkOf = (
  pageUrl: string | undefined,
  workspaceUrl: string
): string | undefined => {
  if (!pageUrl) return undefined;
  const link = parseWorkspaceLink(pageUrl, workspaceUrl);
  if ('error' in link) return undefined;
  const thread = link.threadId
    ? `/thread/${encodeURIComponent(link.threadId)}`
    : '';
  return new URL(
    `${link.roomType}/${encodeURIComponent(link.room)}${thread}`,
    workspaceUrl.replace(/\/?$/, '/')
  ).href;
};

export type AgentImageResolution =
  | {
      kind: 'loaded';
      dataUrl: string;
      url: string;
      /** The image is not on the workspace, so the user approved its URL. */
      external: boolean;
      seen: boolean;
    }
  | { kind: 'ask'; url: string; seen: boolean }
  | { kind: 'failed'; url: string; reason: string };

/** What a chip shows of a message; the texts are plain and on one line. */
export type AgentMessagePreview = {
  /** The name that the room shows for the author. */
  author: string;
  username: string;
  /** Absent for an encrypted message, and for an attachment with no text. */
  text?: string;
  isEncrypted?: true;
};

// Marks that show nothing or turn the text around them; the joiners stay, because emoji need them.
const HIDDEN_CHARACTERS =
  /[\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

/** Text of another person as one line, which cannot start a line of its own or reorder the text of the app. */
export const plainLine = (text: string) =>
  text
    .replace(HIDDEN_CHARACTERS, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();

const PREVIEW_LENGTH = 160;

/** The start of an answer as a list shows it: one line, without its Markdown marks. */
export const previewOf = (text: string) =>
  text
    .replace(/^\s*```.*$/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    // An underscore inside a word is part of a name, such as a room's.
    .replace(/[*`]+|~~|(?<!\w)_+|_+(?!\w)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PREVIEW_LENGTH);
