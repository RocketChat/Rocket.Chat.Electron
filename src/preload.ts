import { contextBridge, webFrame } from 'electron';

import { invoke } from './ipc/renderer';
import type { JitsiMeetElectronAPI } from './jitsi/preload';
import { JitsiMeetElectron } from './jitsi/preload';
import { listenToNotificationsRequests } from './notifications/preload';
import { listenToScreenSharingRequests } from './screenSharing/preload';
import { RocketChatDesktop } from './servers/preload/api';
import { listenToConferenceWindowRequests } from './servers/preload/conferenceWindow';
import { listenToMediaCaptureReports } from './servers/preload/mediaCapture';
import { listenToNavigateToRouteRequests } from './servers/preload/navigateToRoute';
import {
  listenToPresenceChangeRequests,
  markPresenceStoreReady,
} from './servers/preload/presence';
import { setServerUrl } from './servers/preload/urls';
import {
  connectWebClientEvents,
  listenToWebClientEvents,
  onWebClientBooted,
} from './servers/preload/webClientEvents';
import { markPreloadReady } from './servers/preload/whenPreloadReady';
import { createRendererReduxStore, listen } from './store';
import { listenToTelephonyRequests } from './telephony/preload';
import { WEBVIEW_DID_NAVIGATE } from './ui/actions';
import { debounce } from './ui/main/debounce';
import { listenToMessageBoxEvents } from './ui/preload/messageBox';
import { listenToMessageScrollEvents } from './ui/preload/messageScroll';
import { handleTrafficLightsSpacing } from './ui/preload/sidebar';
import { whenReady } from './whenReady';

// Import and apply console override for the main renderer process
import './logging/preload';

declare global {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  interface Window {
    JitsiMeetElectron: JitsiMeetElectronAPI;
  }
}

console.log('[Rocket.Chat Desktop] Preload.ts');

contextBridge.exposeInMainWorld('JitsiMeetElectron', JitsiMeetElectron);
contextBridge.exposeInMainWorld('RocketChatDesktop', RocketChatDesktop);

listenToWebClientEvents();

let retryCount = 0;
let startInProgress = false;

const start = async (): Promise<void> => {
  if (startInProgress) {
    return;
  }
  startInProgress = true;
  console.log('[Rocket.Chat Desktop] Preload.ts start fired');
  const serverUrl = await invoke('server-view/get-url');
  if (!serverUrl) {
    if (retryCount > 5) {
      console.error(
        '[Rocket.Chat Desktop] Failed to retrieve serverUrl after multiple retries'
      );
      startInProgress = false;
      return;
    }
    console.log('[Rocket.Chat Desktop] serverUrl is not defined');
    console.log('[Rocket.Chat Desktop] Preload start - retrying in 1 seconds');
    startInProgress = false;
    retryCount += 1;
    setTimeout(start, 1000);
    return;
  }

  window.removeEventListener('load', start);
  window.removeEventListener('DOMContentLoaded', start);

  setServerUrl(serverUrl);
  listenToMediaCaptureReports();

  await whenReady();

  await createRendererReduxStore();

  markPreloadReady();
  markPresenceStoreReady();

  await invoke('server-view/ready');

  connectWebClientEvents();

  listenToTelephonyRequests();
  listenToNavigateToRouteRequests();
  listenToConferenceWindowRequests();
  listenToPresenceChangeRequests();

  // A Vite client without `window.require` never calls setServerInfo(),
  // because the injected script cannot run there, so its `startup` event must
  // also be enough.
  let integrationsStarted = false;
  const startIntegrations = (source: string): void => {
    if (integrationsStarted) {
      return;
    }
    integrationsStarted = true;
    console.log(`[Rocket.Chat Desktop] web client ready (${source})`);
    listen(
      WEBVIEW_DID_NAVIGATE,
      debounce(() => {
        const resources = webFrame.getResourceUsage();
        // TODO: make this configurable
        if (resources.images.size > 50 * 1024 * 1024) {
          webFrame.clearCache();
        }
      }, 1000 * 30)
    );

    listenToNotificationsRequests();
    listenToScreenSharingRequests();
    listenToMessageBoxEvents();
    listenToMessageScrollEvents();
    handleTrafficLightsSpacing();
  };

  console.log('[Rocket.Chat Desktop] waiting for the web client to start');
  RocketChatDesktop.onReady(() => startIntegrations('server info'));
  onWebClientBooted(() => startIntegrations('startup event'));
};

console.log('[Rocket.Chat Desktop] waiting for window load');
window.addEventListener('load', start);
window.addEventListener('DOMContentLoaded', start);
