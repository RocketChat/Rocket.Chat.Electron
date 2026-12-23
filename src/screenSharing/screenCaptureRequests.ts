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
// Time for a page to use a source that the app gave to it.
const HANDED_OUT_SOURCE_LIFETIME_MS = 60_000;

const handedOutSources = new WeakMap<
  WebContents,
  { host: string; expiresAt: number }
>();

const hostOf = (url: string | undefined): string => {
  try {
    return new URL(url ?? '').host;
  } catch {
    return '';
  }
};

export const hasScreenSourcePicker = (session: Session): boolean =>
  pickers.has(session);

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

/** Lets the page that the user agreed to use one source from the app. */
export const allowHandedOutSource = (
  webContents: WebContents,
  agreedUrl: string
): void => {
  handedOutSources.set(webContents, {
    host: hostOf(agreedUrl),
    expiresAt: Date.now() + HANDED_OUT_SOURCE_LIFETIME_MS,
  });
};

/** Answers a page's screen request with what the user chooses in the picker. */
export const requestScreenCapture = (
  requester: WebContents | null | undefined,
  requestingUrl: string | undefined,
  callback: (allowed: boolean) => void
): void => {
  if (!requester || requester.isDestroyed()) {
    callback(false);
    return;
  }

  chosenStreams.delete(requester);

  // A page that has a source from the app captures that source, whatever the
  // user chooses in the picker. So it is refused, not asked, when its time is up.
  const handedOut = handedOutSources.get(requester);
  if (handedOut) {
    const allowed =
      handedOut.host !== '' &&
      handedOut.host === hostOf(requestingUrl) &&
      handedOut.host === hostOf(requester.getURL()) &&
      Date.now() < handedOut.expiresAt;
    if (allowed) {
      handedOutSources.set(requester, { ...handedOut, expiresAt: 0 });
    } else {
      handedOutSources.delete(requester);
    }
    callback(allowed);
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
