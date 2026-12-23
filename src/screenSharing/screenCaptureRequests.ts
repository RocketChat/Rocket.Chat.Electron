import type { Session, WebContents, WebFrameMain } from 'electron';
import { webContents as electronWebContents } from 'electron';

import type { DisplayMediaCallback } from './screenPicker/types';

type SourcePicker = (
  frame: WebFrameMain | null,
  callback: DisplayMediaCallback
) => void;

type ChosenStreams = Parameters<DisplayMediaCallback>[0];

const pickers = new WeakMap<Session, SourcePicker>();
const chosenStreams = new WeakMap<WebContents, ChosenStreams>();
const handedOutTo = new WeakMap<WebContents, string>();

const hostOf = (webContents: WebContents): string => {
  try {
    return new URL(webContents.getURL()).host;
  } catch {
    return '';
  }
};

/** Sets the picker that serves every screen sharing request of a session. */
export const setScreenSourcePicker = (
  session: Session,
  pickSource: SourcePicker
): void => {
  pickers.set(session, pickSource);
  session.setDisplayMediaRequestHandler(
    (request, callback) => {
      // Electron's own callback type omits `null`, but its runtime accepts
      // (and requires) it for a clean deny. See DisplayMediaCallback.
      const respond = callback as DisplayMediaCallback;
      const requester = request.frame
        ? electronWebContents.fromFrame(request.frame)
        : undefined;
      const chosen = requester && chosenStreams.get(requester);
      if (requester && chosen) {
        chosenStreams.delete(requester);
        respond(chosen);
        return;
      }
      pickSource(request.frame, respond);
    },
    { useSystemPicker: false }
  );
};

/** Lets a page use, one time, a source that it received from the app. */
export const allowHandedOutSource = (webContents: WebContents): void => {
  handedOutTo.set(webContents, hostOf(webContents));
};

/** Answers a page's screen request with what the user chooses in the picker. */
export const requestScreenCapture = (
  requester: WebContents | null | undefined,
  callback: (allowed: boolean) => void
): void => {
  if (!requester || requester.isDestroyed()) {
    callback(false);
    return;
  }

  chosenStreams.delete(requester);

  const handedOutHost = handedOutTo.get(requester);
  handedOutTo.delete(requester);
  if (handedOutHost && handedOutHost === hostOf(requester)) {
    callback(true);
    return;
  }

  const pickSource = pickers.get(requester.session);
  if (!pickSource) {
    callback(false);
    return;
  }

  pickSource(requester.mainFrame, (streams) => {
    const allowed = Boolean(streams?.video) && !requester.isDestroyed();
    if (allowed) chosenStreams.set(requester, streams);
    callback(allowed);
  });
};
