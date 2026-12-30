import type { Session, WebContents } from 'electron';
import { webContents as electronWebContents } from 'electron';

import {
  allowHandedOutSource,
  requestScreenCapture,
  setScreenSourcePicker,
} from '../screenCaptureRequests';

jest.mock('electron', () => ({ webContents: { fromFrame: jest.fn() } }));

const streams = { video: { id: 'screen:1:0', name: 'Screen' } } as any;

const createSession = () => {
  const session = { setDisplayMediaRequestHandler: jest.fn() };
  return {
    session: session as unknown as Session,
    share: (frame: unknown, callback: jest.Mock) =>
      session.setDisplayMediaRequestHandler.mock.calls[0][0](
        { frame },
        callback
      ),
  };
};

const PAGE_URL = 'https://chat.example.com/channel/general';

const createPage = (session: Session, url = PAGE_URL) => {
  const page = {
    session,
    mainFrame: {},
    getURL: jest.fn(() => url),
    isDestroyed: jest.fn(() => false),
  };
  return page as typeof page & WebContents;
};

describe('screen capture requests', () => {
  const pick = jest.fn();

  beforeEach(() => {
    pick.mockReset();
  });

  it('waits for the picker and uses its answer for the share', () => {
    const { session, share } = createSession();
    const page = createPage(session);
    jest.mocked(electronWebContents.fromFrame).mockReturnValue(page);
    setScreenSourcePicker(session, pick);
    const allowed = jest.fn();

    requestScreenCapture(page, PAGE_URL, allowed);
    expect(allowed).not.toHaveBeenCalled();
    pick.mock.calls[0][1](streams);
    expect(allowed).toHaveBeenCalledWith(true);

    const shared = jest.fn();
    share(page.mainFrame, shared);
    expect(shared).toHaveBeenCalledWith(streams);
    expect(pick).toHaveBeenCalledTimes(1);

    share(page.mainFrame, jest.fn());
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it('refuses when the user cancels the picker', () => {
    const { session } = createSession();
    setScreenSourcePicker(session, pick);
    const allowed = jest.fn();

    requestScreenCapture(createPage(session), PAGE_URL, allowed);
    pick.mock.calls[0][1](null);

    expect(allowed).toHaveBeenCalledWith(false);
  });

  it('refuses without a picker or a page', () => {
    const { session } = createSession();
    const allowed = jest.fn();

    requestScreenCapture(createPage(session), PAGE_URL, allowed);
    requestScreenCapture(undefined, PAGE_URL, allowed);

    expect(allowed.mock.calls).toEqual([[false], [false]]);
  });

  it('accepts a source from the app one time, for the page that received it', () => {
    const { session } = createSession();
    setScreenSourcePicker(session, pick);
    const page = createPage(session);
    const allowed = jest.fn();
    allowHandedOutSource(page, PAGE_URL);

    requestScreenCapture(createPage(session), PAGE_URL, jest.fn());
    expect(pick).toHaveBeenCalledTimes(1);

    requestScreenCapture(page, PAGE_URL, allowed);
    expect(allowed).toHaveBeenCalledWith(true);
    expect(pick).toHaveBeenCalledTimes(1);

    requestScreenCapture(page, PAGE_URL, allowed);
    expect(allowed).toHaveBeenLastCalledWith(false);
    expect(pick).toHaveBeenCalledTimes(1);

    requestScreenCapture(page, PAGE_URL, allowed);
    expect(allowed).toHaveBeenCalledTimes(2);
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it('refuses without the picker when the page moved to another host', () => {
    const { session } = createSession();
    setScreenSourcePicker(session, pick);
    const page = createPage(session);
    const allowed = jest.fn();
    allowHandedOutSource(page, PAGE_URL);
    page.getURL.mockReturnValue('https://other.example.com/');

    requestScreenCapture(page, PAGE_URL, allowed);

    expect(allowed).toHaveBeenCalledWith(false);
    expect(pick).not.toHaveBeenCalled();
  });

  it('refuses without the picker when another site in the page asks', () => {
    const { session } = createSession();
    setScreenSourcePicker(session, pick);
    const page = createPage(session);
    const allowed = jest.fn();
    allowHandedOutSource(page, PAGE_URL);

    requestScreenCapture(page, 'https://other.example.com/', allowed);

    expect(allowed).toHaveBeenCalledWith(false);
    expect(pick).not.toHaveBeenCalled();
  });

  it('refuses without the picker when the user agreed for the previous page', () => {
    const { session } = createSession();
    setScreenSourcePicker(session, pick);
    const page = createPage(session);
    const allowed = jest.fn();
    allowHandedOutSource(page, 'https://previous.example.com/');

    requestScreenCapture(page, PAGE_URL, allowed);

    expect(allowed).toHaveBeenCalledWith(false);
    expect(pick).not.toHaveBeenCalled();
  });

  it('refuses without the picker when the page waited too long', () => {
    const { session } = createSession();
    setScreenSourcePicker(session, pick);
    const page = createPage(session);
    const allowed = jest.fn();
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    allowHandedOutSource(page, PAGE_URL);
    now.mockReturnValue(61_000);

    requestScreenCapture(page, PAGE_URL, allowed);
    now.mockRestore();

    expect(allowed).toHaveBeenCalledWith(false);
    expect(pick).not.toHaveBeenCalled();
  });
});
