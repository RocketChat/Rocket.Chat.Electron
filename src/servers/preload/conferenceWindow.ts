import { ipcRenderer } from 'electron';

import { invoke } from '../../ipc/renderer';
import { openInternalVideoChatWindow } from './internalVideoChatWindow';

// Conference call pages are queued by the main process
// (ui/main/serverView/conferenceWindow.ts) and pulled from here.
// `/conference/:id` is the Pexip provider's embedded call page, which needs the
// Pexip session sharing to load signed in.
const openPendingConference = async (): Promise<void> => {
  // A failed pull can leave work queued without another notification.
  const request = await invoke('server-view/take-pending-conference').catch(
    () => invoke('server-view/take-pending-conference')
  );
  if (typeof request === 'string') {
    openInternalVideoChatWindow(request, { providerName: 'pexip' });
  } else if (request) {
    openInternalVideoChatWindow(request.url, {
      providerName: 'pexip',
      requireWorkspaceSession: request.requireWorkspaceSession,
    });
  }
};

const openPendingConferenceSafely = (): void => {
  openPendingConference().catch((error) => {
    console.error('Failed to open conference window:', error);
  });
};

let listening = false;

export const listenToConferenceWindowRequests = (): void => {
  if (listening) {
    return;
  }
  listening = true;

  ipcRenderer.on(
    'server-view/conference-requested',
    openPendingConferenceSafely
  );
  openPendingConferenceSafely();
};
