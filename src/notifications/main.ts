import { createHash } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import path from 'path';

import type { NativeImage } from 'electron';
import { Notification, nativeImage } from 'electron';
import i18next from 'i18next';

import { name as packageName } from '../../package.json';
import { ownerOnlyDirMode, ownerOnlyFileMode } from '../app/main/ownerOnlyFile';
import { invoke } from '../ipc/main';
import { loggers } from '../logging/scopes';
import { dispatch, dispatchSingle, listen, select } from '../store';
import type { ActionIPCMeta } from '../store/actions';
import { hasMeta } from '../store/fsa';
import { getCurrentRootWindow, getRootWindow } from '../ui/main/rootWindow';
import { focusSecondaryWindow } from '../ui/main/secondaryWindowFocus';
import { getServerUrlByWebContentsId } from '../ui/main/serverView';
import {
  NOTIFICATIONS_CREATE_REQUESTED,
  NOTIFICATIONS_CREATE_RESPONDED,
  NOTIFICATIONS_NOTIFICATION_SHOWN,
  NOTIFICATIONS_NOTIFICATION_CLOSED,
  NOTIFICATIONS_NOTIFICATION_CLICKED,
  NOTIFICATIONS_NOTIFICATION_REPLIED,
  NOTIFICATIONS_NOTIFICATION_ACTIONED,
  NOTIFICATIONS_NOTIFICATION_DISMISSED,
} from './actions';
import attentionDrawing from './attentionDrawing';
import type { ExtendedNotificationOptions } from './common';
import { buildWindowsReplyToastXml } from './main/windowsReplyToastXml';
import { parseActivationArguments } from './parseActivationArguments';

type NotificationRoutingMeta = {
  ipcMeta?: ActionIPCMeta;
  category?: 'DOWNLOADS' | 'SERVER';
};

const MAX_ROUTING_ENTRIES = 200;

// Some servers never close their notifications, so the app forgets the oldest
// open ones to bound memory. The app updates and dismisses only recent ones.
const MAX_OPEN_NOTIFICATIONS = 50;

// Windows rejects a toast tag longer than 64 UTF-16 code units, and a web
// client tag can be longer. Windows gets a stable hash of such a tag. The app
// keeps the tag itself as the key of its own state.
const MAX_WINDOWS_TAG_LENGTH = 64;

// Maps a hashed id back to its tag. It is separate from the routing data, so a
// card whose routing entry was evicted still reaches the handler of its tag.
const longTagsByNativeId = new Map<string, string>();
const MAX_LONG_TAGS = 1000;

const getNativeNotificationId = (id: string): string => {
  if (process.platform !== 'win32' || id.length <= MAX_WINDOWS_TAG_LENGTH) {
    return id;
  }
  const nativeId = createHash('sha1').update(id).digest('hex');
  longTagsByNativeId.delete(nativeId);
  longTagsByNativeId.set(nativeId, id);
  if (longTagsByNativeId.size > MAX_LONG_TAGS) {
    longTagsByNativeId.delete(longTagsByNativeId.keys().next().value!);
  }
  return nativeId;
};

const shouldUseActivationRouting = (): boolean =>
  process.platform === 'win32' &&
  typeof Notification.handleActivation === 'function';

const resolveIcon = async (
  iconUrl: string | undefined
): Promise<NativeImage | undefined> => {
  if (!iconUrl) {
    return undefined;
  }

  if (/^data:/.test(iconUrl)) {
    return nativeImage.createFromDataURL(iconUrl);
  }

  try {
    const { webContents } = await getRootWindow();
    const dataUri = await invoke(
      webContents,
      'notifications/fetch-icon',
      iconUrl
    );
    return nativeImage.createFromDataURL(dataUri);
  } catch (error) {
    loggers.notifications.error(error);
    return undefined;
  }
};

const notifications = new Map();
// Icon file of each Windows reply toast, kept so an update can rebuild its XML.
const windowsReplyToastIcons = new Map<string, string | undefined>();
// Windows only: instances whose banner already closed but whose Action Center
// card may still be showing, so an explicit dismissal can still remove it.
const closedNotifications = new Map<string, Electron.Notification>();
const notificationTypes = new Map<string, 'voice' | 'text'>();
const notificationCategories = new Map<string, 'DOWNLOADS' | 'SERVER'>();
const notificationRoutingMeta = new Map<string, NotificationRoutingMeta>();
// Electron can fire a Windows toast's `reply` event twice for one submission;
// gate on this until the next `show` resets it (#3467).
const repliedNotifications = new Set<string>();

