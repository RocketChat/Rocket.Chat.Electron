import type { WebContents } from 'electron';

import { setupServerViewDisplayMedia } from '../../../screenSharing/serverViewScreenSharing';
import { createMainReduxStore, dispatch, listen } from '../../../store';
import { WEBVIEW_READY } from '../../actions';
import { attachGuestWebContentsEvents } from './index';

// Real store: the fault was in how listen() sees an action, which a mocked
// store cannot show.
jest.mock('electron', () => ({
  app: {
    userAgentFallback: 'test-agent',
    name: 'Rocket.Chat',
    getVersion: jest.fn(() => '1.0.0'),
  },
  clipboard: { writeText: jest.fn() },
  Menu: { buildFromTemplate: jest.fn(() => ({ popup: jest.fn() })) },
  webContents: { fromId: jest.fn(), getAllWebContents: jest.fn(() => []) },
}));

jest.mock('../../../ipc/main', () => ({
  handle: jest.fn(),
  setTrustedSenderCheck: jest.fn(),
}));

jest.mock('../../../screenSharing/serverViewScreenSharing', () => ({
  setupServerViewDisplayMedia: jest.fn(),
}));

jest.mock('../rootWindow', () => ({
  getRootWindow: jest.fn(() =>
    Promise.resolve({ webContents: { addListener: jest.fn() } })
  ),
}));

describe('serverView setup on WEBVIEW_READY with the real store', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  // The supported-versions check listens first and dispatches its loading
  // state at once (DSK-255 startup order). Any other earlier listener can also
  // fail.
  it.each([
    [
      'dispatches',
      () => {
        dispatch({ type: 'test/nested-dispatch' } as any);
      },
    ],
    [
      'throws',
      () => {
        throw new Error('earlier listener failed');
      },
    ],
  ])(
    'runs in full when an earlier WEBVIEW_READY listener %s',
    async (_, earlierListener) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      createMainReduxStore();
      listen(WEBVIEW_READY, earlierListener);
      await attachGuestWebContentsEvents();

      const guestWebContents = {
        addListener: jest.fn(),
        on: jest.fn(),
        setAudioMuted: jest.fn(),
        setWindowOpenHandler: jest.fn(),
        session: { setPermissionRequestHandler: jest.fn() },
      };
      (
        jest.requireMock('electron').webContents.fromId as jest.Mock
      ).mockReturnValue(guestWebContents as unknown as WebContents);

      dispatch({
        type: WEBVIEW_READY,
        payload: { url: 'https://open.rocket.chat/', webContentsId: 7 },
      });

      expect(guestWebContents.addListener).toHaveBeenCalledWith(
        'context-menu',
        expect.any(Function)
      );
      expect(guestWebContents.on).toHaveBeenCalledWith(
        'will-navigate',
        expect.any(Function)
      );
      expect(
        guestWebContents.session.setPermissionRequestHandler
      ).toHaveBeenCalled();
      expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(
        guestWebContents
      );
    }
  );
});
