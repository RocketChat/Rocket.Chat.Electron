import type { WebContents } from 'electron';

import { setupServerViewDisplayMedia } from '../../../screenSharing/serverViewScreenSharing';
import { SERVERS_LOADED } from '../../../servers/actions';
import { checkSupportedVersionServers } from '../../../servers/supportedVersions/main';
import { createMainReduxStore, dispatch, listen } from '../../../store';
import {
  WEBVIEW_READY,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
} from '../../actions';
import { attachGuestWebContentsEvents } from './index';

// Real store: the fault was in how listen() sees an action, which a mocked
// store cannot show.
// The test runner talks to Electron through the real ipcMain, so keep it.
jest.mock('electron', () => ({
  ...jest.requireActual('electron'),
  app: {
    userAgentFallback: 'test-agent',
    name: 'Rocket.Chat',
    getVersion: jest.fn(() => '1.0.0'),
  },
  clipboard: { writeText: jest.fn() },
  Menu: { buildFromTemplate: jest.fn(() => ({ popup: jest.fn() })) },
  powerMonitor: { on: jest.fn() },
  // The supported-versions check gets no network in this spec.
  session: {
    fromPartition: jest.fn(() => ({
      fetch: jest.fn(() => Promise.reject(new Error('offline'))),
      setCertificateVerifyProc: jest.fn(),
    })),
  },
  webContents: { fromId: jest.fn(), getAllWebContents: jest.fn(() => []) },
}));

jest.mock('electron-store');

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

const url = 'https://open.rocket.chat/';

const makeGuest = () => {
  const guest = {
    addListener: jest.fn(),
    on: jest.fn(),
    setAudioMuted: jest.fn(),
    setWindowOpenHandler: jest.fn(),
    session: { setPermissionRequestHandler: jest.fn() },
  };
  (
    jest.requireMock('electron').webContents.fromId as jest.Mock
  ).mockReturnValue(guest as unknown as WebContents);
  return guest;
};

const expectWorkspaceViewSetUp = (guest: ReturnType<typeof makeGuest>) => {
  expect(guest.addListener).toHaveBeenCalledWith(
    'context-menu',
    expect.any(Function)
  );
  expect(guest.on).toHaveBeenCalledWith('will-navigate', expect.any(Function));
  expect(guest.session.setPermissionRequestHandler).toHaveBeenCalled();
  expect(setupServerViewDisplayMedia).toHaveBeenCalledWith(guest);
};

describe('serverView setup on WEBVIEW_READY with the real store', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    jest
      .requireActual('electron')
      .ipcMain.removeHandler('refresh-supported-versions');
  });

  // Any listener registered before the serverView one can dispatch or fail.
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
      createMainReduxStore();
      listen(WEBVIEW_READY, earlierListener);
      await attachGuestWebContentsEvents();
      const guest = makeGuest();

      dispatch({ type: WEBVIEW_READY, payload: { url, webContentsId: 7 } });

      expectWorkspaceViewSetUp(guest);
    }
  );

  // The case that shipped broken (DSK-255): main.ts registers the
  // supported-versions check before the serverView setup.
  it('runs in full with the real supported-versions check in startup order', async () => {
    createMainReduxStore();
    dispatch({
      type: SERVERS_LOADED,
      payload: { servers: [{ url, title: 'Open' }], selected: url },
    } as any);
    const loading = jest.fn();
    listen(WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING, loading);

    checkSupportedVersionServers();
    await attachGuestWebContentsEvents();
    const guest = makeGuest();

    dispatch({ type: WEBVIEW_READY, payload: { url, webContentsId: 7 } });

    // Proves the real check ran and dispatched inside the WEBVIEW_READY loop.
    expect(loading).toHaveBeenCalled();
    expectWorkspaceViewSetUp(guest);
  });
});