const setNotificationRoutingMeta = (
  id: string,
  meta: NotificationRoutingMeta
): void => {
  notificationRoutingMeta.set(id, meta);

  if (notificationRoutingMeta.size > MAX_ROUTING_ENTRIES) {
    const oldestId = notificationRoutingMeta.keys().next().value;
    if (oldestId !== undefined) {
      notificationRoutingMeta.delete(oldestId);
    }
  }
};

// The Windows card stays in Action Center, and a reply to it still arrives
// through activation routing, so only other platforms remove the notification.
const forgetOldestNotification = (): void => {
  const [id, notification] = notifications.entries().next().value ?? [];
  if (id === undefined) {
    return;
  }

  notification.removeAllListeners();
  if (!shouldUseActivationRouting()) {
    notification.close();
    notificationRoutingMeta.delete(id);
  }

  notifications.delete(id);
  windowsReplyToastIcons.delete(id);
  repliedNotifications.delete(id);
  notificationCategories.delete(id);
  if (notificationTypes.get(id) === 'voice') {
    attentionDrawing.stopAttention(id);
  }
  notificationTypes.delete(id);
};

// A custom toast XML needs the icon as a file. The name is the hash of the
// image, so one avatar is written once.
const saveToastIcon = async (
  icon: NativeImage | undefined
): Promise<string | undefined> => {
  if (!icon || icon.isEmpty()) {
    return undefined;
  }

  try {
    const png = icon.toPNG();
    const dir = path.join(tmpdir(), `${packageName}-toast-icons`);
    const file = path.join(
      dir,
      `${createHash('sha1').update(png).digest('hex')}.png`
    );
    await mkdir(dir, { recursive: true, mode: ownerOnlyDirMode });
    await writeFile(file, png, { mode: ownerOnlyFileMode });
    return file;
  } catch (error) {
    loggers.notifications.warn('could not save the toast icon', error);
    return undefined;
  }
};

// The content is read after the icon is saved, so that an earlier update that
// finishes late cannot show older text than a later update.
const getWindowsReplyToastXml = async (
  id: string,
  getContent: () => {
    title: string;
    body: string;
    silent?: boolean;
    actions?: string[];
  },
  icon?: NativeImage,
  isCurrent: () => boolean = () => true
): Promise<string> => {
  let iconPath = windowsReplyToastIcons.get(id);
  if (icon || !windowsReplyToastIcons.has(id)) {
    iconPath = await saveToastIcon(icon);
    // A toast closed during the write must not replace the icon of a newer
    // toast with the same tag.
    if (isCurrent()) {
      windowsReplyToastIcons.set(id, iconPath);
    }
  }

  return buildWindowsReplyToastXml({
    id: getNativeNotificationId(id),
    ...getContent(),
    iconPath,
    // A missing translation must not cost the notification its button.
    replyLabel:
      i18next.t('notifications.reply', { defaultValue: 'Reply' }) || 'Reply',
  });
};

