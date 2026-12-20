import type { E2EESearchEvent, E2EESearchSender } from './ipc';
import { createRefusedCallLog, E2EE_SEARCH_GENERIC_ERROR } from './ipc';
import {
  validateRoomInfos,
  validateSettingsRid,
  validateUserId,
} from './settings';
import type { E2EESearchSettingsStore } from './settingsStore';
import type { E2EESearchSettings } from './types';
import { E2EESearchInputError } from './validate';

export const E2EE_SEARCH_SETTINGS_CHANNEL = 'e2ee-search/settings';
export const E2EE_SEARCH_SETTINGS_EVENT_CHANNEL =
  'e2ee-search/settings-changed';

export const SETTINGS_BRIDGE_METHODS = [
  'getSettings',
  'indexRoom',
  'setRoomNames',
  'openSettings',
] as const;

export type SettingsBridgeMethod = (typeof SETTINGS_BRIDGE_METHODS)[number];

// Settings calls are few: login, a click, a change of the room list.
const MAX_SETTINGS_CALLS_IN_FLIGHT_PER_WEBVIEW = 4;

type SettingsBridgeDeps = {
  resolveServerUrl(event: E2EESearchEvent): string | undefined;
  // True only when the server confirms that the login session of the sender
  // belongs to `userId`, as for an open of the index.
  verifyUserId(
    event: E2EESearchEvent,
    serverUrl: string,
    userId: string
  ): Promise<boolean>;
  store: E2EESearchSettingsStore;
  openSettings(): void;
  logError(method: SettingsBridgeMethod, error: unknown): void;
  // A refused call, at most once per webview and REFUSED_LOG_INTERVAL_MS.
  logRefused?(method: string, error: unknown): void;
};

type Binding = {
  serverUrl: string;
  userId: string;
  sender: E2EESearchSender;
};

