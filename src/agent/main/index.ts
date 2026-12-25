import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { Session, WebContents } from 'electron';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  nativeImage,
  net,
  powerSaveBlocker,
  Notification,
  safeStorage,
  shell,
  webContents as electronWebContents,
} from 'electron';
import i18next from 'i18next';

import { handle } from '../../ipc/main';
import { loggers } from '../../logging/scopes';
import { dispatch, listen, select, watch } from '../../store';
import { isTodosEnabled } from '../../todos/main';
import { todoToolsFor } from '../../todos/main/agentTools';
import { selectIsDeveloperModeEnabled } from '../../ui/selectors';
import type {
  AgentAboutUserRooms,
  AgentActivity,
  AgentConversation,
  AgentCredentials,
  AgentMessageTools,
  AgentPromptInput,
  AgentProvider,
  AgentRuntimeMode,
  AgentScheduledTask,
  AgentScheduledTaskRun,
  AgentSkill,
  AgentStatus,
  AgentOAuthConsent,
  AgentUserCard,
} from '../common';
import {
  AGENT_ACTION_GROUPS,
  AGENT_ACTIVITY_CHANGED,
  AGENT_CREDENTIALS_SAVED,
  AGENT_PROVIDER_NAMES,
  AGENT_PROVIDERS,
  AGENT_SETTINGS_CHANGED,
  AGENT_WATCH_UNREADABLE_CHANGED,
  ASKS_BEFORE_TOOLS,
  draftKey,
  MAX_CONVERSATION_INSTRUCTIONS_LENGTH,
  MAX_TYPED_ANSWER_LENGTH,
  mcpServerProblem,
  newDraftWorkspace,
  PROVIDER_RUNTIME_MODES,
  parseWorkspaceLink,
  showsIdInLink,
  TYPED_ANSWER,
  viewLinkOf,
  taskTitle,
} from '../common';
import { ABOUT_USER_PROMPT, ABOUT_USER_ROOMS_REF } from './aboutUser';
import { readOwnMessages } from './aboutUserMessages';
import { loadWrittenRooms } from './aboutUserRooms';
import type { AgentTurnNotice } from './activity';
import {
  nextAgentActivity,
  turnNotice,
  lastingMarks,
  wantsTurnNotice,
  withOwnMarks,
  withoutConversation,
} from './activity';
import { authHeaders, loginHeaders } from './auth';
import type { AgentHold } from './brief';
import {
  BRIEF_PROMPT,
  CHECK_IN_PROMPT,
  briefProvider,
  checkInTurn,
  dueTasks,
  heldStarts,
  isBriefDue,
  isUrgentAnswer,
  nextHold,
  unattendedHold,
} from './brief';
import { builtInSkillsFor } from './builtInSkills';
import {
  checkClaudeCode,
  installClaudeCode,
  openClaudeLogin,
} from './claudeCode';
import { createDraftKeeper } from './drafts';
import { checkMcpAccess } from './gate';
import { imageFileFromDataUrl, resolveAgentImage } from './images';
import { createKeepAwake } from './keepAwake';
import { canOpenDirectMessageInView, draftView, openAgentLink } from './links';
import type {
  AgentCommand,
  AgentManager,
  WorkspaceCredentials,
} from './manager';
import { createAgentManager, showInterruptedTurns } from './manager';
import type { McpServerToken } from './mcpServers';
import { userMcpServers } from './mcpServers';
import {
  agentAccountMismatch,
  viewUserWhenLoaded,
  fetchAccountUser,
  fetchUsesRealNames,
  fetchDiscussionLabel,
  fetchRoomLabel,
  fetchUserCard,
  mentionAvatarUrl,
  searchMentions,
} from './mentions';
import { messagePreviewOf, roomNameOf } from './messages';
import type { OAuthClient, OAuthEndpoints, OAuthTokens } from './oauth';
import {
  discoverOAuth,
  exchangeAuthorizationCode,
  grantConsent,
  OAuthError,
  refreshOAuthTokens,
  registerOAuthClient,
} from './oauth';
import {
  keepProviderDetailsIn,
  providerCommand,
  lastProviderDetails,
  providerDetails,
  providerStatuses,
} from './providers';
import { resumeOnStart } from './resumeOnStart';
import { roomInstructionsOf, setRoomInstructions } from './roomInstructions';
import {
  readSkills,
  recentFirst,
  skillOf,
  withRecent,
  writeSkill,
} from './skills';
import type { AgentStore } from './store';
import { openAgentStore } from './store';
import { MAX_TITLE_LENGTH } from './titles';
import {
  handOffToAgent,
  isAgentEnabled,
  sendToViews,
  takePendingHandOff,
  views,
} from './views';
import { checkWatch, watchPrompt } from './watches';

const findServer = (workspaceUrl: string) =>
  select(({ servers }) => servers.find(({ url }) => url === workspaceUrl));

const findView = (workspaceUrl: string) => {
  const webContentsId = findServer(workspaceUrl)?.webContentsId;
  const view = webContentsId
    ? electronWebContents.fromId(webContentsId)
    : undefined;
  return view && !view.isDestroyed() ? view : undefined;
};

/** A login cookie of the workspace view; the web client keeps them, so no script runs in the page. */
const readViewCookie = async (
  workspaceUrl: string,
  name: 'rc_uid' | 'rc_token'
): Promise<string | undefined> => {
  const view = findView(workspaceUrl);
  if (!view) return undefined;
  const [cookie] = await view.session.cookies.get({ url: workspaceUrl, name });
  return cookie?.value || undefined;
};

/** The user logged in to the workspace view. */
const readViewUserId = (workspaceUrl: string) =>
  readViewCookie(workspaceUrl, 'rc_uid');

const watchedSessions = new WeakSet<Session>();

/**
 * Tells the panel when the user of the workspace view changes. The login state of the view
 * changes at another time than its cookies: a logout deletes them later, and a login sets
 * them later.
 */
const watchViewUser = (workspaceUrl: string) => {
  const session = findView(workspaceUrl)?.session;
  if (!session || watchedSessions.has(session)) return;
  watchedSessions.add(session);
  session.cookies.on('changed', (_, { name }, cause, removed) => {
    // A new value comes as a removed cookie and an inserted one, and each page load writes the same user.
    const isRewrite = removed
      ? cause === 'overwrite'
      : cause.startsWith('inserted-no-');
    if (name !== 'rc_uid' || isRewrite) return;
    sendToViews('agent/event', { type: 'view-user', workspaceUrl });
  });
};

const decrypt = (value: string) =>
  safeStorage.decryptString(Buffer.from(value, 'base64'));

const encrypt = (token: string): AgentCredentials['token'] =>
  safeStorage.encryptString(token).toString('base64');

const oauthCredentials = (
  userId: string,
  client: OAuthClient,
  tokens: OAuthTokens
): AgentCredentials => ({
  userId,
  token: encrypt(tokens.accessToken),
  oauth: {
    refreshToken: encrypt(tokens.refreshToken),
    expiresAt: tokens.expiresAt,
    clientId: client.clientId,
    clientSecret: encrypt(client.clientSecret),
  },
});

const saveCredentials = (
  workspaceUrl: string,
  agentCredentials: AgentCredentials | undefined
) =>
  dispatch({
    type: AGENT_CREDENTIALS_SAVED,
    payload: { url: workspaceUrl, agentCredentials },
  });

// One refresh at a time per workspace: the workspace replaces the refresh token each time.
const refreshing = new Map<string, Promise<AgentCredentials>>();

/** The saved credentials, with an OAuth access token renewed when it runs out within a minute. */
const freshCredentials = (
  workspaceUrl: string,
  credentials: AgentCredentials
): Promise<AgentCredentials> => {
  const { oauth } = credentials;
  if (oauth.expiresAt - 60_000 > Date.now()) {
    return Promise.resolve(credentials);
  }
  // A revoke or a new connect while the refresh ran replaces these credentials.
  const isStillSaved = () =>
    findServer(workspaceUrl)?.agentCredentials?.oauth?.refreshToken ===
    oauth.refreshToken;
  const renew = async () => {
    const client = {
      clientId: oauth.clientId,
      clientSecret: decrypt(oauth.clientSecret),
    };
    try {
      const tokens = await refreshOAuthTokens(
        workspaceUrl,
        client,
        decrypt(oauth.refreshToken)
      );
      const renewed = oauthCredentials(credentials.userId, client, tokens);
      // A revoke or a new connect while the refresh ran wins: the renewed tokens are dropped.
      if (!isStillSaved()) return requireSavedCredentials(workspaceUrl);
      saveCredentials(workspaceUrl, renewed);
      return renewed;
    } catch (error) {
      // The workspace no longer accepts the refresh token or the OAuth app, so the user connects again.
      if (
        error instanceof OAuthError &&
        (error.code === 'invalid_grant' || error.code === 'invalid_client')
      ) {
        if (!isStillSaved()) return requireSavedCredentials(workspaceUrl);
        saveCredentials(workspaceUrl, undefined);
        throw accessError('Connect the agent to this workspace again.');
      }
      if (['TypeError', 'TimeoutError'].includes((error as Error).name)) {
        throw new Error(
          "The agent can't reach the workspace to renew its access. Check your connection, then try again."
        );
      }
      throw error;
    }
  };
  // Removed after it settles, also when it fails at once, so a failure is not kept for the next call.
  const pending =
    refreshing.get(workspaceUrl) ??
    renew().finally(() => refreshing.delete(workspaceUrl));
  refreshing.set(workspaceUrl, pending);
  return pending;
};

// Credentials saved without OAuth, by a build that took a personal access token, count as none.
const savedCredentials = (workspaceUrl: string) => {
  const saved = findServer(workspaceUrl)?.agentCredentials;
  return saved?.oauth ? saved : undefined;
};

// A login that this computer no longer has. A watch reads it as a refusal, not as a network fault.
const accessError = (message: string) =>
  Object.assign(new Error(message), { noAccess: true });

const requireSavedCredentials = (workspaceUrl: string) => {
  const saved = savedCredentials(workspaceUrl);
  if (!saved) {
    throw accessError('Connect the agent to this workspace to use it.');
  }
  return saved;
};

const readSavedCredentials = async (workspaceUrl: string) => {
  const saved = requireSavedCredentials(workspaceUrl);
  const credentials = await freshCredentials(workspaceUrl, saved);
  return {
    workspaceUrl,
    userId: credentials.userId,
    token: decrypt(credentials.token),
  };
};

