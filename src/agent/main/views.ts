import type { WebContents } from 'electron';
import { BrowserWindow } from 'electron';

import { invoke } from '../../ipc/main';
import { select } from '../../store';
import { selectIsDeveloperModeEnabled } from '../../ui/selectors';
import type { AgentHandOff } from '../common';

// This module does not load the agent manager, so the context menu can hand off
// a message without loading the agent itself.

/** The agent is a Developer Mode experiment until it ships. */
export const isAgentEnabled = () => select(selectIsDeveloperModeEnabled);

// Every open agent view (in the main window or in its own window) gets the same events.
export const views = new Set<WebContents>();
let pendingHandOff: AgentHandOff | null = null;
let openAgentView: () => void = () => undefined;

/** The agent window module registers how to open the agent view for a hand-off. */
export const setAgentViewOpener = (open: () => void) => {
  openAgentView = open;
};

/** A new view takes the hand-off that waited for it. */
export const takePendingHandOff = () => {
  const handOff = pendingHandOff;
  pendingHandOff = null;
  return handOff;
};

export const sendToViews = (
  channel: 'agent/event' | 'agent/hand-off',
  payload: unknown,
  targets: Iterable<WebContents> = views
) => {
  for (const webContents of targets) {
    if (webContents.isDestroyed()) continue;
    // The view answers each message; nothing waits for that answer.
    void (invoke as (...args: unknown[]) => Promise<unknown>)(
      webContents,
      channel,
      payload
    ).catch(() => undefined);
  }
};

export const handOffToAgent = (handOff: AgentHandOff) => {
  const latest = [...views].pop();
  if (latest && !latest.isDestroyed()) {
    const window = BrowserWindow.fromWebContents(latest);
    window?.show();
    window?.focus();
    sendToViews('agent/hand-off', handOff, [latest]);
    return;
  }
  pendingHandOff = handOff;
  openAgentView();
};
