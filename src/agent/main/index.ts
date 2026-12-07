import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { WebContents } from 'electron';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  webContents as electronWebContents,
} from 'electron';
import i18next from 'i18next';

import { handle } from '../../ipc/main';
import { loggers } from '../../logging/scopes';
import { dispatch, listen, select } from '../../store';
import { isTodosEnabled } from '../../todos/main';
import { todoToolsFor } from '../../todos/main/agentTools';
import type {
  AgentActivity,
  AgentCredentials,
  AgentProvider,
  AgentRuntimeMode,
  AgentStatus,
  AgentUserCard,
} from '../common';
import {
  AGENT_ACTIVITY_CHANGED,
  AGENT_CREDENTIALS_SAVED,
  AGENT_PROVIDER_NAMES,
  AGENT_PROVIDERS,
  AGENT_SETTINGS_CHANGED,
  PROVIDER_RUNTIME_MODES,
  parseWorkspaceLink,
  viewLinkOf,
} from '../common';
import type { AgentTurnNotice } from './activity';
import {
  nextAgentActivity,
  turnNotice,
  unreadOnly,
  withOwnMarks,
  withoutConversation,
} from './activity';
import {
  checkClaudeCode,
  installClaudeCode,
  openClaudeLogin,
} from './claudeCode';
import { checkMcpAccess } from './gate';
import { imageFileFromDataUrl, resolveAgentImage } from './images';
import { canOpenDirectMessageInView, openAgentLink } from './links';
import type { AgentCommand, AgentManager } from './manager';
import { createAgentManager } from './manager';
import {
  agentAccountMismatch,
  fetchAccountUser,
  fetchRoomLabel,
  fetchUserCard,
  mentionAvatarUrl,
  searchMentions,
} from './mentions';
import {
  keepProviderDetailsIn,
  providerCommand,
  lastProviderDetails,
  providerDetails,
  providerStatuses,
} from './providers';
import type { AgentStore } from './store';
import { openAgentStore } from './store';
import {
  handOffToAgent,
  isAgentEnabled,
  sendToViews,
  takePendingHandOff,
  views,
} from './views';

const findServer = (workspaceUrl: string) =>
  select(({ servers }) => servers.find(({ url }) => url === workspaceUrl));

/** The user logged in to the workspace view; the web client keeps its ID in this cookie, so no script runs in the page. */
const readViewUserId = async (
  workspaceUrl: string
): Promise<string | undefined> => {
  const webContentsId = findServer(workspaceUrl)?.webContentsId;
  const view = webContentsId
    ? electronWebContents.fromId(webContentsId)
    : undefined;
  if (!view || view.isDestroyed()) return undefined;
  const [cookie] = await view.session.cookies.get({
    url: workspaceUrl,
    name: 'rc_uid',
  });
  return cookie?.value || undefined;
};

const readSavedCredentials = (workspaceUrl: string) => {
  const credentials = findServer(workspaceUrl)?.agentCredentials;
  if (!credentials) {
    throw new Error(
      'Add a personal access token for this workspace to use the agent.'
    );
  }
  return {
    workspaceUrl,
    userId: credentials.userId,
    token: safeStorage.decryptString(Buffer.from(credentials.token, 'base64')),
  };
};

/**
 * The saved token of a workspace, only while the workspace view is logged in
 * as the token's user, so another person who logs in at this computer cannot
 * read the workspace with it.
 */
const readCredentials = async (workspaceUrl: string) => {
  const credentials = readSavedCredentials(workspaceUrl);
  if ((await readViewUserId(workspaceUrl)) !== credentials.userId) {
    throw new Error(
      'The agent works only while this workspace is logged in as the user of its token.'
    );
  }
  return credentials;
};

const agentSettings = () => select(({ agentSettings }) => agentSettings);

// A developer can run another ACP agent with a JSON array, e.g. ["/path/to/agent", "--flag"].
const agentCommand = async (
  provider: AgentProvider,
  runtimeMode: AgentRuntimeMode,
  readFolders?: string[]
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
  return providerCommand(provider, settings, runtimeMode, readFolders);
};

let store: AgentStore | undefined;
let manager: AgentManager | undefined;