/** The login token of the workspace view; it throws unless the view is logged in as this user. */
const requireViewLogin = async (workspaceUrl: string, userId: string) => {
  if ((await readViewUserId(workspaceUrl)) !== userId) {
    throw accessError(
      'The agent works only while this workspace is logged in as the user who authorized it.'
    );
  }
  const loginToken = await readViewCookie(workspaceUrl, 'rc_token');
  if (!loginToken)
    throw accessError('Log in to this workspace to use the agent.');
  return loginToken;
};

/**
 * The user who authorized the agent, only while the workspace view is logged in as that
 * user. It asks this computer alone, so the conversations also show offline.
 */
const readAgentUserId = async (workspaceUrl: string) => {
  const { userId } = requireSavedCredentials(workspaceUrl);
  await requireViewLogin(workspaceUrl, userId);
  return userId;
};

/**
 * The saved token of a workspace, only while the workspace view is logged in
 * as the token's user, so another person who logs in at this computer cannot
 * read the workspace with it.
 */
const readCredentials = async (
  workspaceUrl: string
): Promise<WorkspaceCredentials> => {
  const credentials = await readSavedCredentials(workspaceUrl);
  // Files take only a login token, so the agent reads them with the view's own login.
  const fileToken = await requireViewLogin(workspaceUrl, credentials.userId);
  return { ...credentials, fileToken };
};

const agentSettings = () => select(({ agentSettings }) => agentSettings);

// A developer can run another ACP agent with a JSON array, e.g. ["/path/to/agent", "--flag"].
const agentCommand = async (
  provider: AgentProvider,
  runtimeMode: AgentRuntimeMode,
  readFolders?: string[],
  unattended = false
): Promise<AgentCommand> => {
  const custom = process.env.ROCKETCHAT_DESKTOP_AGENT_COMMAND;
  if (custom) {
    const [command, ...args] = JSON.parse(custom) as string[];
    return { command, args };
  }
  const settings = agentSettings().providers[provider];
  if (!settings.enabled) {
    throw new Error(
      `${AGENT_PROVIDER_NAMES[provider]} is turned off in Settings > Agent.`
    );
  }
  // The user's own setup and arguments can let a tool run without a question, and nobody watches this one.
  return providerCommand(
    provider,
    unattended ? { ...settings, userSetup: false, launchArgs: '' } : settings,
    runtimeMode,
    readFolders,
    agentSettings().planList !== false,
    // The agent's own notes can hold text of a conversation that the user keeps out.
    getStore().hasKeptOut()
  );
};

let store: AgentStore | undefined;
let manager: AgentManager | undefined;
// The store closes at quit, so agents that exit later report to no one.
let isQuitting = false;

// The conversation each view shows, so an answer that ends there is not unread.
const viewedConversations = new Map<WebContents, string | null>();
// The queued prompts that started since the app opened.
const startedQueuedIds = new Set<string>();
const lastStatuses = new Map<string, AgentStatus>();
let activity: AgentActivity = {};
// The answers that the last run cut and that the app can continue by itself.
let resumableCuts: string[] = [];
const UNREAD_KEY = 'unreadConversations';
const RECENT_SKILLS_KEY = 'recentSkills';
const LAST_BRIEF_KEY = 'lastDailyBrief';
const LAST_TASKS_KEY = 'lastScheduledTasks';
const LAST_HOLD_KEY = 'lastUnattendedHold';
const LAST_WATCH_CHECKS_KEY = 'lastWatchChecks';
const BRIEF_CHECK_MS = 60_000;
// The encrypted tokens of the user's MCP servers, by server id; they stay in the main process.
const MCP_TOKENS_KEY = 'mcpServerTokens';

const HOLD_LOG = {
  paused:
    'Scheduled tasks, the morning brief and watches wait: Pause all is on.',
  quiet:
    'Scheduled tasks, the morning brief and watches wait for the end of the quiet hours.',
  none: 'Scheduled tasks, the morning brief and watches can run.',
};
const ROOMS_LIST_MAX_AGE_MS = 3_600_000;

const publishActivity = (next: AgentActivity) => {
  if (next === activity) return;
  const wasLasting = lastingMarks(activity);
  activity = next;
  dispatch({ type: AGENT_ACTIVITY_CHANGED, payload: activity });
  const lasting = lastingMarks(activity);
  // A working or waiting change leaves the lasting marks as they were.
  if (JSON.stringify(lasting) !== JSON.stringify(wasLasting)) {
    getStore().setSetting(UNREAD_KEY, lasting);
  }
};

const isShownInFocusedWindow = (conversationId: string) =>
  [...viewedConversations].some(
    ([webContents, viewed]) =>
      viewed === conversationId &&
      !webContents.isDestroyed() &&
      !!BrowserWindow.fromWebContents(webContents)?.isFocused()
  );

// One notification per conversation; a reference keeps its click alive until then.
const notifications = new Map<string, Notification>();

const dropNotification = (conversationId: string) => {
  notifications.get(conversationId)?.close();
  notifications.delete(conversationId);
};

/** Tells a user who looks elsewhere that a conversation has an answer, a question or a failure. */
const notifyTurn = (
  conversationId: string,
  workspaceUrl: string,
  notice: AgentTurnNotice
) => {
  if (
    !Notification.isSupported() ||
    !wantsTurnNotice(notice, agentSettings()) ||
    isShownInFocusedWindow(conversationId)
  ) {
    return;
  }
  dropNotification(conversationId);
  const t = i18next.t.bind(i18next);
  const notification = new Notification({
    title: t(`agent.notification.${notice}`),
    body:
      store?.getConversation(conversationId)?.title ||
      t('agent.newConversation'),
  });
  notification.on('click', () => {
    if (notifications.get(conversationId) === notification) {
      notifications.delete(conversationId);
    }
    handOffToAgent({ workspaceUrl, links: [], conversationId });
  });
  notifications.set(conversationId, notification);
  notification.show();
};

/** The check-in task that started a conversation, while the scheduled tasks switch is on. */
const checkInOf = (conversationId: string) => {
  const { scheduledTasks, scheduledTaskList } = agentSettings();
  const taskId = store?.getConversation(conversationId)?.scheduledTaskId;
  return scheduledTasks === false || !taskId
    ? undefined
    : scheduledTaskList?.find(
        ({ id, onlyUrgent }) => id === taskId && onlyUrgent
      );
};

const checkInTurnOf = (conversationId: string) =>
  checkInTurn(getStore().listEntries(conversationId));

const keepAwake = createKeepAwake(
  {
    start: () => powerSaveBlocker.start('prevent-app-suspension'),
    stop: (id) => powerSaveBlocker.stop(id),
  },
  () => agentSettings().keepAwake !== false
);

const trackStatus = (conversationId: string, status: AgentStatus) => {
  keepAwake.track(conversationId, status);
  const previous = lastStatuses.get(conversationId);
  lastStatuses.set(conversationId, status);
  const workspaceUrl = store?.getConversation(conversationId)?.workspaceUrl;
  if (!workspaceUrl) return;
  const notice = turnNotice(previous, status);
  const turn = checkInOf(conversationId) && checkInTurnOf(conversationId);
  if (notice === 'answered' && turn && !turn.followedUp) {
    if (isUrgentAnswer(turn.answer)) {
      notifyTurn(conversationId, workspaceUrl, 'urgent');
    } else {
      loggers.ui.info('A check-in found nothing urgent; no notification.');
    }
  } else if (notice) {
    notifyTurn(conversationId, workspaceUrl, notice);
  }
  publishActivity(
    nextAgentActivity(activity, {
      conversationId,
      workspaceUrl,
      previous,
      status,
      isViewed: [...viewedConversations.values()].includes(conversationId),
    })
  );
};

const getStore = () => {
  if (store) return store;
  const opened = openAgentStore(
    path.join(app.getPath('userData'), 'agent', 'conversations.db')
  );
  store = opened;
  const cut = showInterruptedTurns(opened, agentSettings);
  resumableCuts = cut.flatMap(({ id, needsClick }) => (needsClick ? [] : [id]));
  const isResumeOn = agentSettings().resumeTurns !== false;
  // The lasting marks of the last run, for the conversations that still exist.
  const saved = opened.getSetting<AgentActivity>(UNREAD_KEY) ?? {};
  publishActivity({
    ...Object.fromEntries(
      Object.entries(saved).filter(
        ([id, { state }]) =>
          opened.getConversation(id) && (isResumeOn || state !== 'cut')
      )
    ),
    ...Object.fromEntries(
      cut.map(({ id, workspaceUrl, cut: how, prompt }) => [
        id,
        { workspaceUrl, state: 'cut' as const, cut: how, prompt },
      ])
    ),
    ...activity,
  });
  return opened;
};

const draftKeeper = createDraftKeeper(getStore);

/** Throws unless the conversation belongs to the user logged in to its workspace now. */
const requireOwnConversation = async (conversationId: string) => {
  const conversation = getStore().getConversation(conversationId);
  if (
    !conversation ||
    conversation.userId !== (await readAgentUserId(conversation.workspaceUrl))
  ) {
    throw new Error('This conversation belongs to another user.');
  }
  return conversation;
};

/** The user's own conversation, with the credentials to read its workspace. */
const requireOwnCredentials = async (conversationId: string) => {
  const conversation = await requireOwnConversation(conversationId);
  const credentials = await readCredentials(conversation.workspaceUrl);
  // Another user can log in while the token renews.
  if (conversation.userId !== credentials.userId) {
    throw new Error('This conversation belongs to another user.');
  }
  return { conversation, credentials };
};

