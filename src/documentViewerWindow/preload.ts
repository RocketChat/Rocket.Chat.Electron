import type { IpcRendererEvent } from 'electron';
import { contextBridge, ipcRenderer } from 'electron';

import { I18N_LNG_REQUESTED, I18N_LNG_RESPONDED } from '../i18n/actions';
import { WEBVIEW_PDF_VIEWER_ATTACHED } from '../ui/actions';
import { WINDOW_MAXIMIZED_CHANNEL } from '../ui/windowChrome/channels';
import { DOCUMENT_CHANNEL, TRANSPARENCY_CHANNEL } from './constants';

const INITIAL_STATE_CHANNEL = 'redux/get-initial-state';
const ACTION_CHANNEL = 'redux/action-dispatched';

const INVOKE_CHANNELS = new Set([
  INITIAL_STATE_CHANNEL,
  ACTION_CHANNEL,
  'document-viewer/fetch-content',
  'document-viewer-window/open-link',
  'document-viewer-window/save-document',
  'secondary-window/close',
  'secondary-window/is-maximized',
  'secondary-window/minimize',
  'secondary-window/toggle-maximize',
]);

const EVENT_CHANNELS = new Set([
  ACTION_CHANNEL,
  DOCUMENT_CHANNEL,
  TRANSPARENCY_CHANNEL,
  WINDOW_MAXIMIZED_CHANNEL,
]);

const SENT_ACTIONS = new Set<unknown>([
  I18N_LNG_REQUESTED,
  WEBVIEW_PDF_VIEWER_ATTACHED,
]);

/**
 * All that the viewer page can reach outside itself. The page renders content
 * from other users, so it never gets the app state, and it can send and receive
 * only the store actions this window needs.
 */
const bridge = {
  platform: process.platform,

  invoke: async (channel: string, ...args: unknown[]): Promise<unknown> => {
    if (!INVOKE_CHANNELS.has(channel)) {
      throw new Error(`Channel not allowed: ${channel}`);
    }

    if (channel === INITIAL_STATE_CHANNEL) {
      // Asking is also what subscribes this window to store actions.
      await ipcRenderer.invoke(channel);
      return {};
    }

    if (channel === ACTION_CHANNEL) {
      const { type } = (args[0] ?? {}) as { type?: unknown };
      if (!SENT_ACTIONS.has(type)) {
        throw new Error(`Action not allowed: ${String(type)}`);
      }
    }

    return ipcRenderer.invoke(channel, ...args);
  },

  /** Returns the function that stops listening. */
  on: (
    channel: string,
    listener: (...args: unknown[]) => void
  ): (() => void) => {
    if (!EVENT_CHANNELS.has(channel)) {
      throw new Error(`Channel not allowed: ${channel}`);
    }

    const handleEvent = (_event: IpcRendererEvent, ...args: any[]): void => {
      if (channel === ACTION_CHANNEL && args[1]?.type !== I18N_LNG_RESPONDED) {
        return;
      }
      listener(...args);
    };

    ipcRenderer.on(channel, handleEvent);
    return () => {
      ipcRenderer.removeListener(channel, handleEvent);
    };
  },
};

export type DocumentViewerBridge = typeof bridge;

contextBridge.exposeInMainWorld('documentViewerBridge', bridge);