// The part of `RocketChatDesktop.e2eeSearch` that reads and changes the
// settings. The server comes from the sender, and the server must confirm the
// user, so a page reads and changes only the settings of its own user.
export const createE2EESearchSettingsBridge = (deps: SettingsBridgeDeps) => {
  // The user that each document confirmed. A navigation or a logout ends it.
  const bindings = new Map<number, Binding>();
  // A navigation gives the webview a new token, so a check that started in
  // the old document cannot bind the new one.
  const documents = new Map<number, object>();
  const watched = new Set<number>();
  // The server of each page that called getSettings, so a logout reaches
  // also a page whose first check is still in flight.
  const senderServers = new Map<number, string>();
  const callsInFlight = new Map<number, number>();
  const refusedCalls = createRefusedCallLog(
    (method) =>
      (SETTINGS_BRIDGE_METHODS as readonly unknown[]).includes(method),
    deps.logRefused
  );

  const watch = (sender: E2EESearchSender) => {
    if (watched.has(sender.id)) return;
    watched.add(sender.id);
    sender.on('did-navigate', () => {
      documents.set(sender.id, {});
      bindings.delete(sender.id);
    });
    sender.once('destroyed', () => {
      watched.delete(sender.id);
      documents.delete(sender.id);
      bindings.delete(sender.id);
      senderServers.delete(sender.id);
      refusedCalls.forget(sender.id);
    });
  };

  const documentOf = (senderId: number) => {
    let token = documents.get(senderId);
    if (!token) {
      token = {};
      documents.set(senderId, token);
    }
    return token;
  };

  const bindingOf = (sender: E2EESearchSender, serverUrl: string) => {
    const binding = bindings.get(sender.id);
    if (!binding || binding.serverUrl !== serverUrl) {
      throw new E2EESearchInputError('call getSettings first');
    }
    return binding;
  };

  const getSettings = async (
    event: E2EESearchEvent,
    serverUrl: string,
    rawUserId: unknown
  ): Promise<E2EESearchSettings> => {
    const userId = validateUserId(rawUserId);
    const { sender } = event;
    watch(sender);
    senderServers.set(sender.id, serverUrl);
    const current = bindings.get(sender.id);
    if (current?.serverUrl === serverUrl && current.userId === userId) {
      return deps.store.get(serverUrl, userId);
    }
    const token = documentOf(sender.id);
    let owned: boolean;
    try {
      owned = (await deps.verifyUserId(event, serverUrl, userId)) === true;
    } catch (error) {
      deps.logError('getSettings', error);
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    if (documents.get(sender.id) !== token) {
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    if (!owned)
      throw new Error(
        'E2EE search settings refused: the login session is missing, expired or of another user'
      );
    bindings.set(sender.id, { serverUrl, userId, sender });
    deps.store.setCurrentUser(serverUrl, userId);
    return deps.store.get(serverUrl, userId);
  };

  const handle = async (
    event: E2EESearchEvent,
    serverUrl: string,
    method: SettingsBridgeMethod,
    args: unknown[]
  ): Promise<unknown> => {
    switch (method) {
      case 'getSettings':
        return getSettings(event, serverUrl, args[0]);

      case 'indexRoom': {
        const rid = validateSettingsRid(args[0]);
        const { userId } = bindingOf(event.sender, serverUrl);
        return deps.store.update(serverUrl, userId, (current) =>
          current.rooms.includes(rid)
            ? current
            : { ...current, rooms: [...current.rooms, rid] }
        );
      }

      case 'setRoomNames': {
        const rooms = validateRoomInfos(args[0]);
        const { userId } = bindingOf(event.sender, serverUrl);
        deps.store.setRoomNames(serverUrl, userId, rooms);
        return undefined;
      }

      case 'openSettings':
        deps.openSettings();
        return undefined;
    }
  };

  const handleCheckedEvent = async (
    event: E2EESearchEvent,
    method: unknown,
    ...args: unknown[]
  ): Promise<unknown> => {
    if (!(SETTINGS_BRIDGE_METHODS as readonly unknown[]).includes(method)) {
      throw new E2EESearchInputError('unknown E2EE search method');
    }
    const serverUrl = deps.resolveServerUrl(event);
    if (!serverUrl) {
      throw new Error('E2EE search is available only to server webviews');
    }
    const senderId = event.sender.id;
    const inFlight = callsInFlight.get(senderId) ?? 0;
    if (inFlight >= MAX_SETTINGS_CALLS_IN_FLIGHT_PER_WEBVIEW) {
      throw new Error(E2EE_SEARCH_GENERIC_ERROR);
    }
    callsInFlight.set(senderId, inFlight + 1);
    try {
      return await handle(
        event,
        serverUrl,
        method as SettingsBridgeMethod,
        args
      );
    } finally {
      const left = (callsInFlight.get(senderId) ?? 1) - 1;
      if (left > 0) callsInFlight.set(senderId, left);
      else callsInFlight.delete(senderId);
    }
  };

  const handleEvent = async (
    event: E2EESearchEvent,
    method: unknown,
    ...args: unknown[]
  ): Promise<unknown> => {
    try {
      return await handleCheckedEvent(event, method, ...args);
    } catch (error) {
      refusedCalls.refuse(event.sender.id, method, error);
      throw error;
    }
  };

  // A logout signal of the server: the next user must confirm again.
  const endUserSession = (serverUrl: string) => {
    for (const [senderId, url] of senderServers) {
      if (url !== serverUrl) continue;
      bindings.delete(senderId);
      documents.set(senderId, {});
    }
  };

  // Sends a change to the documents of that server and user.
  const unsubscribe = deps.store.onChange(({ serverUrl, userId, settings }) => {
    for (const binding of bindings.values()) {
      if (binding.serverUrl !== serverUrl || binding.userId !== userId) {
        continue;
      }
      binding.sender.send?.(E2EE_SEARCH_SETTINGS_EVENT_CHANNEL, settings);
    }
  });

  // The web client tries a failed open again when its settings change. After
  // Clear local search index, an open that the user index limit refused can
  // succeed, so each page gets its settings again.
  const resendSettings = () => {
    for (const { serverUrl, userId, sender } of bindings.values()) {
      sender.send?.(
        E2EE_SEARCH_SETTINGS_EVENT_CHANNEL,
        deps.store.get(serverUrl, userId)
      );
    }
  };

  return Object.assign(handleEvent, {
    endUserSession,
    resendSettings,
    dispose: unsubscribe,
  });
};