const getManager = () => {
  manager ??= createAgentManager({
    store: getStore(),
    workingDirectory: path.join(app.getPath('userData'), 'agent', 'workspace'),
    getCredentials: async (workspaceUrl) => readCredentials(workspaceUrl),
    getCommand: agentCommand,
    getSettings: agentSettings,
    getAccountUser: (credentials) => fetchAccountUser(credentials),
    // A workspace that does not answer must not hold the question back.
    getRoomName: (workspaceUrl, roomId) =>
      Promise.race([
        readCredentials(workspaceUrl).then((credentials) =>
          roomNameOf(credentials, roomId, (url, init) =>
            fetch(url, { ...init, signal: AbortSignal.timeout(3000) })
          )
        ),
        new Promise<null>((resolve) => setTimeout(resolve, 3000, null)),
      ]),
    draftView,
    getLocalTools: (workspaceUrl) =>
      isTodosEnabled() ? todoToolsFor(workspaceUrl) : undefined,
    getUserMcpServers: () =>
      userMcpServers(agentSettings(), (id) => {
        const saved =
          getStore().getSetting<Record<string, McpServerToken>>(
            MCP_TOKENS_KEY
          )?.[id];
        try {
          return typeof saved?.url === 'string' &&
            typeof saved.token === 'string'
            ? { url: saved.url, token: decrypt(saved.token) }
            : undefined;
        } catch (error) {
          loggers.ui.warn(
            'The token of an MCP server could not be read:',
            error
          );
          return undefined;
        }
      }),
    saveAboutUser: (aboutUser) =>
      dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { aboutUser, aboutUserSavedAt: Date.now() },
      }),
    saveNote: (note) =>
      dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: {
          noteList: [
            ...(agentSettings().noteList ?? []).filter(
              ({ id }) => id !== note.id
            ),
            note,
          ],
        },
      }),
    saveSkill: (skill, provider) =>
      writeSkill(
        skillsFolder(),
        skill,
        getManager()
          .getCommands(provider)
          .map(({ name }) => name)
      ),
    addWatch: (watch) =>
      dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: { watchList: [...(agentSettings().watchList ?? []), watch] },
      }),
    emit: (event) => {
      if (isQuitting) return;
      if (event.type === 'status') {
        trackStatus(event.conversationId, event.status);
      }
      sendToViews('agent/event', event);
    },
  });
  return manager;
};

const skillsFolder = () =>
  path.join(app.getPath('userData'), 'agent', 'skills');

/**
 * Opens a new conversation that runs `text` with nobody watching. Its agent can only read, and
 * what it proposes waits for the user. It fails while the workspace still loads or is logged out.
 */
const startUnattended = async (
  text: string,
  title: string,
  chosenWorkspaceUrl?: string,
  scheduledTaskId?: string,
  added?: string
) => {
  const settings = agentSettings();
  const agent = briefProvider(settings);
  const workspaceUrl = select(({ servers }) =>
    servers.filter(({ agentCredentials }) => agentCredentials?.oauth)
  ).find(({ url }) => !chosenWorkspaceUrl || url === chosenWorkspaceUrl)?.url;
  if (!agent || !workspaceUrl) return false;
  const { userId } = await readCredentials(workspaceUrl);
  const skill = await skillOf(text, skillsFolder(), builtInSkillsFor(settings));
  const { id } = getStore().createConversation({
    workspaceUrl,
    userId,
    title,
    agent,
    scheduledTaskId,
  });
  sendToViews('agent/event', { type: 'updated', conversationId: id });
  // The conversation shows a failure of the agent itself.
  getManager()
    .prompt(
      id,
      {
        text,
        skill,
        ...(added && { added: { text: added, shortText: added } }),
      },
      { unattended: true }
    )
    .catch(() => undefined);
  return true;
};

/** Keeps when the last hold was, so that what waited in it starts after it, also on a later day. */
const keepHold = async (
  reason: ReturnType<typeof unattendedHold>,
  now: number,
  previousCheck: number
) => {
  if (!isAgentEnabled()) return;
  const last = getStore().getSetting<AgentHold>(LAST_HOLD_KEY) ?? undefined;
  const hold = nextHold(last, reason, now, previousCheck);
  if (hold !== last) getStore().setSetting(LAST_HOLD_KEY, hold);
};

/** Tells which start times waited in a hold. */
const startsHeld = (now: Date) =>
  heldStarts(
    agentSettings(),
    getStore().getSetting<AgentHold>(LAST_HOLD_KEY) ?? undefined,
    now
  );

let isStartingBrief = false;

/** Starts the morning brief when it is due. */
const startDueBrief = async () => {
  const { dailyBrief } = agentSettings();
  if (!dailyBrief?.enabled || !isAgentEnabled() || isStartingBrief) return;
  const lastRun = getStore().getSetting<number>(LAST_BRIEF_KEY) ?? 0;
  const now = new Date();
  if (
    !isBriefDue(dailyBrief, lastRun, now, startsHeld(now)) ||
    !net.isOnline()
  ) {
    return;
  }
  isStartingBrief = true;
  try {
    const title = i18next.t('agent.brief.title', {
      date: new Intl.DateTimeFormat(i18next.language, {
        day: 'numeric',
        month: 'short',
      }).format(new Date()),
    });
    if (await startUnattended(BRIEF_PROMPT, title, dailyBrief.workspaceUrl)) {
      getStore().setSetting(LAST_BRIEF_KEY, Date.now());
    }
  } catch (error) {
    loggers.ui.debug('The morning brief waits for the workspace:', error);
  } finally {
    isStartingBrief = false;
  }
};

const startTask = (task: AgentScheduledTask) =>
  startUnattended(
    task.prompt,
    taskTitle(task),
    agentSettings().taskWorkspace === false ? undefined : task.workspaceUrl,
    task.id,
    task.onlyUrgent ? CHECK_IN_PROMPT : undefined
  );

let isStartingTasks = false;

/** Starts each scheduled task that is due; one that fails tries again at the next check. */
const startDueTasks = async () => {
  if (!isAgentEnabled() || isStartingTasks || !net.isOnline()) return;
  const lastRuns =
    getStore().getSetting<Record<string, number>>(LAST_TASKS_KEY) ?? {};
  const now = new Date();
  const due = dueTasks(agentSettings(), lastRuns, now, startsHeld(now));
  if (!due.length) return;
  isStartingTasks = true;
  try {
    for (const task of due) {
      try {
        if (
          // eslint-disable-next-line no-await-in-loop -- one new agent at a time
          await startTask(task)
        ) {
          lastRuns[task.id] = Date.now();
          getStore().setSetting(LAST_TASKS_KEY, lastRuns);
        }
      } catch (error) {
        loggers.ui.debug('A scheduled task waits for the workspace:', error);
      }
    }
  } finally {
    isStartingTasks = false;
  }
};

/** Sends the messages that the user scheduled, and tells about each one that did not go out. */
const sendDueMessages = async (startedAt: number) => {
  if (agentSettings().sendLater === false || !isAgentEnabled()) return;
  const notSent = await getManager().sendDueMessages(startedAt, net.isOnline());
  for (const { conversationId, workspaceUrl } of notSent) {
    notifyTurn(conversationId, workspaceUrl, 'notSent');
  }
};

let isCheckingWatches = false;

// The wakes in a row that ended before their conversation showed anything, by watch id.
const refusedWakes = new Map<string, number>();
const MAX_REFUSED_WAKES = 3;

// The checks in a row that the workspace or this computer refused, by watch id; a read that works ends them.
const refusedReads = new Map<string, number>();
// Three checks, about three minutes: a short fault or a login that comes back again shows nothing.
const MAX_REFUSED_READS = 3;

/** A refusal of the room (a login that is gone, or no access to it), not a network fault. */
const isRefusedRead = (error: unknown) => {
  const { status, errorType, noAccess } = (error ?? {}) as {
    status?: number;
    errorType?: string;
    noAccess?: boolean;
  };
  return (
    noAccess === true ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    // Workspaces before 9.0 answer 400 for a room that the user cannot open.
    errorType === 'error-not-allowed'
  );
};

const showUnreadable = (watchId: string, unreadable: boolean) =>
  dispatch({
    type: AGENT_WATCH_UNREADABLE_CHANGED,
    payload: { watchId, unreadable },
  });

/**
 * Wakes the conversation of each watch that has new matching messages, one turn per watch and
 * check. A watch whose conversation is still answering tries the same messages at the next check,
 * and so does a wake that the conversation never showed. After a few of those, the user hears of
 * it and the watch waits for the next start of the app. A watch of an agent that never asks before
 * it acts is paused, and its conversation says why.
 */
const checkWatches = async () => {
  const { watches, watchList = [], askAboutThread = true } = agentSettings();
  if (watches === false || !isAgentEnabled() || isCheckingWatches) return;
  const active = watchList.filter(
    ({ id, paused }) =>
      !paused && (refusedWakes.get(id) ?? 0) < MAX_REFUSED_WAKES
  );
  if (!active.length || !net.isOnline()) return;
  isCheckingWatches = true;
  try {
    for (const watch of active) {
      try {
        const conversation = getStore().getConversation(watch.conversationId);
        if (!conversation || getManager().isAnswering(conversation.id)) {
          continue;
        }
        if (!ASKS_BEFORE_TOOLS.includes(conversation.agent)) {
          dispatch({
            type: AGENT_SETTINGS_CHANGED,
            payload: {
              watchList: (agentSettings().watchList ?? []).map((other) =>
                other.id === watch.id ? { ...other, paused: true } : other
              ),
            },
          });
          getManager().tellWatchStopped(conversation.id, watch.roomName);
          notifyTurn(conversation.id, watch.workspaceUrl, 'failed');
          continue;
        }
        // eslint-disable-next-line no-await-in-loop -- one room at a time
        const credentials = await readCredentials(watch.workspaceUrl);
        if (credentials.userId !== conversation.userId) continue;
        const checks =
          getStore().getSetting<Record<string, number>>(
            LAST_WATCH_CHECKS_KEY
          ) ?? {};
        // eslint-disable-next-line no-await-in-loop
        const { matches, seenUntil } = await checkWatch(
          credentials,
          watch,
          Math.max(watch.since, checks[watch.id] ?? 0)
        );
        if ((refusedReads.get(watch.id) ?? 0) >= MAX_REFUSED_READS) {
          showUnreadable(watch.id, false);
        }
        refusedReads.delete(watch.id);
        // A prompt that the user sent during the check takes the turn: try these messages again.
        if (getManager().isAnswering(conversation.id)) continue;
        // A watch that the user paused or deleted during the check wakes nothing.
        const current = agentSettings().watchList?.find(
          ({ id }) => id === watch.id
        );
        if (!current || current.paused) continue;
        // Read again, as the wake of another watch can save its own time meanwhile.
        const keepSeen = () =>
          getStore().setSetting(LAST_WATCH_CHECKS_KEY, {
            ...getStore().getSetting<Record<string, number>>(
              LAST_WATCH_CHECKS_KEY
            ),
            [watch.id]: seenUntil,
          });
        if (!matches.length) {
          keepSeen();
          continue;
        }
        const added = watchPrompt(watch, matches, { threads: askAboutThread });
        let isShown = false;
        getManager()
          .prompt(
            conversation.id,
            {
              text: i18next.t('agent.watch.woke', {
                room: watch.roomName.replace(/\s+/g, ' '),
                count: matches.length,
              }),
              added: { text: added, shortText: added },
            },
            {
              unattended: true,
              onShown: () => {
                keepSeen();
                isShown = true;
                refusedWakes.delete(watch.id);
              },
            }
          )
          .catch((error) => {
            // The conversation shows a failure of the agent itself.
            if (isShown) return;
            loggers.ui.warn('A watch could not wake its conversation:', error);
            const refusals = (refusedWakes.get(watch.id) ?? 0) + 1;
            refusedWakes.set(watch.id, refusals);
            if (refusals === MAX_REFUSED_WAKES) {
              notifyTurn(conversation.id, watch.workspaceUrl, 'failed');
            }
          });
      } catch (error) {
        if (isRefusedRead(error)) {
          const refusals = (refusedReads.get(watch.id) ?? 0) + 1;
          refusedReads.set(watch.id, refusals);
          if (refusals === MAX_REFUSED_READS) showUnreadable(watch.id, true);
        }
        loggers.ui.debug('A watch waits for the workspace:', error);
      }
    }
  } finally {
    isCheckingWatches = false;
  }
};

