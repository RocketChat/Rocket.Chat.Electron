import { desktopCapturer } from 'electron';

import { handle } from '../ipc/main';
import { allowHandedOutSource } from '../screenSharing/screenCaptureRequests';
import { listen } from '../store';
import { JITSI_SERVER_CAPTURE_SCREEN_PERMISSIONS_CLEARED } from './actions';
import { isJitsiServerAllowed } from './main';

// Answers given without "don't ask again", per host, for this run only.
const sessionAnswers = new Map<string, boolean>();
const pendingAsks = new Map<string, ReturnType<typeof isJitsiServerAllowed>>();

export const handleJitsiDesktopCapturerGetSources = () => {
  listen(JITSI_SERVER_CAPTURE_SCREEN_PERMISSIONS_CLEARED, () => {
    sessionAnswers.clear();
  });

  handle('jitsi-desktop-capturer-get-sources', async (webContents, [opts]) => {
    // The sender's own URL decides, never the origin the page claims.
    const senderUrl = webContents.getURL();
    const { host } = new URL(senderUrl);

    let allowed = sessionAnswers.get(host);
    if (allowed === undefined) {
      // Calls that arrive while the prompt is open wait for the same answer.
      let pending = pendingAsks.get(host);
      if (!pending) {
        pending = isJitsiServerAllowed(senderUrl).finally(() =>
          pendingAsks.delete(host)
        );
        pendingAsks.set(host, pending);
      }
      const answer = await pending;
      allowed = answer.allowed;
      if (!answer.dontAskAgain) sessionAnswers.set(host, allowed);
    }

    if (!allowed) return [];

    const sources = await desktopCapturer.getSources(opts);
    if (sources.length > 0) allowHandedOutSource(webContents, senderUrl);
    return sources;
  });
};