const createNotification = async (
  id: string,
  {
    title,
    subtitle,
    body,
    icon,
    silent,
    canReply,
    actions,
    requireInteraction,
    category,
  }: ExtendedNotificationOptions,
  ipcMeta?: ActionIPCMeta
): Promise<string> => {
  const isQuickReplyEnabled = select(
    (state) => state.isNotificationQuickReplyEnabled
  );

  const resolvedIcon = await resolveIcon(icon);
  const hasReply = canReply && isQuickReplyEnabled;

  const notification = new Notification({
    id: getNativeNotificationId(id),
    title,
    subtitle,
    body: body ?? '',
    icon: resolvedIcon,
    silent: silent ?? undefined,
    hasReply,
    actions: actions?.map((action) => ({
      type: 'button',
      text: action.title,
    })),
    ...(requireInteraction !== undefined && { requireInteraction }),
    ...(process.platform === 'win32' &&
      hasReply && {
        toastXml: await getWindowsReplyToastXml(
          id,
          () => ({
            title,
            body: body ?? '',
            silent: silent ?? undefined,
            actions: actions?.map((action) => action.title),
          }),
          resolvedIcon
        ),
      }),
  });

  notification.addListener('show', () => {
    repliedNotifications.delete(id);

    dispatchSingle({
      type: NOTIFICATIONS_NOTIFICATION_SHOWN,
      payload: { id },
      ipcMeta,
    });

    const notificationType = notificationTypes.get(id);
    if (notificationType === 'voice') {
      attentionDrawing.drawAttention(id);
    }
  });

  notification.addListener('close', () => {
    dispatchSingle({
      type: NOTIFICATIONS_NOTIFICATION_CLOSED,
      payload: { id },
      ipcMeta,
    });

    const notification = notifications.get(id);
    notifications.delete(id);
    windowsReplyToastIcons.delete(id);

    // On Windows a toast that times out raises `close` while its Action Center
    // card stays visible and still accepts quick replies. Keep the instance
    // reachable so an explicit dismissal can actually remove that card, but
    // out of `notifications` so a later create with the same tag still builds a
    // fresh notification instead of taking the update path.
    if (shouldUseActivationRouting() && notification) {
      closedNotifications.set(id, notification);

      if (closedNotifications.size > MAX_ROUTING_ENTRIES) {
        const oldestId = closedNotifications.keys().next().value;
        if (oldestId !== undefined) {
          closedNotifications.delete(oldestId);
        }
      }
    }

    const notificationType = notificationTypes.get(id);
    if (notificationType === 'voice') {
      attentionDrawing.stopAttention(id);
    }
    notificationTypes.delete(id);
    notificationCategories.delete(id);
  });

  notification.addListener('click', () => {
    const serverUrl =
      ipcMeta?.webContentsId !== undefined
        ? getServerUrlByWebContentsId(ipcMeta.webContentsId)
        : undefined;
    const notificationCategory =
      notificationCategories.get(id) ??
      notificationRoutingMeta.get(id)?.category;
    dispatchSingle({
      type: NOTIFICATIONS_NOTIFICATION_CLICKED,
      payload: {
        id,
        title,
        ...(serverUrl && { serverUrl }),
        ...(notificationCategory && { category: notificationCategory }),
      },
      ipcMeta,
    });
  });

  if (!shouldUseActivationRouting()) {
    notification.addListener('reply', (_event, reply) => {
      if (repliedNotifications.has(id)) {
        return;
      }
      repliedNotifications.add(id);

      dispatchSingle({
        type: NOTIFICATIONS_NOTIFICATION_REPLIED,
        payload: { id, reply },
        ipcMeta,
      });
    });

    notification.addListener('action', (_event, index) => {
      dispatchSingle({
        type: NOTIFICATIONS_NOTIFICATION_ACTIONED,
        payload: { id, index },
        ipcMeta,
      });
    });
  }

  notifications.set(id, notification);
  if (notifications.size > MAX_OPEN_NOTIFICATIONS) {
    forgetOldestNotification();
  }
  if (category) {
    notificationCategories.set(id, category);
  }
  setNotificationRoutingMeta(id, { ipcMeta, category });

  notification.show();

  return id;
};

const updateNotification = async (
  id: string,
  {
    title,
    body,
    silent,
    renotify: _renotify,
    icon,
    requireInteraction,
    notificationType,
  }: ExtendedNotificationOptions
): Promise<string> => {
  const notification = notifications.get(id);

  if (!notification) {
    return id;
  }

  // An updated notification, such as a ringing call, becomes the newest.
  notifications.delete(id);
  notifications.set(id, notification);

  if (title !== undefined) {
    notification.title = title;
  }

  if (body !== undefined) {
    notification.body = body;
  }

  if (silent !== undefined) {
    notification.silent = silent;
  }

  const resolvedIcon = icon !== undefined ? await resolveIcon(icon) : undefined;
  if (resolvedIcon) {
    notification.icon = resolvedIcon;
  }

  if (requireInteraction !== undefined) {
    notification.requireInteraction = requireInteraction;
  }

  if (process.platform === 'win32' && notification.hasReply) {
    const isCurrent = () => notifications.get(id) === notification;
    const toastXml = await getWindowsReplyToastXml(
      id,
      () => ({
        title: notification.title,
        body: notification.body,
        silent: notification.silent,
        actions: notification.actions.map(
          ({ text }: Electron.NotificationAction) => text
        ),
      }),
      resolvedIcon,
      isCurrent
    );

    // The user can close the toast while its icon is saved. Showing it then
    // would bring back a toast that the user dismissed.
    if (!isCurrent()) {
      return id;
    }

    notification.toastXml = toastXml;
  }

  let changedToVoice = false;
  if (notificationType !== undefined) {
    const previousType = notificationTypes.get(id);
    notificationTypes.set(id, notificationType);

    if (previousType === 'voice' && notificationType !== 'voice') {
      attentionDrawing.stopAttention(id);
    } else if (previousType !== 'voice' && notificationType === 'voice') {
      changedToVoice = true;
    }
  }

  notification.show();

  if (changedToVoice) {
    attentionDrawing.drawAttention(id);
  }

  return id;
};