const isWaitingForRooms = (conversationId: string) => {
  const data = getStore().getEntry(conversationId, ABOUT_USER_ROOMS_REF)
    ?.data as AgentAboutUserRooms | undefined;
  return (
    !!data &&
    data.status !== 'started' &&
    getStore().listEntries(conversationId).length === 1
  );
};

/** The readings of the user's messages in progress; an abort ends one early. */
const aboutUserReadings = new Map<string, AbortController>();

// A workspace that does not answer must not keep the user waiting.
const fetchInTime: typeof fetch = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });

/** The longest time that a sent message waits for the default instructions of its room. */
const ROOM_INSTRUCTIONS_LIMIT_MS = 5_000;

/**
 * Opens a conversation that asks which of the user's messages the agent reads, and then writes
 * "How I work" with them; one that still waits for the answer opens again. When it cannot start
 * yet, for example with no access to the workspace, the panel opens with the prompt in the
 * composer and shows what is missing. It takes the `preferred` agent when that one is ready.
 */
const writeAboutUser = async (preferred?: AgentProvider) => {
  const {
    servers,
    currentView,
    agentSettings: settings,
  } = select(({ servers, currentView, agentSettings }) => ({
    servers,
    currentView,
    agentSettings,
  }));
  const shownUrl = typeof currentView === 'object' ? currentView.url : null;
  const shown = servers.find(({ url }) => url === shownUrl);
  const workspaceUrl = (
    [shown, ...servers].find((server) => server?.agentCredentials?.oauth) ??
    shown ??
    servers[0]
  )?.url;
  if (!workspaceUrl) return;
  try {
    const [{ userId }, statuses] = await Promise.all([
      readCredentials(workspaceUrl),
      providerStatuses(settings.providers),
    ]);
    const agent = [
      preferred ?? settings.defaultProvider,
      settings.defaultProvider,
      ...AGENT_PROVIDERS,
    ].find((name) =>
      statuses.some(
        ({ provider, state }) => provider === name && state === 'ready'
      )
    );
    if (!agent) throw new Error('No agent is ready.');
    const waiting = getStore()
      .listUserConversations(workspaceUrl, userId)
      .find(
        (conversation) =>
          conversation.agent === agent && isWaitingForRooms(conversation.id)
      );
    const { id } =
      waiting ??
      getStore().createConversation({
        workspaceUrl,
        userId,
        title: i18next.t('settings.options.agentAboutUser.title'),
        agent,
      });
    // Rooms listed a while ago are looked up again.
    if (!waiting || Date.now() - waiting.updatedAt > ROOMS_LIST_MAX_AGE_MS) {
      getManager().putAboutUserRooms(id, { status: 'choosing', workspaceUrl });
    }
    sendToViews('agent/event', { type: 'updated', conversationId: id });
    handOffToAgent({ workspaceUrl, links: [], conversationId: id });
  } catch (error) {
    loggers.ui.debug('"How I work" waits for the user:', error);
    handOffToAgent({ workspaceUrl, links: [], prompt: ABOUT_USER_PROMPT });
  }
};

/** The user's own name in the workspace, which their messages are searched with. */
const usernameOf = async (
  credentials: Parameters<typeof fetchAccountUser>[0]
) =>
  (await fetchAccountUser(credentials, fetchInTime).catch(() => null))
    ?.username;

const readAboutUserRooms = async (conversationId: string) => {
  const { credentials } = await requireOwnCredentials(conversationId);
  const data = getStore().getEntry(conversationId, ABOUT_USER_ROOMS_REF)
    ?.data as AgentAboutUserRooms | undefined;
  if (data?.status !== 'choosing') {
    throw new Error('The agent already started.');
  }
  return { credentials, data };
};

/** Starts a turn, and rejects when it cannot start; the conversation shows what happens later. */
const startTurn = async (
  ...args: Parameters<AgentManager['prompt']>
): Promise<void> => {
  await Promise.race([
    getManager().prompt(...args),
    new Promise((resolve) => setTimeout(resolve, 0)),
  ]);
};

const requireEnabled = () => {
  if (!isAgentEnabled()) throw new Error('The agent needs Developer Mode.');
};

// Only a true value from the view turns a tool on.
const messageToolsOf = (tools: unknown): AgentMessageTools => ({
  draft: (tools as Partial<AgentMessageTools> | undefined)?.draft === true,
  send: (tools as Partial<AgentMessageTools> | undefined)?.send === true,
  actions: AGENT_ACTION_GROUPS.filter((group) =>
    (tools as Partial<AgentMessageTools> | undefined)?.actions?.includes(group)
  ),
});

const requireProvider = (provider: unknown) => {
  if (!AGENT_PROVIDERS.includes(provider as AgentProvider)) {
    throw new Error('Unknown agent.');
  }
};

// The token can write to the workspace, so it is never saved in plain text.
// On Linux, the basic_text backend encrypts with a fixed password.
const requireSecureStorage = () => {
  if (
    !safeStorage.isEncryptionAvailable() ||
    (process.platform === 'linux' &&
      safeStorage.getSelectedStorageBackend() === 'basic_text')
  ) {
    throw new Error(
      "This computer has no secure storage for the agent's authorization, so it cannot be saved. On Linux, unlock or install a keyring and try again."
    );
  }
};

/** The workspace view's own login, which the workspace's consent form also sends. */
const readViewLogin = async (workspaceUrl: string) => {
  const [userId, token] = await Promise.all([
    readViewUserId(workspaceUrl),
    readViewCookie(workspaceUrl, 'rc_token'),
  ]);
  if (!userId || !token) throw new Error('Log in to this workspace first.');
  return { workspaceUrl, userId, token };
};

// The OAuth client of each workspace while the user reads the consent in the agent view.
const pendingOAuth = new Map<
  string,
  { endpoints: OAuthEndpoints; client: OAuthClient }
>();

