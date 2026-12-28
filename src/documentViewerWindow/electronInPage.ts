import type { DocumentViewerBridge } from './preload';

declare global {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  interface Window {
    documentViewerBridge: DocumentViewerBridge;
  }
}

type Listener = (event: undefined, ...args: any[]) => void;

const subscriptions = new Map<string, Map<Listener, () => void>>();

const on = (channel: string, listener: Listener): void => {
  const stop = window.documentViewerBridge.on(channel, (...args) =>
    listener(undefined, ...args)
  );
  const listeners = subscriptions.get(channel) ?? new Map();
  listeners.set(listener, stop);
  subscriptions.set(channel, listeners);
};

const off = (channel: string, listener: Listener): void => {
  subscriptions.get(channel)?.get(listener)?.();
  subscriptions.get(channel)?.delete(listener);
};

/**
 * Stands in for the `electron` module in the viewer's page bundle, so that the
 * components it shares with the other windows work without Node access.
 */
export const ipcRenderer = {
  invoke: (channel: string, ...args: unknown[]): Promise<unknown> =>
    window.documentViewerBridge.invoke(channel, ...args),
  on,
  off,
  removeListener: off,
  // The main process ignores replies to store actions, the only ones sent here.
  send: (): void => undefined,
};

/** The store module names it, but only its main-process half uses it. */
export const ipcMain = undefined;