const restoreRootWindow = (): void => {
  try {
    focusSecondaryWindow(getCurrentRootWindow());
  } catch (error) {
    loggers.notifications.warn(
      'Could not restore window for notification',
      error
    );
  }
};

const handleCreateEvent = async (
  { tag, ...options }: ExtendedNotificationOptions,
  ipcMeta?: ActionIPCMeta
): Promise<string> => {
  if (tag && notifications.has(tag)) {
    return updateNotification(tag, options);
  }

  // Only incoming calls may raise the window, and only when first shown, so
  // updates of the same call do not steal focus again.
  if (options.restoreWindow && options.notificationType === 'voice') {
    restoreRootWindow();
  }

  const id = tag || Math.random().toString(36).slice(2);
  notificationTypes.set(id, options.notificationType || 'text');
  try {
    return await createNotification(id, options, ipcMeta);
  } catch (error) {
    loggers.notifications.error('could not create notification', id, error);
    notificationTypes.delete(id);
    return id;
  }
};

export const handleNotificationActivation = (
  details: Electron.ActivationArguments
): void => {
  const { tag: nativeId, type } = parseActivationArguments(details.arguments);

  if (!nativeId) {
    loggers.notifications.warn(
      'could not parse notification id from activation arguments',
      details.arguments
    );
    return;
  }

  const tag = longTagsByNativeId.get(nativeId) ?? nativeId;

  // An Action Center card outlives its banner and the app-side `close()`, so a
  // reply can arrive after the routing metadata was evicted (LRU overflow, or
  // the web client's auto-close timer). Losing the metadata only costs us the
  // target webContents, so fall back to a broadcast: both renderer handlers key
  // off the notification id, and only the view that created it has an entry.
  const routingMeta = notificationRoutingMeta.get(tag);
  if (!routingMeta) {
    loggers.notifications.warn(
      `no routing metadata for notification ${tag}; broadcasting activation`
    );
  }

  const ipcMeta = routingMeta?.ipcMeta;

  const dispatchActivation = <Action extends Parameters<typeof dispatch>[0]>(
    action: Action
  ): void => {
    if (ipcMeta) {
      dispatchSingle({ ...action, ipcMeta });
      return;
    }
    dispatch(action);
  };

  if (type === 'reply' && details.reply !== undefined) {
    if (repliedNotifications.has(tag)) {
      return;
    }
    repliedNotifications.add(tag);

    dispatchActivation({
      type: NOTIFICATIONS_NOTIFICATION_REPLIED,
      payload: { id: tag, reply: details.reply },
    });
    return;
  }

  if (type === 'action') {
    dispatchActivation({
      type: NOTIFICATIONS_NOTIFICATION_ACTIONED,
      payload: { id: tag, index: details.actionIndex ?? 0 },
    });
  }
};

export const setupNotifications = (): void => {
  listen(NOTIFICATIONS_CREATE_REQUESTED, async (action) => {
    if (!hasMeta(action)) {
      return;
    }
    dispatch({
      type: NOTIFICATIONS_CREATE_RESPONDED,
      payload: await handleCreateEvent(action.payload, action.ipcMeta),
      meta: {
        id: action.meta.id,
        response: true,
      },
    });
  });

  listen(NOTIFICATIONS_NOTIFICATION_DISMISSED, (action) => {
    const notificationId = String(action.payload.id);
    const notificationType = notificationTypes.get(notificationId);

    // The banner may already have timed out, which removes the instance from
    // `notifications` but leaves the Action Center card in place; fall back to
    // the closed instance so this dismissal actually removes that card.
    (
      notifications.get(notificationId) ??
      closedNotifications.get(notificationId)
    )?.close();
    closedNotifications.delete(notificationId);

    if (notificationType === 'voice') {
      attentionDrawing.stopAttention(notificationId);
    }
    notificationTypes.delete(notificationId);

    // Keep the routing metadata on Windows: the web client auto-closes every
    // notification a few seconds after showing it, yet its Action Center card
    // stays repliable, so dropping the metadata here is what silently lost
    // late replies. The bounded LRU in setNotificationRoutingMeta reclaims it.
    if (!shouldUseActivationRouting()) {
      notificationRoutingMeta.delete(notificationId);
    }
  });

  if (shouldUseActivationRouting()) {
    Notification.handleActivation(handleNotificationActivation);
  }
};
