import type { WebContents } from 'electron';

import type { RoomConferenceRequest } from '../../../ipc/channels';
import { isConferencePageUrl } from '../../../servers/common';
import type { Server } from '../../../servers/common';

// A conference page that hosts the call itself (`/conference/:id`, optionally
// `?scheduled=true`) is built to run in its own window: loaded into a server
// view it replaces the whole app, and reloads keep landing on it. Only the
// `?callUrl=` variant, which opens the call and redirects home, belongs in the
// server view.
export const isConferenceCallPageUrl = (
  pageUrl: string,
  serverUrl: Server['url']
): boolean => {
  if (!isConferencePageUrl(pageUrl, serverUrl)) {
    return false;
  }
  try {
    return !new URL(pageUrl).searchParams.has('callUrl');
  } catch {
    return false;
  }
};

// Conference pages are queued per server and pulled by that server's preload,
// which opens them through the internal video chat window. Pulling instead of
// pushing keeps a request made before the preload listens (e.g. a deep link
// that cold-starts the app) from being lost, and opens it exactly once.
const pendingConferenceUrls = new Map<Server['url'], string>();

export const requestConferenceWindow = (
  serverUrl: Server['url'],
  serverWebContents: WebContents,
  conferenceUrl: string
): void => {
  pendingConferenceUrls.set(serverUrl, conferenceUrl);
  if (!serverWebContents.isDestroyed()) {
    serverWebContents.send('server-view/conference-requested');
  }
};

// Live room requests belong only to the webview that opened the room.
const roomCalls = new WeakMap<
  WebContents,
  { serverUrl: string; urls: string[] }
>();

export const requestRoomConference = (
  serverUrl: string,
  source: WebContents,
  url: string
): void => {
  if (source.isDestroyed()) {
    return;
  }
  const pending = roomCalls.get(source);
  if (pending?.serverUrl === serverUrl) {
    pending.urls.push(url);
  } else {
    roomCalls.set(source, { serverUrl, urls: [url] });
  }
  // Notify even if a previous pull failed and left the queue nonempty.
  source.send('server-view/conference-requested');
};

export const takePendingConferenceUrl = (
  serverUrl: Server['url'] | undefined,
  source?: WebContents
): string | RoomConferenceRequest | null => {
  if (!serverUrl) {
    return null;
  }
  if (source) {
    const pending = roomCalls.get(source);
    if (pending && pending.serverUrl === serverUrl && pending.urls.length) {
      const url = pending.urls.shift() ?? null;
      if (pending.urls.length) {
        source.send('server-view/conference-requested');
      } else {
        roomCalls.delete(source);
        if (pendingConferenceUrls.has(serverUrl)) {
          source.send('server-view/conference-requested');
        }
      }
      return url ? { url, requireWorkspaceSession: true } : null;
    }
  }
  const conferenceUrl = pendingConferenceUrls.get(serverUrl) ?? null;
  pendingConferenceUrls.delete(serverUrl);
  return conferenceUrl;
};