// The conversation each view shows, so an answer that ends there is not unread.
const viewedConversations = new Map<WebContents, string | null>();
const lastStatuses = new Map<string, AgentStatus>();
let activity: AgentActivity = {};
const UNREAD_KEY = 'unreadConversations';

const publishActivity = (next: AgentActivity) => {
  if (next === activity) return;
  const wasUnread = unreadOnly(activity);
  activity = next;
  dispatch({ type: AGENT_ACTIVITY_CHANGED, payload: activity });
  const unread = unreadOnly(activity);
  // A working or waiting change leaves the unread marks as they were.
  if (JSON.stringify(unread) !== JSON.stringify(wasUnread)) {
    getStore().setSetting(UNREAD_KEY, unread);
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
  if (!Notification.isSupported() || isShownInFocusedWindow(conversationId)) {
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

const trackStatus = (conversationId: string, status: AgentStatus) => {
  const previous = lastStatuses.get(conversationId);
  lastStatuses.set(conversationId, status);
  const workspaceUrl = store?.getConversation(conversationId)?.workspaceUrl;
  if (!workspaceUrl) return;
  const notice = turnNotice(previous, status);
  if (notice) notifyTurn(conversationId, workspaceUrl, notice);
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
  // The unread marks of the last run, for the conversations that still exist.
  const saved = opened.getSetting<AgentActivity>(UNREAD_KEY) ?? {};
  publishActivity({
    ...Object.fromEntries(
      Object.entries(saved).filter(([id]) => opened.getConversation(id))
    ),
    ...activity,
  });
  return opened;
};

/**
 * A conversation with the credentials to read its workspace, when it belongs
 * to the user logged in there now; null for another user's conversation.
 */
const readOwnConversation = async (conversationId: string) => {
  const conversation = getStore().getConversation(conversationId);
  if (!conversation) return null;
  const credentials = await readCredentials(conversation.workspaceUrl);
  return conversation.userId === credentials.userId
    ? { conversation, credentials }
    : null;
};

/** Throws unless the conversation belongs to the user logged in to its workspace now. */
const requireOwnConversation = async (conversationId: string) => {
  const own = await readOwnConversation(conversationId);
  if (!own) throw new Error('This conversation belongs to another user.');
  return own;
};

const getManager = () => {
  manager ??= createAgentManager({
    store: getStore(),
    workingDirectory: path.join(app.getPath('userData'), 'agent', 'workspace'),
    getCredentials: async (workspaceUrl) => readCredentials(workspaceUrl),
    getCommand: agentCommand,
    getSettings: agentSettings,
    getAccountUser: (credentials) => fetchAccountUser(credentials),
    getLocalTools: (workspaceUrl) =>
      isTodosEnabled() ? todoToolsFor(workspaceUrl) : undefined,
    emit: (event) => {
      if (event.type === 'status') {
        trackStatus(event.conversationId, event.status);
      }
      sendToViews('agent/event', event);
    },
  });
  return manager;
};

const requireEnabled = () => {
  if (!isAgentEnabled()) throw new Error('The agent needs Developer Mode.');
};

const requireProvider = (provider: unknown) => {
  if (!AGENT_PROVIDERS.includes(provider as AgentProvider)) {
    throw new Error('Unknown agent.');
  }
};

const verifyToken = async (
  workspaceUrl: string,
  userId: string,
  token: string
) => {
  // A redirect could carry the token to another host, so none is followed.
  const me = new URL('api/v1/me', workspaceUrl.replace(/\/?$/, '/'));
  const response = await fetch(me, {
    headers: { 'x-user-id': userId, 'x-auth-token': token },
    redirect: 'error',
  });
  if (!response.ok) {
    throw new Error(
      'The workspace did not accept this user ID and token. Check both and try again.'
    );
  }
  const { username } = (await response.json()) as { username?: unknown };
  return typeof username === 'string' ? username : userId;
};

const encrypt = (token: string): AgentCredentials['token'] =>
  safeStorage.encryptString(token).toString('base64');

export const setupAgent = () => {
  keepProviderDetailsIn(getStore);
  // The tab bar shows the unread marks before the agent view opens.
  if (isAgentEnabled()) getStore();

  handle('agent/attach-view', async (webContents) => {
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
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials) return [];
    getStore().claimConversations(workspaceUrl, credentials.userId);
    const listed = getStore().listUserConversations(
      workspaceUrl,
      credentials.userId
    );
    publishActivity(
      withOwnMarks(activity, workspaceUrl, new Set(listed.map(({ id }) => id)))
    );
    return listed;
  });

  handle('agent/search-conversations', async (_, workspaceUrl, term) => {
    requireEnabled();
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials || term.trim().length < 2) return [];
    return getStore().searchUserConversations(
      workspaceUrl,
      credentials.userId,
      term.trim()
    );
  });

  handle(
    'agent/create-conversation',
    async (_, workspaceUrl, title, provider, runtimeMode) => {
      requireEnabled();
      requireProvider(provider);
      if (!PROVIDER_RUNTIME_MODES[provider].includes(runtimeMode)) {
        throw new Error('This agent cannot run in this mode.');
      }
      const { userId } = await readCredentials(workspaceUrl);
      return getStore().createConversation({
        workspaceUrl,
        userId,
        title,
        agent: provider,
        runtimeMode,
      });
    }
  );

  handle('agent/set-runtime-mode', async (_, conversationId, runtimeMode) => {
    requireEnabled();
    await requireOwnConversation(conversationId);
    await getManager().setRuntimeMode(conversationId, runtimeMode);
  });

  handle('agent/choose-folder', async (webContents) => {
    const window = BrowserWindow.fromWebContents(webContents);
    const options = { properties: ['openDirectory' as const] };
    const { canceled, filePaths } = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    return canceled ? null : filePaths[0] ?? null;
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
    const { conversation } = await requireOwnConversation(conversationId);
    const t = i18next.t.bind(i18next);
    const window = BrowserWindow.fromWebContents(webContents);
    const options = {
      type: 'warning' as const,
      message: t('agent.deleteDialog.message', {
        title: conversation.title || t('agent.newConversation'),
      }),
      detail: t('agent.deleteDialog.detail'),
      buttons: [t('agent.deleteDialog.delete'), t('agent.deleteDialog.cancel')],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    };
    const { response } = window
      ? await dialog.showMessageBox(window, options)
      : await dialog.showMessageBox(options);
    if (response !== 0) return;
    await getManager().close(conversationId);
    getStore().deleteConversation(conversationId);
    lastStatuses.delete(conversationId);
    dropNotification(conversationId);
    publishActivity(withoutConversation(activity, conversationId));
    sendToViews('agent/event', { type: 'deleted', conversationId });
  };

  const togglePin = async (conversationId: string) => {
    const { conversation } = await requireOwnConversation(conversationId);
    getStore().setPinned(conversationId, conversation.pinnedAt === null);
    sendToViews('agent/event', { type: 'updated', conversationId });
  };

  handle('agent/conversation-menu', async (webContents, conversationId) => {
    requireEnabled();
    const { conversation } = await requireOwnConversation(conversationId);
    const t = i18next.t.bind(i18next);
    Menu.buildFromTemplate([
      {
        label: t('agent.conversationMenu.rename'),
        // A native menu takes no text, so the view that opened it edits the title in place.
        click: () =>
          sendToViews('agent/event', { type: 'rename', conversationId }, [
            webContents,
          ]),
      },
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
    const trimmed = title.trim().slice(0, 60);
    if (!trimmed) return;
    getStore().renameConversation(conversationId, trimmed);
    sendToViews('agent/event', { type: 'updated', conversationId });
  });

  handle('agent/view-conversation', async (webContents, conversationId) => {
    viewedConversations.set(webContents, conversationId);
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

  handle('agent/prompt', async (_, conversationId, input) => {
    requireEnabled();
    let workspaceUrl: string;
    try {
      ({
        conversation: { workspaceUrl },
      } = await requireOwnConversation(conversationId));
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
    const done = getManager().prompt(conversationId, { ...input, view });
    try {
      await Promise.race([
        done,
        new Promise((resolve) => setTimeout(resolve, 0)),
      ]);
      done.catch(() => undefined);
      return { ok: true as const };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  handle('agent/resolve-image', async (_, conversationId, src, approved) => {
    requireEnabled();
    const own = await readOwnConversation(conversationId).catch(() => null);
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
    // Only a direct message or an omnichannel room shows an ID in its link.
    if ('error' in parsed || !['direct', 'live'].includes(parsed.roomType)) {
      return null;
    }
    // The label only decorates the link, so a workspace with no usable token shows the plain link.
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials) return null;
    return fetchRoomLabel({ credentials, roomId: parsed.room });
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
      await requireOwnConversation(conversationId);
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
      canOpenDirectMessageInView(conversation.workspaceUrl, id),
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
    if (!(await readOwnConversation(conversationId).catch(() => null)))
      return [];
    return getStore().listSeenPeople(conversationId);
  });

  handle('agent/stored-user-card', async (_, conversationId, username) => {
    requireEnabled();
    const own = await readOwnConversation(conversationId).catch(() => null);
    if (!own) return null;
    const { conversation } = own;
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

  handle('agent/cancel', async (_, conversationId) => {
    await manager?.cancel(conversationId);
  });

  handle(
    'agent/respond-to-permission',
    async (_, conversationId, requestId, optionId) => {
      await manager?.respondToPermission(conversationId, requestId, optionId);
    }
  );

  // A developer's own agent command skips the check, because it may not use Claude Code.
  // The guide helps to set up Claude Code; the picker tells what each other agent needs.
  handle('agent/check-setup', async () =>
    process.env.ROCKETCHAT_DESKTOP_AGENT_COMMAND ||
    !agentSettings().providers.claude.enabled
      ? null
      : checkClaudeCode()
  );

  handle('agent/install-claude-code', async () => {
    requireEnabled();
    return installClaudeCode();
  });

  handle('agent/open-claude-login', async () => {
    requireEnabled();
    await openClaudeLogin();
  });

  handle('agent/has-credentials', async (_, workspaceUrl) =>
    Boolean(findServer(workspaceUrl)?.agentCredentials)
  );

  handle('agent/account-mismatch', async (_, workspaceUrl) => {
    requireEnabled();
    if (!findServer(workspaceUrl)?.agentCredentials) return null;
    const viewUserId = await readViewUserId(workspaceUrl);
    return agentAccountMismatch({
      credentials: readSavedCredentials(workspaceUrl),
      viewUserId,
    }).catch(() => ({ tokenUsername: null }));
  });

  handle('agent/account-user', async (_, workspaceUrl) => {
    requireEnabled();
    if (!findServer(workspaceUrl)?.agentCredentials) return null;
    // Only while the view is logged in as the token's user, as for every read with the token.
    const credentials = await readCredentials(workspaceUrl).catch(() => null);
    if (!credentials) return null;
    const user = await fetchAccountUser(credentials).catch(() => null);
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
    };
  });

  handle('agent/workspace-access', async (_, workspaceUrl) => {
    requireEnabled();
    if (!findServer(workspaceUrl)?.agentCredentials) return null;
    return checkMcpAccess(readSavedCredentials(workspaceUrl));
  });

  handle('agent/save-credentials', async (_, workspaceUrl, userId, token) => {
    try {
      // The token goes only to a workspace the user added.
      if (!findServer(workspaceUrl)) throw new Error('Unknown workspace.');
      requireEnabled();
      // The token can write to the workspace, so it is never saved in plain text.
      // On Linux, the basic_text backend encrypts with a fixed password.
      if (
        !safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' &&
          safeStorage.getSelectedStorageBackend() === 'basic_text')
      ) {
        throw new Error(
          'This computer has no secure storage for the token, so it cannot be saved. On Linux, unlock or install a keyring and try again.'
        );
      }
      const tokenUsername = await verifyToken(
        workspaceUrl,
        userId.trim(),
        token.trim()
      );
      // The agent reads as the user logged in to the workspace, never as someone else.
      if ((await readViewUserId(workspaceUrl)) !== userId.trim()) {
        throw new Error(
          `This token belongs to @${tokenUsername}. Log in to this workspace as @${tokenUsername}, or use a token of the user logged in here.`
        );
      }
      dispatch({
        type: AGENT_CREDENTIALS_SAVED,
        payload: {
          url: workspaceUrl,
          agentCredentials: {
            userId: userId.trim(),
            token: encrypt(token.trim()),
          },
        },
      });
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
    void manager?.closeIdle();
  });

  app.on('before-quit', () => {
    void manager?.closeAll();
    store?.close();
  });
};