/** What the agent view shows to ask for consent, as the workspace's own consent page does. */
const prepareOAuthConsent = async (
  workspaceUrl: string
): Promise<AgentOAuthConsent> => {
  const server = findServer(workspaceUrl);
  // The tokens go only to a workspace the user added.
  if (!server) throw new Error('Unknown workspace.');
  requireSecureStorage();
  const login = await readViewLogin(workspaceUrl);
  const endpoints = await discoverOAuth(workspaceUrl);
  // shortcut: the client is kept only in memory and with the credentials, so connecting
  // after a restart or a disconnect registers another OAuth app; keep it apart if admins see clutter.
  const saved = server.agentCredentials?.oauth;
  const client =
    pendingOAuth.get(workspaceUrl)?.client ??
    (saved
      ? { clientId: saved.clientId, clientSecret: decrypt(saved.clientSecret) }
      : await registerOAuthClient(endpoints));
  pendingOAuth.set(workspaceUrl, { endpoints, client });
  const me = new URL('api/v1/me', workspaceUrl.replace(/\/?$/, '/'));
  const response = await fetch(me, {
    headers: loginHeaders(login),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('Log in to this workspace first.');
  const user = (await response.json()) as Record<string, unknown>;
  const username =
    typeof user.username === 'string' ? user.username : login.userId;
  const src = mentionAvatarUrl(workspaceUrl, {
    kind: 'user',
    id: login.userId,
    username,
  });
  const avatar = src
    ? await resolveAgentImage({
        src,
        workspaceUrl,
        credentials: login,
        isSeen: () => true,
        approved: false,
      }).catch(() => null)
    : null;
  return {
    appName: 'Rocket.Chat Desktop agent',
    user: {
      username,
      name: typeof user.name === 'string' ? user.name : undefined,
      statusText:
        typeof user.statusText === 'string' ? user.statusText : undefined,
      utcOffset:
        typeof user.utcOffset === 'number' ? user.utcOffset : undefined,
      roles: Array.isArray(user.roles)
        ? user.roles.filter((role): role is string => typeof role === 'string')
        : undefined,
      avatar: avatar?.kind === 'loaded' ? avatar.dataUrl : null,
    },
  };
};

/**
 * Gives the consent the user gave in the agent view, with the login of the workspace
 * view, and saves a token of that user.
 */
const connectWithOAuth = async (workspaceUrl: string) => {
  const pending = pendingOAuth.get(workspaceUrl);
  if (!findServer(workspaceUrl) || !pending) {
    throw new Error('Open the authorization again.');
  }
  requireSecureStorage();
  const { endpoints, client } = pending;
  const login = await readViewLogin(workspaceUrl);
  const { code, verifier } = await grantConsent(endpoints, client, login.token);
  const tokens = await exchangeAuthorizationCode(
    endpoints,
    client,
    code,
    verifier
  );
  pendingOAuth.delete(workspaceUrl);
  // The agent reads as the user logged in to the workspace, never as someone else.
  const me = new URL('api/v1/me', workspaceUrl.replace(/\/?$/, '/'));
  const response = await fetch(me, {
    headers: authHeaders({ token: tokens.accessToken }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  const { _id: userId } = response.ok
    ? ((await response.json()) as { _id?: unknown })
    : {};
  if (userId !== login.userId) {
    throw new Error(
      'The workspace authorized another user. Authorize as the user logged in here.'
    );
  }
  saveCredentials(workspaceUrl, oauthCredentials(userId, client, tokens));
};

export const setupAgent = () => {
  keepProviderDetailsIn(getStore);
  // The tab bar shows the unread marks before the agent view opens.
  try {
    if (isAgentEnabled()) getStore();
  } catch (error) {
    // The app works without the agent, which tries to open its store again at each use.
    loggers.ui.warn('The agent conversations could not be opened', error);
  }
  const stopResuming = resumeOnStart(resumableCuts, {
    isOn: () => {
      const { resumeTurns, resumeOnStart: isOn } = agentSettings();
      return resumeTurns !== false && isOn === true && isAgentEnabled();
    },
    isCut: (conversationId) => activity[conversationId]?.state === 'cut',
    requireAccess: async (conversationId) => {
      if (!net.isOnline()) throw new Error('The computer is offline.');
      await requireOwnCredentials(conversationId);
    },
    resume: (conversationId) => {
      // The conversation shows a failure of the agent itself.
      getManager()
        .prompt(
          conversationId,
          { text: i18next.t('agent.note.continuePrompt') },
          { resumed: true }
        )
        .catch(() => undefined);
    },
  });

  handle('agent/attach-view', async (webContents) => {
    requireEnabled();
    views.add(webContents);
    webContents.once('destroyed', () => {
      views.delete(webContents);
      viewedConversations.delete(webContents);
    });
    return takePendingHandOff();
  });

  // Each workspace user sees only their own conversations.
  handle('agent/list-conversations', async (_, workspaceUrl) => {
    requireEnabled();
    if (!workspaceUrl) return [];
    const userId = await readAgentUserId(workspaceUrl).catch(() => null);
    if (!userId) return [];
    getStore().claimConversations(workspaceUrl, userId);
    const listed = getStore().listUserConversations(workspaceUrl, userId);
    publishActivity(
      withOwnMarks(activity, workspaceUrl, new Set(listed.map(({ id }) => id)))
    );
    // With scheduled tasks off, no conversation shows the schedule mark.
    return agentSettings().scheduledTasks === false
      ? listed.map(({ scheduledTaskId: _, ...conversation }) => conversation)
      : listed;
  });

  handle('agent/search-conversations', async (_, workspaceUrl, term) => {
    requireEnabled();
    const userId = await readAgentUserId(workspaceUrl).catch(() => null);
    if (!userId || term.trim().length < 2) return [];
    return getStore().searchUserConversations(
      workspaceUrl,
      userId,
      term.trim()
    );
  });

  handle(
    'agent/create-conversation',
    async (
      _,
      workspaceUrl,
      title,
      provider,
      runtimeMode,
      messageTools,
      roomLink
    ) => {
      requireEnabled();
      requireProvider(provider);
      if (!PROVIDER_RUNTIME_MODES[provider].includes(runtimeMode)) {
        throw new Error('This agent cannot run in this mode.');
      }
      const credentials = await readCredentials(workspaceUrl);
      const { conversationInstructions, roomInstructions } = agentSettings();
      const hasRoomInstructions =
        conversationInstructions !== false && roomInstructions !== false;
      // One limit for all requests of the lookup.
      const signal = AbortSignal.timeout(ROOM_INSTRUCTIONS_LIMIT_MS);
      return getStore().createConversation({
        workspaceUrl,
        userId: credentials.userId,
        title,
        agent: provider,
        runtimeMode,
        messageTools: messageToolsOf(messageTools),
        awaitsTitle: true,
        // A failed read stops the start: a conversation that lacks the text would not say so.
        ...(roomLink &&
          hasRoomInstructions && {
            roomInstructions: await roomInstructionsOf(
              getStore(),
              credentials,
              roomLink,
              (url, init) => fetch(url, { ...init, signal })
            ).catch(() => {
              throw new Error(
                'The default instructions of the open room could not be read. Send again, or remove the room from the message.'
              );
            }),
          }),
      });
    }
  );

  handle('agent/set-runtime-mode', async (_, conversationId, runtimeMode) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    await getManager().setRuntimeMode(conversationId, runtimeMode);
  });

  handle('agent/set-message-tools', async (_, conversationId, messageTools) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    await getManager().setMessageTools(
      conversationId,
      messageToolsOf(messageTools)
    );
  });

  handle('agent/choose-folder', async (webContents) => {
    requireEnabled();
    const window = BrowserWindow.fromWebContents(webContents);
    const options = { properties: ['openDirectory' as const] };
    const { canceled, filePaths } = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return canceled ? null : filePaths[0] ?? null;
  });

  handle('agent/list-skills', async (_, conversationId) => {
    requireEnabled();
    const skills = await readSkills(
      skillsFolder(),
      (name, reason) =>
        loggers.ui.warn(`The agent skill "${name}" is left out: ${reason}`),
      builtInSkillsFor(agentSettings())
    );
    const shown: AgentSkill[] = skills.map(({ name, description }) => ({
      name,
      description,
    }));
    const recent = getStore().getSetting<string[]>(RECENT_SKILLS_KEY) ?? [];
    if (!conversationId) return recentFirst(shown, recent);
    const { agent } = await requireOwnConversation(conversationId);
    // A skill runs in place of a command with the same name.
    const taken = new Set(shown.map(({ name }) => name.toLowerCase()));
    return recentFirst(
      [
        ...shown,
        ...(manager?.getCommands(agent) ?? [])
          .filter(({ name }) => !taken.has(name.toLowerCase()))
          .map((command) => ({ ...command, agent })),
      ],
      recent
    );
  });

  handle('agent/open-skills-folder', async () => {
    requireEnabled();
    await mkdir(skillsFolder(), { recursive: true });
    const error = await shell.openPath(skillsFolder());
    if (error) throw new Error(error);
  });

  handle('agent/provider-status', async (_, refresh) => {
    requireEnabled();
    return providerStatuses(agentSettings().providers, refresh);
  });

  handle('agent/provider-details', async (_, provider) => {
    requireEnabled();
    requireProvider(provider);
    return providerDetails(provider, agentSettings().providers[provider]);
  });

  handle('agent/last-provider-details', async (_, provider) => {
    requireEnabled();
    requireProvider(provider);
    return lastProviderDetails(provider, agentSettings().providers[provider]);
  });

  // Delete sits behind a context menu and a confirmation, so one stray click deletes nothing.
  const confirmDelete = async (
    webContents: WebContents,
    conversationId: string
  ) => {
    const conversation = await requireOwnConversation(conversationId);
    const t = i18next.t.bind(i18next);
    const window = BrowserWindow.fromWebContents(webContents);
    const scheduled =
      agentSettings().sendLater === false
        ? 0
        : getStore()
            .listTimedProposals()
            .filter(
              (item) =>
                item.conversationId === conversationId &&
                item.proposal.status === 'scheduled'
            ).length;
    const detail = t('agent.deleteDialog.detail');
    const options = {
      type: 'warning' as const,
      message: t('agent.deleteDialog.message', {
        title: conversation.title || t('agent.newConversation'),
      }),
      detail: scheduled
        ? `${t('agent.deleteDialog.scheduled', { count: scheduled })}\n\n${detail}`
        : detail,
      buttons: [t('agent.deleteDialog.delete'), t('agent.deleteDialog.cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const { response } = window
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options);
    if (response !== 0) return;
    getManager().stopTitle(conversationId);
    await getManager().close(conversationId);
    getStore().deleteConversation(conversationId);
    const watchList = agentSettings().watchList ?? [];
    if (watchList.some((watch) => watch.conversationId === conversationId)) {
      dispatch({
        type: AGENT_SETTINGS_CHANGED,
        payload: {
          watchList: watchList.filter(
            (watch) => watch.conversationId !== conversationId
          ),
        },
      });
    }
    lastStatuses.delete(conversationId);
    dropNotification(conversationId);
    publishActivity(withoutConversation(activity, conversationId));
    sendToViews('agent/event', { type: 'deleted', conversationId });
  };

  const togglePin = async (conversationId: string) => {
    const conversation = await requireOwnConversation(conversationId);
    getStore().setPinned(conversationId, conversation.pinnedAt === null);
    sendToViews('agent/event', { type: 'updated', conversationId });
  };

  const toggleArchive = async (conversationId: string) => {
    const { archivedAt } = await requireOwnConversation(conversationId);
    const isArchiving = archivedAt === null;
    // A turn can start while the menu is open; its answer or question must not go out of sight.
    if (isArchiving && getManager().isAnswering(conversationId)) return;
    getStore().setArchived(conversationId, isArchiving);
    // The unread mark of the workspace would point to a conversation that the list does not show.
    if (isArchiving && activity[conversationId]?.state === 'unread') {
      publishActivity(withoutConversation(activity, conversationId));
    }
    sendToViews('agent/event', { type: 'updated', conversationId });
  };

  // Another mark says more than the unread one, and an archived conversation shows none.
  const canMarkUnread = ({ id, archivedAt }: AgentConversation) =>
    agentSettings().markUnread !== false &&
    archivedAt === null &&
    !activity[id] &&
    !getManager().isAnswering(id);

  const markUnread = async (conversationId: string) => {
    const conversation = await requireOwnConversation(conversationId);
    // A turn can start while the menu is open.
    if (!canMarkUnread(conversation)) return;
    const { workspaceUrl } = conversation;
    publishActivity({
      ...activity,
      [conversationId]: { workspaceUrl, state: 'unread' },
    });
  };

  const setKeptOut = async (conversationId: string, keptOut: boolean) => {
    await requireOwnConversation(conversationId);
    const hadKeptOut = getStore().hasKeptOut();
    getStore().setKeptOut(conversationId, keptOut);
    sendToViews('agent/event', { type: 'updated', conversationId });
    // An agent takes or leaves its own notes only when it starts.
    if (getStore().hasKeptOut() !== hadKeptOut) await getManager().closeIdle();
  };

  /** The user keeps the cut answer as it is: its notice and list mark go away. */
  const dismissCut = (conversationId: string) => {
    if (activity[conversationId]?.state === 'cut') {
      publishActivity(withoutConversation(activity, conversationId));
    }
  };

  const clearContext = (conversationId: string) => {
    // The agent cannot continue an answer that it forgets.
    dismissCut(conversationId);
    return getManager().clearContext(conversationId);
  };

  handle('agent/clear-context', async (_, conversationId) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    await clearContext(conversationId);
  });

  handle('agent/conversation-menu', async (webContents, conversationId) => {
    requireEnabled();
    const conversation = await requireOwnConversation(conversationId);
    const t = i18next.t.bind(i18next);
    const isBusy = getManager().isAnswering(conversationId);
    Menu.buildFromTemplate([
      {
        label: t('agent.conversationMenu.rename'),
        // A native menu takes no text, so the view that opened it edits the title in place.
        click: () =>
          sendToViews('agent/event', { type: 'rename', conversationId }, [
            webContents,
          ]),
      },
      ...(agentSettings().autoTitles === false ||
      !ASKS_BEFORE_TOOLS.includes(conversation.agent)
        ? []
        : [
            {
              label: t('agent.conversationMenu.regenerateTitle'),
              enabled: getManager().canMakeTitle(conversationId),
              click: () => {
                getManager()
                  .regenerateTitle(conversationId)
                  .catch((error) =>
                    loggers.ui.warn(
                      'The agent conversation got no new title',
                      error
                    )
                  );
              },
            },
          ]),
      {
        label: t(
          conversation.pinnedAt === null
            ? 'agent.conversationMenu.pin'
            : 'agent.conversationMenu.unpin'
        ),
        click: () => {
          togglePin(conversationId).catch((error) =>
            loggers.ui.warn('The agent conversation could not be pinned', error)
          );
        },
      },
      ...(canMarkUnread(conversation)
        ? [
            {
              label: t('agent.conversationMenu.markUnread'),
              click: () => {
                markUnread(conversationId).catch((error) =>
                  loggers.ui.warn(
                    'The agent conversation could not be marked as unread',
                    error
                  )
                );
              },
            },
          ]
        : []),
      ...(agentSettings().keepOut === false
        ? []
        : [
            {
              label: t(
                conversation.keptOut
                  ? 'agent.conversationMenu.letIn'
                  : 'agent.conversationMenu.keepOut'
              ),
              // Does what its label says, also when another window changed the mark meanwhile.
              click: () => {
                setKeptOut(conversationId, !conversation.keptOut).catch(
                  (error) =>
                    loggers.ui.warn(
                      'The agent conversation could not be kept out of the past conversations or let in',
                      error
                    )
                );
              },
            },
          ]),
      ...(agentSettings().conversationInstructions === false
        ? []
        : [
            {
              label: t('agent.conversationMenu.instructions'),
              // The view that opened the menu shows the field, as it does for Rename.
              click: () =>
                sendToViews(
                  'agent/event',
                  { type: 'instructions', conversationId },
                  [webContents]
                ),
            },
          ]),
      ...(agentSettings().archiveConversations === false
        ? []
        : [
            {
              label: t(
                (conversation.archivedAt !== null &&
                  'agent.conversationMenu.restore') ||
                  (isBusy && 'agent.conversationMenu.archiveBusy') ||
                  'agent.conversationMenu.archive'
              ),
              enabled: conversation.archivedAt !== null || !isBusy,
              click: () => {
                toggleArchive(conversationId).catch((error) =>
                  loggers.ui.warn(
                    'The agent conversation could not be archived or restored',
                    error
                  )
                );
              },
            },
          ]),
      {
        label: t('agent.conversationMenu.clearContext'),
        enabled: conversation.acpSessionId !== null && !isBusy,
        click: () => {
          clearContext(conversationId).catch((error) =>
            loggers.ui.warn(
              'The context of the agent conversation could not be cleared',
              error
            )
          );
        },
      },
      { type: 'separator' },
      {
        label: i18next.t('agent.deleteDialog.menuItem'),
        click: () => {
          confirmDelete(webContents, conversationId).catch((error) =>
            loggers.ui.warn(
              'The agent conversation could not be deleted',
              error
            )
          );
        },
      },
    ]).popup({
      window: BrowserWindow.fromWebContents(webContents) ?? undefined,
    });
  });

  handle('agent/rename-conversation', async (_, conversationId, title) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    const trimmed = title.trim().slice(0, MAX_TITLE_LENGTH);
    if (!trimmed) return;
    getManager().rename(conversationId, trimmed);
    sendToViews('agent/event', { type: 'updated', conversationId });
  });

  handle('agent/set-instructions', async (_, conversationId, text) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    getStore().setInstructions(
      conversationId,
      text.trim().slice(0, MAX_CONVERSATION_INSTRUCTIONS_LENGTH)
    );
    sendToViews('agent/event', { type: 'updated', conversationId });
  });

  handle('agent/room-instructions', async (_, workspaceUrl, link) => {
    requireEnabled();
    return roomInstructionsOf(
      getStore(),
      await readCredentials(workspaceUrl),
      link,
      fetchInTime
    );
  });

  // Only the instructions editor calls this, on the user's click; no agent tool reaches it.
  handle('agent/set-room-instructions', async (_, workspaceUrl, link, text) => {
    requireEnabled();
    return setRoomInstructions(
      getStore(),
      await readCredentials(workspaceUrl),
      link,
      text,
      fetchInTime
    );
  });

  handle('agent/dismiss-cut', async (_, conversationId) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    dismissCut(conversationId);
  });

  handle('agent/view-conversation', async (webContents, conversationId) => {
    // Without one, the view tells that it closed, also when Developer Mode turns off.
    if (conversationId) requireEnabled();
    viewedConversations.set(webContents, conversationId);
    draftKeeper.flush();
    if (conversationId && activity[conversationId]?.state === 'unread') {
      publishActivity(withoutConversation(activity, conversationId));
    }
  });

  handle('agent/get-entries', async (_, conversationId) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    return getStore()
      .listEntries(conversationId)
      .map(({ kind, ref, text, data, createdAt }) => ({
        kind,
        ref,
        text,
        data,
        createdAt,
      }));
  });

  const promptAgent = async (
    conversationId: string,
    input: AgentPromptInput
  ) => {
    requireEnabled();
    let workspaceUrl: string;
    let agent: AgentProvider;
    try {
      if (aboutUserReadings.has(conversationId)) {
        throw new Error('The app is still reading your messages.');
      }
      ({
        conversation: { workspaceUrl, agent },
      } = await requireOwnCredentials(conversationId));
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    // The answer streams to the panel as events; the call only reports a failure to start.
    // The panel sends the open view; only a room or thread of this workspace goes on.
    const viewLink = viewLinkOf(input.view?.link, workspaceUrl);
    const label = input.view?.label;
    const view =
      viewLink && typeof label === 'string' && label.trim()
        ? { link: viewLink, label: label.trim().slice(0, 200) }
        : undefined;
    const skill = await skillOf(
      input.text,
      skillsFolder(),
      builtInSkillsFor(agentSettings())
    );
    const typed = /^\/(\S+)/.exec(input.text)?.[1];
    const command = getManager()
      .getCommands(agent)
      .find(({ name }) => name === typed);
    const ran = skill ?? command;
    if (ran) {
      getStore().setSetting(
        RECENT_SKILLS_KEY,
        withRecent(
          getStore().getSetting<string[]>(RECENT_SKILLS_KEY) ?? [],
          ran.name
        )
      );
    }
    try {
      if (
        input.text.trim() === ABOUT_USER_PROMPT &&
        !input.links?.length &&
        !input.images?.length &&
        !getManager().isAnswering(conversationId)
      ) {
        // Typed alone, it asks for the rooms first, as the button in the settings does.
        if (!getStore().getEntry(conversationId, ABOUT_USER_ROOMS_REF)) {
          getManager().putAboutUserRooms(conversationId, {
            status: 'choosing',
            workspaceUrl,
          });
        } else if (!isWaitingForRooms(conversationId)) {
          // The question keeps its place, which can be far up, so a new conversation asks it.
          await writeAboutUser(agent);
        }
        return { ok: true as const };
      }
      await startTurn(conversationId, { ...input, view, skill });
      return { ok: true as const };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };

  handle('agent/prompt', async (_, conversationId, input, queuedId) => {
    if (!queuedId) return promptAgent(conversationId, input);
    // Two views can hold the same queued prompt; only the first start sends it.
    if (startedQueuedIds.has(queuedId)) return { ok: true as const };
    startedQueuedIds.add(queuedId);
    let isStarted = false;
    try {
      const result = await promptAgent(conversationId, input);
      isStarted = result.ok;
      return result;
    } finally {
      if (!isStarted) startedQueuedIds.delete(queuedId);
    }
  });

  handle('agent/get-queue', async (_, conversationId) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    return getStore().getQueuedPrompts(conversationId);
  });

  handle('agent/save-queue', async (webContents, conversationId, prompts) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    // A view that does not know yet about a start must not bring that prompt back.
    const waiting = prompts.filter(({ id }) => !startedQueuedIds.has(id));
    getStore().setQueuedPrompts(conversationId, waiting);
    sendToViews(
      'agent/event',
      { type: 'queue', conversationId, prompts: waiting },
      [...views].filter((view) => view !== webContents)
    );
  });

  handle('agent/get-draft', async (_, key) => {
    requireEnabled();
    const workspaceUrl = newDraftWorkspace(key);
    if (!workspaceUrl) {
      await requireOwnConversation(key);
    } else if (
      key !== draftKey(null, workspaceUrl, await readAgentUserId(workspaceUrl))
    ) {
      throw new Error('This draft belongs to another user.');
    }
    return draftKeeper.get(key);
  });

  // The login check is left to the read: waiting for it here could lose the last change before a quit.
  handle('agent/save-draft', async (webContents, key, draft) => {
    requireEnabled();
    draftKeeper.set(key, draft);
    sendToViews(
      'agent/event',
      { type: 'draft', key, draft },
      [...views].filter((view) => view !== webContents)
    );
  });

  handle('agent/flush-drafts', async () => draftKeeper.flush());

  handle('agent/resolve-image', async (_, conversationId, src, approved) => {
    requireEnabled();
    const own = await requireOwnCredentials(conversationId).catch(() => null);
    if (!own) {
      return { kind: 'failed' as const, url: src, reason: 'not-found' };
    }
    const { conversation, credentials } = own;
    return resolveAgentImage({
      src,
      workspaceUrl: conversation.workspaceUrl,
      credentials,
      approved,
      isSeen: (url) => getStore().hasSeenUrl(conversationId, url),
    });
  });

  // The view already holds the bytes, so saving needs no new request.
  const saveImage = async (
    webContents: WebContents,
    dataUrl: string,
    name: string
  ) => {
    const file = imageFileFromDataUrl(dataUrl, name);
    if (!file) throw new Error('Not an image');
    const options = {
      defaultPath: path.join(app.getPath('downloads'), file.fileName),
    };
    const window = BrowserWindow.fromWebContents(webContents);
    const { canceled, filePath } = window
      ? await dialog.showSaveDialog(window, options)
      : await dialog.showSaveDialog(options);
    if (canceled || !filePath) return false;
    await writeFile(filePath, file.bytes);
    return true;
  };

  handle('agent/save-image', async (webContents, dataUrl, name) => {
    requireEnabled();
    return saveImage(webContents, dataUrl, name);
  });

  // The same image actions as the context menu of a workspace view.
  handle(
    'agent/image-context-menu',
    async (webContents, dataUrl, name, x, y, svgAsPng) => {
      requireEnabled();
      const t = i18next.t.bind(i18next);
      Menu.buildFromTemplate([
        {
          label: t('contextMenu.saveImageAs'),
          click: () => {
            saveImage(webContents, dataUrl, name).catch((error) =>
              loggers.ui.warn('The agent image could not be saved', error)
            );
          },
        },
        {
          label: t('contextMenu.copyImage'),
          // Chromium copies an SVG as HTML only, so the view sends it drawn as a PNG.
          click: () =>
            svgAsPng?.startsWith('data:image/png;base64,')
              ? clipboard.writeImage(nativeImage.createFromDataURL(svgAsPng))
              : webContents.copyImageAt(x, y),
        },
      ]).popup({
        window: BrowserWindow.fromWebContents(webContents) ?? undefined,
      });
    }
  );

  handle('agent/open-link', async (_, href) => {
    requireEnabled();
    await openAgentLink(href);
  });

  handle('agent/search-mentions', async (_, workspaceUrl, kind, term) => {
    requireEnabled();
    return searchMentions({
      credentials: await readCredentials(workspaceUrl),
      kind,
      term,
    });
  });

  handle('agent/view-label', async (_, workspaceUrl, link) => {
    requireEnabled();
    const parsed = parseWorkspaceLink(link, workspaceUrl);
    if ('error' in parsed || !showsIdInLink(parsed)) return null;
    // The label only decorates the link, so a workspace with no usable token shows the plain link.
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials) return null;
    return parsed.roomType === 'direct' || parsed.roomType === 'live'
      ? fetchRoomLabel({ credentials, roomId: parsed.room })
      : fetchDiscussionLabel({ credentials, name: parsed.room });
  });

  handle('agent/message-preview', async (_, workspaceUrl, link) => {
    requireEnabled();
    const parsed = parseWorkspaceLink(link, workspaceUrl);
    if ('error' in parsed || !parsed.messageId) return null;
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    return (
      credentials &&
      messagePreviewOf(credentials, parsed.messageId, fetchInTime)
    );
  });

  handle('agent/mention-avatar', async (_, workspaceUrl, mention) => {
    requireEnabled();
    const src = mentionAvatarUrl(workspaceUrl, mention);
    if (!src) return null;
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials) return null;
    const avatar = await resolveAgentImage({
      src,
      workspaceUrl,
      credentials,
      isSeen: () => true,
      approved: false,
    });
    return avatar.kind === 'loaded' ? avatar.dataUrl : null;
  });

  handle('agent/user-card', async (_, conversationId, username) => {
    requireEnabled();
    const { conversation, credentials } =
      await requireOwnCredentials(conversationId);
    const card = await fetchUserCard({ credentials, username });
    if (!card) {
      getStore().deleteUserCard(conversation.workspaceUrl, username);
      return null;
    }
    const src = mentionAvatarUrl(conversation.workspaceUrl, {
      kind: 'user',
      id: '',
      username: card.username,
    });
    const { id, directMessageUrl, ...shown } = card;
    const [avatar, canOpenDirectMessage] = await Promise.all([
      src
        ? resolveAgentImage({
            src,
            workspaceUrl: conversation.workspaceUrl,
            credentials,
            isSeen: () => true,
            approved: false,
          })
        : null,
      // The direct message opens in the workspace view, so its user's permissions decide.
      canOpenDirectMessageInView(conversation.workspaceUrl, card.username),
    ]);
    const fresh: AgentUserCard = {
      ...shown,
      avatar: avatar?.kind === 'loaded' ? avatar.dataUrl : null,
      directMessageUrl:
        canOpenDirectMessage ??
        // A view that did not answer keeps the last known answer.
        !!getStore().getUserCard<AgentUserCard>(
          conversation.workspaceUrl,
          username
        )?.directMessageUrl
          ? directMessageUrl
          : undefined,
    };
    getStore().putUserCard(conversation.workspaceUrl, username, fresh);
    return fresh;
  });

  handle('agent/seen-people', async (_, conversationId) => {
    requireEnabled();
    if (!(await requireOwnConversation(conversationId).catch(() => null)))
      return [];
    return getStore().listSeenPeople(conversationId);
  });

  handle('agent/stored-user-card', async (_, conversationId, username) => {
    requireEnabled();
    const conversation = await requireOwnConversation(conversationId).catch(
      () => null
    );
    if (!conversation) return null;
    return getStore().getUserCard<AgentUserCard>(
      conversation.workspaceUrl,
      username
    );
  });

  handle('agent/get-config', async (_, provider) => {
    requireEnabled();
    requireProvider(provider);
    return getManager().loadConfig(provider);
  });

  handle('agent/set-config', async (_, provider, configId, value) => {
    requireEnabled();
    requireProvider(provider);
    const manager = getManager();
    await manager.setConfig(provider, configId, value);
    return manager.getConfig(provider);
  });

  // Stopping is always safe, so it works also while the view is logged out or another user's.
  handle('agent/cancel', async (webContents, conversationId, sentNow) => {
    requireEnabled();
    // Before the stop, because a view starts its next prompt when the answer ends.
    sendToViews(
      'agent/event',
      { type: 'hold-queue', conversationId },
      [...views].filter((view) => view !== webContents)
    );
    await manager?.cancel(
      conversationId,
      typeof sentNow === 'string' ? sentNow : undefined
    );
  });

  handle('agent/propose-text', async (_, conversationId, roomId, text) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    await getManager().proposeText(conversationId, roomId, text);
  });

  handle('agent/run-scheduled-task', async (_, taskId) => {
    requireEnabled();
    const settings = agentSettings();
    const task = settings.scheduledTaskList?.find(({ id }) => id === taskId);
    if (settings.scheduledTasks === false || !task) return false;
    return startTask(task);
  });

  handle('agent/scheduled-task-runs', async () => {
    requireEnabled();
    if (agentSettings().scheduledTasks === false) return {};
    const answered = (conversationId: string) => {
      if (!checkInOf(conversationId)) return 'answered';
      return isUrgentAnswer(checkInTurnOf(conversationId).answer)
        ? 'urgent'
        : 'quiet';
    };
    const runs: Record<string, AgentScheduledTaskRun> = {};
    for (const [taskId, run] of Object.entries(
      getStore().lastScheduledRuns()
    )) {
      runs[taskId] = {
        conversationId: run.conversationId,
        at: run.at,
        result:
          (getManager().isAnswering(run.conversationId) && 'running') ||
          (run.failed && 'failed') ||
          answered(run.conversationId),
      };
    }
    return runs;
  });

  handle('agent/open-conversation', async (_, conversationId) => {
    requireEnabled();
    const { workspaceUrl } = await requireOwnConversation(conversationId);
    handOffToAgent({ workspaceUrl, links: [], conversationId });
  });

  handle('agent/add-mcp-server', async (_, server) => {
    requireEnabled();
    const { name, url, token } = server ?? {};
    if (
      typeof name !== 'string' ||
      typeof url !== 'string' ||
      typeof token !== 'string' ||
      token.length > 8192
    )
      throw new Error('The MCP server is not valid.');
    const list = agentSettings().mcpServerList ?? [];
    const problem = mcpServerProblem(
      list,
      name.trim(),
      url.trim(),
      !!token.trim()
    );
    if (problem) return problem;
    const id = randomUUID();
    if (token.trim()) {
      requireSecureStorage();
      // The URL stays with the token, so a later change to the server's URL never sends it.
      getStore().setSetting(MCP_TOKENS_KEY, {
        ...getStore().getSetting<Record<string, McpServerToken>>(
          MCP_TOKENS_KEY
        ),
        [id]: { url: url.trim(), token: encrypt(token.trim()) },
      });
    }
    dispatch({
      type: AGENT_SETTINGS_CHANGED,
      payload: {
        mcpServerList: [
          ...list,
          {
            id,
            name: name.trim(),
            url: url.trim(),
            enabled: true,
            ...(token.trim() && { hasToken: true }),
          },
        ],
      },
    });
    return undefined;
  });

  handle('agent/delete-mcp-server', async (_, id) => {
    requireEnabled();
    const { [id]: _removed, ...tokens } =
      getStore().getSetting<Record<string, McpServerToken>>(MCP_TOKENS_KEY) ??
      {};
    getStore().setSetting(MCP_TOKENS_KEY, tokens);
    dispatch({
      type: AGENT_SETTINGS_CHANGED,
      payload: {
        mcpServerList: (agentSettings().mcpServerList ?? []).filter(
          (server) => server.id !== id
        ),
      },
    });
  });

  handle('agent/write-about-user', async () => {
    requireEnabled();
    await writeAboutUser();
  });

  handle('agent/load-about-user-rooms', async (_, conversationId) => {
    requireEnabled();
    const { credentials, data } = await readAboutUserRooms(conversationId);
    const username = await usernameOf(credentials);
    const written = await loadWrittenRooms(
      { ...credentials, username },
      fetchInTime
    );
    // The user can have started while the list loaded.
    await readAboutUserRooms(conversationId);
    getManager().putAboutUserRooms(conversationId, {
      ...data,
      ...written,
    });
  });

  handle(
    'agent/start-about-user',
    async (_, conversationId, mentions, isDeep) => {
      requireEnabled();
      const { data, credentials } = await readAboutUserRooms(conversationId);
      // The reading can take minutes, so a start that the agent would refuse fails before it.
      if (getManager().isAnswering(conversationId)) {
        throw new Error('The agent is still answering in this conversation.');
      }
      const { workspaceUrl } = data;
      const reading = new AbortController();
      aboutUserReadings.set(conversationId, reading);
      // Without the lists, which can be long; the card asks for them again when it needs them.
      const showProgress = (messages: number) =>
        getManager().putAboutUserRooms(conversationId, {
          status: 'reading',
          workspaceUrl,
          messages,
        });
      showProgress(0);
      try {
        const username = await usernameOf(credentials);
        const read = await readOwnMessages({
          mentions,
          isDeep,
          getCredentials: async () => {
            // The user can turn the agent off while the app reads.
            requireEnabled();
            const own = await requireOwnCredentials(conversationId);
            return { ...own.credentials, username };
          },
          onProgress: showProgress,
          signal: reading.signal,
          fetchImpl: fetchInTime,
        });
        if (!read && reading.signal.aborted) {
          getManager().putAboutUserRooms(conversationId, data);
          return;
        }
        const skill = await skillOf(ABOUT_USER_PROMPT, skillsFolder());
        const names = mentions.map((mention) =>
          mention.kind === 'user' ? `@${mention.username}` : `#${mention.name}`
        );
        requireEnabled();
        // When the app found nothing, the agent looks by itself, also in older messages.
        await startTurn(conversationId, {
          text: `${ABOUT_USER_PROMPT} ${names.join(', ')}`,
          mentions,
          skill,
          ...(read && { added: read }),
        });
        getManager().putAboutUserRooms(conversationId, {
          status: 'started',
          workspaceUrl,
        });
        if (read) getManager().putSources(conversationId, read.sources);
      } catch (error) {
        // The user can have deleted the conversation while the app read.
        if (getStore().getConversation(conversationId)) {
          getManager().putAboutUserRooms(conversationId, data);
        }
        throw error;
      } finally {
        aboutUserReadings.delete(conversationId);
      }
    }
  );

  handle('agent/stop-about-user-reading', async (_, conversationId) => {
    aboutUserReadings.get(conversationId)?.abort();
  });

  handle('agent/save-about-user', async (_, conversationId, id, text) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    getManager().saveAboutUser(conversationId, id, text);
  });

  handle('agent/save-note', async (_, conversationId, id, text) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    getManager().saveNote(conversationId, id, text);
  });

  handle('agent/save-skill', async (_, conversationId, id, skill) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    return getManager().saveSkill(conversationId, id, skill);
  });

  handle('agent/approve-action', async (_, conversationId, actionId) => {
    requireEnabled();
    await manager?.approveAction(conversationId, actionId);
  });

  handle('agent/deny-action', async (_, conversationId, actionId) => {
    requireEnabled();
    await manager?.denyAction(conversationId, actionId);
  });

  handle('agent/send-proposal', async (_, conversationId, proposalId, text) => {
    requireEnabled();
    await manager?.sendProposal(conversationId, proposalId, text);
  });

  handle(
    'agent/schedule-proposal',
    async (_, conversationId, proposalId, text, sendAt) => {
      requireEnabled();
      if (sendAt !== null && agentSettings().sendLater === false) {
        throw new Error('Send later is off.');
      }
      await requireOwnConversation(conversationId);
      getManager().scheduleProposal(conversationId, proposalId, text, sendAt);
    }
  );

  handle('agent/scheduled-messages', async (_, workspaceUrl) => {
    requireEnabled();
    if (agentSettings().sendLater === false) return [];
    const userId = await readAgentUserId(workspaceUrl).catch(() => null);
    if (!userId) return [];
    return getStore()
      .listTimedProposals()
      .filter(
        (item) => item.workspaceUrl === workspaceUrl && item.userId === userId
      )
      .map(({ conversationId, proposalId, proposal }) => ({
        conversationId,
        proposalId,
        room: proposal.room.name,
        text: proposal.text,
        sendAt: proposal.sendAt,
        notSent: proposal.status !== 'scheduled',
      }));
  });

  handle(
    'agent/draft-proposal',
    async (_, conversationId, proposalId, text, mode) => {
      requireEnabled();
      return (
        (await manager?.draftProposal(
          conversationId,
          proposalId,
          text,
          mode
        )) ?? null
      );
    }
  );

  handle(
    'agent/respond-to-permission',
    async (_, conversationId, requestId, optionId) => {
      requireEnabled();
      if (
        optionId !== null &&
        (typeof optionId !== 'string' ||
          optionId.length > TYPED_ANSWER.length + 1 + MAX_TYPED_ANSWER_LENGTH)
      ) {
        throw new Error('The answer is too long.');
      }
      await requireOwnConversation(conversationId);
      await manager?.respondToPermission(conversationId, requestId, optionId);
    }
  );

  // A developer's own agent command skips the check, because it may not use Claude Code.
  // The guide helps to set up Claude Code; the picker tells what each other agent needs.
  handle('agent/check-setup', async () => {
    requireEnabled();
    return process.env.ROCKETCHAT_DESKTOP_AGENT_COMMAND ||
      !agentSettings().providers.claude.enabled
      ? null
      : checkClaudeCode();
  });

  handle('agent/install-claude-code', async () => {
    requireEnabled();
    return installClaudeCode();
  });

  handle('agent/open-claude-login', async () => {
    requireEnabled();
    await openClaudeLogin();
  });

  handle('agent/has-credentials', async (_, workspaceUrl) => {
    requireEnabled();
    return Boolean(savedCredentials(workspaceUrl));
  });

  handle('agent/account-mismatch', async (_, workspaceUrl) => {
    requireEnabled();
    const saved = savedCredentials(workspaceUrl);
    if (!saved) return null;
    watchViewUser(workspaceUrl);
    const isViewLoggedIn = () => !!findServer(workspaceUrl)?.userLoggedIn;
    const viewUserId = await viewUserWhenLoaded(
      () => readViewUserId(workspaceUrl),
      isViewLoggedIn
    );
    if (viewUserId === saved.userId) return null;
    return agentAccountMismatch({
      credentials: await readSavedCredentials(workspaceUrl),
      viewUserId,
      isViewLoggedIn: isViewLoggedIn(),
    }).catch(() => ({ agentUsername: null }));
  });

  handle('agent/account-user', async (_, workspaceUrl) => {
    requireEnabled();
    if (!savedCredentials(workspaceUrl)) return null;
    // Only while the view is logged in as the token's user, as for every read with the token.
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials) return null;
    const [user, realNames] = await Promise.all([
      fetchAccountUser(credentials).catch(() => null),
      fetchUsesRealNames(credentials),
    ]);
    if (!user) return null;
    const src = mentionAvatarUrl(workspaceUrl, {
      kind: 'user',
      id: credentials.userId,
      username: user.username,
    });
    const avatar = src
      ? await resolveAgentImage({
          src,
          workspaceUrl,
          credentials,
          isSeen: () => true,
          approved: false,
        }).catch(() => null)
      : null;
    return {
      ...user,
      avatar: avatar?.kind === 'loaded' ? avatar.dataUrl : null,
      realNames,
    };
  });

  handle('agent/workspace-access', async (_, workspaceUrl) => {
    requireEnabled();
    if (!savedCredentials(workspaceUrl)) return null;
    return checkMcpAccess(await readSavedCredentials(workspaceUrl));
  });

  handle('agent/oauth-consent', async (_, workspaceUrl) => {
    try {
      requireEnabled();
      return {
        ok: true as const,
        consent: await prepareOAuthConsent(workspaceUrl),
      };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  // The workspace offers no token revocation, so the tokens stop at this computer, the only place that has them.
  handle('agent/revoke-access', async (_, workspaceUrl) => {
    if (!findServer(workspaceUrl)) throw new Error('Unknown workspace.');
    pendingOAuth.delete(workspaceUrl);
    saveCredentials(workspaceUrl, undefined);
  });

  handle('agent/connect-oauth', async (_, workspaceUrl) => {
    try {
      requireEnabled();
      await connectWithOAuth(workspaceUrl);
      return { ok: true as const };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  // A session keeps the access it started with, so each one restarts with the new settings.
  listen(AGENT_SETTINGS_CHANGED, () => {
    keepAwake.refresh();
    void manager?.closeIdle();
  });

  // The agent is a Developer Mode feature, so turning that off stops every agent.
  watch(selectIsDeveloperModeEnabled, (isEnabled) => {
    if (!isEnabled) void manager?.closeAll();
  });

  // A run that waits starts at the first check after the pause or the quiet hours end.
  let lastHold: ReturnType<typeof unattendedHold>;
  let previousCheck = 0;
  const startedAt = Date.now();
  const briefTimer = setInterval(() => {
    // The user chose these times, so the pause and the quiet hours do not hold them.
    sendDueMessages(startedAt).catch((error) =>
      loggers.ui.warn('The scheduled messages could not be checked:', error)
    );
    const now = new Date();
    const hold = unattendedHold(agentSettings(), now);
    if (hold !== lastHold) {
      loggers.ui.info(HOLD_LOG[hold ?? 'none']);
      lastHold = hold;
    }
    keepHold(hold, now.getTime(), previousCheck).catch((error) =>
      loggers.ui.debug('The hold of scheduled runs could not be kept:', error)
    );
    previousCheck = now.getTime();
    if (hold) return;
    startDueBrief().catch((error) =>
      loggers.ui.debug('The morning brief could not be checked:', error)
    );
    startDueTasks().catch((error) =>
      loggers.ui.debug('The scheduled tasks could not be checked:', error)
    );
    checkWatches().catch((error) =>
      loggers.ui.debug('The watches could not be checked:', error)
    );
  }, BRIEF_CHECK_MS);

  // A quit that a window cancels fires before-quit again, so this waits for the quit to happen.
  app.once('will-quit', () => {
    isQuitting = true;
    draftKeeper.flush();
    clearInterval(briefTimer);
    stopResuming();
    keepAwake.release();
    // The store closes once the agents are stopped; an entry that comes later is repaired at the next start.
    void Promise.resolve(manager?.closeAll({ quitting: true })).finally(() =>
      store?.close()
    );
  });
};
