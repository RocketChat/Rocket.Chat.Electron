import { app } from 'electron';
import type { WebContents } from 'electron';

import { loggers } from '../logging/scopes';
import { ServerUrlResolutionStatus } from '../servers/common';
import { convertToURL, resolveServerUrl } from '../servers/main';
import { select, dispatch, listen } from '../store';
import { TELEPHONY_PREFERRED_SERVER_SET } from '../telephony/actions';
import { telephonyPreferredServer } from '../telephony/reducers';
import {
  TELEPHONY_SERVER_SELECT_OPEN,
  TELEPHONY_SERVER_SELECT_CLOSE,
} from '../ui/actions';
import {
  warnAboutInvalidServerUrl,
  warnAboutUnreachableServer,
  askForServerAddition,
  askForDeepLinkSignIn,
  warnAboutServerAdditionDisabled,
} from '../ui/main/dialogs';
import { getRootWindow } from '../ui/main/rootWindow';
import { getWebContentsByServerUrl } from '../ui/main/serverView';
import { requestConferenceWindow } from '../ui/main/serverView/conferenceWindow';
import { openWorkspaceLink } from '../ui/main/serverView/openClickedLink';
import { DEEP_LINKS_SERVER_ADDED } from './actions';
import {
  parseTelephonyLink,
  getDeepLinkArgs,
  performTelephonyCall,
  setupDeepLinks,
  processDeepLinksInArgs,
} from './main';
import type { TelephonyLink } from './main';
import { endBrowserLogin } from './rocketchatLinks';

jest.mock('electron', () => ({
  app: {
    addListener: jest.fn(),
    isPackaged: false,
    getPath: jest.fn(),
    getName: jest.fn(() => 'Rocket.Chat'),
  },
}));
jest.mock('../store');
jest.mock('../ui/main/serverView');
jest.mock('../ui/main/serverView/conferenceWindow', () => ({
  ...jest.requireActual('../ui/main/serverView/conferenceWindow'),
  requestConferenceWindow: jest.fn(),
}));
jest.mock('../servers/main');
jest.mock('../ui/main/dialogs');
jest.mock('../ui/main/rootWindow');
jest.mock('./rocketchatLinks', () => ({
  ...jest.requireActual('./rocketchatLinks'),
  endBrowserLogin: jest.fn(),
}));
jest.mock('../app/main/app', () => ({
  electronBuilderJsonInformation: { protocol: 'acme-chat' },
  packageJsonInformation: { goUrlShortener: 'go.rocket.chat' },
}));

const selectMock = select as jest.MockedFunction<typeof select>;
const dispatchMock = dispatch as jest.MockedFunction<typeof dispatch>;
const listenMock = listen as jest.MockedFunction<typeof listen>;
const getWebContentsByServerUrlMock =
  getWebContentsByServerUrl as jest.MockedFunction<
    typeof getWebContentsByServerUrl
  >;
const requestConferenceWindowMock =
  requestConferenceWindow as jest.MockedFunction<
    typeof requestConferenceWindow
  >;
const resolveServerUrlMock = resolveServerUrl as jest.MockedFunction<
  typeof resolveServerUrl
>;
const getRootWindowMock = getRootWindow as jest.MockedFunction<
  typeof getRootWindow
>;
const appMock = app as jest.Mocked<typeof app>;
const askForServerAdditionMock = askForServerAddition as jest.MockedFunction<
  typeof askForServerAddition
>;

describe('deepLinks/main.ts', () => {
  const mockRootWindow = {} as any;

  beforeEach(() => {
    jest.clearAllMocks();
    getRootWindowMock.mockResolvedValue(mockRootWindow);
    (askForDeepLinkSignIn as jest.Mock).mockResolvedValue(true);
    (convertToURL as jest.Mock).mockImplementation(
      (input: string) =>
        new URL(/^https?:\/\//.test(input) ? input : `https://${input}`)
    );
  });

  const simulateModalResponse = (
    payload: { serverUrl: string; rememberChoice: boolean } | null
  ) => {
    listenMock.mockImplementation((_type: any, callback: any) => {
      setTimeout(
        () => callback({ type: TELEPHONY_SERVER_SELECT_CLOSE, payload }),
        0
      );
      return jest.fn();
    });
  };

  describe('getDeepLinkArgs', () => {
    it('keeps only supported deep link arguments', () => {
      expect(
        getDeepLinkArgs([
          'electron',
          '.',
          '--force-renderer-accessibility',
          'tel:+491234567890',
          '--source-app-id',
          'callto:+15551234567',
          'rocketchat://auth?host=https://chat.example.com&token=abc&userId=123',
          'acme-chat://room?host=https://chat.example.com&path=channel/general',
          'https://go.rocket.chat/invite?host=https://chat.example.com',
          'https://example.com/not-a-deep-link',
        ])
      ).toEqual([
        'tel:+491234567890',
        'callto:+15551234567',
        'rocketchat://auth?host=https://chat.example.com&token=abc&userId=123',
        'acme-chat://room?host=https://chat.example.com&path=channel/general',
        'https://go.rocket.chat/invite?host=https://chat.example.com',
      ]);
    });
  });

  describe('parseTelephonyLink', () => {
    it('should parse valid tel: with international format', () => {
      const result = parseTelephonyLink('tel:+491234567890');
      expect(result).toEqual({
        phoneNumber: '+491234567890',
        rawUri: 'tel:+491234567890',
      });
    });

    it('should parse valid callto: protocol', () => {
      const result = parseTelephonyLink('callto:+1-800-555-0199');
      expect(result).toEqual({
        phoneNumber: '+18005550199',
        rawUri: 'callto:+1-800-555-0199',
      });
    });

    it('should strip spaces, dashes, parens, and dots', () => {
      const result = parseTelephonyLink('tel:(049) 123-456.78');
      expect(result).toEqual({
        phoneNumber: '04912345678',
        rawUri: 'tel:(049) 123-456.78',
      });
    });

    it('should return null when empty number after stripping', () => {
      const result = parseTelephonyLink('tel:---');
      expect(result).toBeNull();
    });

    it('should return null for CLI flags starting with --', () => {
      const result = parseTelephonyLink('--tel:+49123');
      expect(result).toBeNull();
    });

    it('should return null for non-telephony protocols', () => {
      const result = parseTelephonyLink('rocketchat://auth?host=x');
      expect(result).toBeNull();
    });

    it('should return null for invalid URL', () => {
      const result = parseTelephonyLink('not a url at all');
      expect(result).toBeNull();
    });

    it('should return null for tel: with no number', () => {
      const result = parseTelephonyLink('tel:');
      expect(result).toBeNull();
    });

    it('should preserve + prefix', () => {
      const result = parseTelephonyLink('tel:+44207123456');
      expect(result).toEqual({
        phoneNumber: '+44207123456',
        rawUri: 'tel:+44207123456',
      });
    });

    it('should handle callto:// with double-slash (authority) format', () => {
      const result = parseTelephonyLink('callto://+491234567890');
      expect(result).toEqual({
        phoneNumber: '+491234567890',
        rawUri: 'callto://+491234567890',
      });
    });

    it('should ignore query strings in callto:// authority format', () => {
      const result = parseTelephonyLink('callto://+491234567890?source=crm');
      expect(result).toEqual({
        phoneNumber: '+491234567890',
        rawUri: 'callto://+491234567890?source=crm',
      });
    });

    it('should ignore fragments in callto:// authority format', () => {
      const result = parseTelephonyLink('callto://+491234567890#details');
      expect(result).toEqual({
        phoneNumber: '+491234567890',
        rawUri: 'callto://+491234567890#details',
      });
    });

    it('should preserve callto: with extension syntax', () => {
      const result = parseTelephonyLink('callto:+1234;ext=5678');
      expect(result).toEqual({
        phoneNumber: '+1234;ext=5678',
        rawUri: 'callto:+1234;ext=5678',
      });
    });
  });

  describe('performTelephonyCall', () => {
    const mockWebContents = {
      send: jest.fn(),
      isDestroyed: jest.fn(() => false),
    };

    const mockLink: TelephonyLink = {
      phoneNumber: '+491234567890',
      rawUri: 'tel:+491234567890',
    };

    beforeEach(() => {
      // Mock getWebContentsByServerUrl to return immediately (no polling needed)
      getWebContentsByServerUrlMock.mockReturnValue(mockWebContents as any);
    });

    it('should no-op when there are 0 servers', async () => {
      selectMock.mockReturnValue([]);

      await performTelephonyCall(mockLink);

      expect(getWebContentsByServerUrlMock).not.toHaveBeenCalled();
      expect(dispatchMock).not.toHaveBeenCalled();
    });

    it('should auto-select when there is 1 server', async () => {
      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: true,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      await performTelephonyCall(mockLink);

      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
      expect(listenMock).not.toHaveBeenCalled();
    });

    it('should open dialpad path with empty input when requested', async () => {
      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: true,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      await performTelephonyCall({ phoneNumber: '', rawUri: '' });

      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '',
          rawUri: '',
        }
      );
    });

    it('should show dialog when there are 2+ servers and no preference', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce(null);

      simulateModalResponse({
        serverUrl: 'https://server1.com',
        rememberChoice: false,
      });

      await performTelephonyCall(mockLink);

      expect(dispatchMock).toHaveBeenCalledWith({
        type: TELEPHONY_SERVER_SELECT_OPEN,
        payload: { phoneNumber: '+491234567890', rawUri: 'tel:+491234567890' },
      });

      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://server1.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        mockLink
      );
    });

    it('should skip dialog when preferred server exists in server list', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce('https://server2.com');

      await performTelephonyCall(mockLink);

      expect(listenMock).not.toHaveBeenCalled();
      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://server2.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        mockLink
      );
    });

    it('should show dialog when preferred server is stale (not in server list)', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce('https://stale-server.com');

      simulateModalResponse({
        serverUrl: 'https://server2.com',
        rememberChoice: false,
      });

      await performTelephonyCall(mockLink);

      expect(dispatchMock).toHaveBeenCalledWith(
        expect.objectContaining({ type: TELEPHONY_SERVER_SELECT_OPEN })
      );
      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://server2.com'
      );
    });

    it('should dispatch TELEPHONY_PREFERRED_SERVER_SET when Remember is checked', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce(null);

      simulateModalResponse({
        serverUrl: 'https://server1.com',
        rememberChoice: true,
      });

      await performTelephonyCall(mockLink);

      expect(dispatchMock).toHaveBeenCalledWith({
        type: TELEPHONY_PREFERRED_SERVER_SET,
        payload: 'https://server1.com',
      });
    });

    it('should not dispatch when Remember is unchecked', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce(null);

      simulateModalResponse({
        serverUrl: 'https://server2.com',
        rememberChoice: false,
      });

      await performTelephonyCall(mockLink);

      expect(dispatchMock).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: TELEPHONY_PREFERRED_SERVER_SET })
      );
    });

    it('should dispatch open action even when server titles are missing', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com' },
          { url: 'https://server2.com' },
        ])
        .mockReturnValueOnce(null);

      simulateModalResponse({
        serverUrl: 'https://server1.com',
        rememberChoice: false,
      });

      await performTelephonyCall(mockLink);

      expect(dispatchMock).toHaveBeenCalledWith({
        type: TELEPHONY_SERVER_SELECT_OPEN,
        payload: { phoneNumber: '+491234567890', rawUri: 'tel:+491234567890' },
      });
    });

    it('should poll for webContents when not immediately available', async () => {
      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      let callCount = 0;
      getWebContentsByServerUrlMock.mockImplementation(() => {
        callCount++;
        if (callCount < 3) {
          return null as any;
        }
        return mockWebContents as any;
      });

      jest.useFakeTimers();
      const promise = performTelephonyCall(mockLink);
      await jest.advanceTimersByTimeAsync(250);
      await promise;
      jest.useRealTimers();

      expect(getWebContentsByServerUrlMock).toHaveBeenCalledTimes(3);
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        mockLink
      );
    });

    it('should not proceed when modal is cancelled (null response)', async () => {
      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce(null);

      simulateModalResponse(null);

      await performTelephonyCall(mockLink);

      expect(getWebContentsByServerUrlMock).not.toHaveBeenCalled();
      expect(mockWebContents.send).not.toHaveBeenCalled();
    });

    it('should reject concurrent calls while modal is open', async () => {
      selectMock.mockReturnValue([
        { url: 'https://server1.com', title: 'Server 1' },
        { url: 'https://server2.com', title: 'Server 2' },
      ]);

      // First call: modal stays open (listen never fires)
      listenMock.mockImplementation(() => {
        // Never call the callback — modal stays open
        return jest.fn();
      });

      selectMock
        .mockReturnValueOnce([
          { url: 'https://server1.com', title: 'Server 1' },
          { url: 'https://server2.com', title: 'Server 2' },
        ])
        .mockReturnValueOnce(null);

      const firstCall = performTelephonyCall(mockLink);

      // Yield so first call reaches the listen/promise
      await new Promise((r) => {
        setTimeout(r, 0);
      });

      // Second call should be rejected
      const secondLink: TelephonyLink = {
        phoneNumber: '+1999',
        rawUri: 'tel:+1999',
      };
      await performTelephonyCall(secondLink);

      // Only one OPEN dispatch (from first call)
      expect(dispatchMock).toHaveBeenCalledTimes(1);
      expect(dispatchMock).toHaveBeenCalledWith(
        expect.objectContaining({ type: TELEPHONY_SERVER_SELECT_OPEN })
      );

      // Clean up: force-close the modal so firstCall resolves
      const listenCallback = listenMock.mock.calls[0][1];
      listenCallback({
        type: TELEPHONY_SERVER_SELECT_CLOSE,
        payload: null,
      });
      await firstCall;
    });

    it('should not send when webContents times out', async () => {
      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      // webContents never becomes available
      getWebContentsByServerUrlMock.mockReturnValue(null as any);

      jest.useFakeTimers();
      const promise = performTelephonyCall(mockLink);
      // Advance past the 10s webContents timeout
      await jest.advanceTimersByTimeAsync(11_000);
      await promise;
      jest.useRealTimers();

      expect(mockWebContents.send).not.toHaveBeenCalled();
    });
  });

  describe('processDeepLink telephony routing', () => {
    const mockBrowserWindow = {
      isVisible: jest.fn(() => true),
      isMinimized: jest.fn(() => false),
      focus: jest.fn(),
      showInactive: jest.fn(),
    };

    const mockWebContents = {
      send: jest.fn(),
      isDestroyed: jest.fn(() => false),
      loadURL: jest.fn((_url: string) => Promise.resolve()),
    };

    beforeEach(() => {
      getRootWindowMock.mockResolvedValue(mockBrowserWindow as any);
      getWebContentsByServerUrlMock.mockReturnValue(mockWebContents as any);
    });

    describe('when a deep-link navigation fails', () => {
      const runAuthDeepLink = async (): Promise<void> => {
        resolveServerUrlMock.mockResolvedValue([
          'https://chat.example.com',
          ServerUrlResolutionStatus.OK,
          undefined,
        ] as any);
        selectMock.mockReturnValue([
          { url: 'https://chat.example.com', title: 'Chat' },
        ]);

        const savedArgv = process.argv;
        process.argv = [
          'electron',
          '.',
          'rocketchat://auth?host=https://chat.example.com&token=abc&userId=123',
        ];
        await processDeepLinksInArgs();
        process.argv = savedArgv;
      };

      it('logs a rejected navigation without the token', async () => {
        const warn = jest.spyOn(loggers.main, 'warn').mockImplementation();
        mockWebContents.loadURL.mockRejectedValueOnce(
          Object.assign(new Error('ERR_ABORTED (-3) loading ...'), {
            code: 'ERR_ABORTED',
          })
        );
        setupDeepLinks();

        await runAuthDeepLink();
        await new Promise(setImmediate);

        expect(warn).toHaveBeenCalledWith('Deep link navigation failed', {
          origin: 'https://chat.example.com',
          code: 'ERR_ABORTED',
        });
        warn.mockRestore();
      });
    });

    it('should route tel: URL to telephony path', async () => {
      setupDeepLinks();

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = ['electron', '.', 'tel:+491234567890'];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      // Telephony path: getWebContentsByServerUrl called for the server
      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
      // Normal deep link path NOT taken
      expect(resolveServerUrlMock).not.toHaveBeenCalled();
    });

    it('queues macOS open-url events until startup processing is ready', async () => {
      setupDeepLinks();

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const listenerCalls = appMock.addListener.mock.calls as Array<
        [string, (...args: any[]) => Promise<void> | void]
      >;
      const openUrlHandler = listenerCalls.find(
        ([eventName]) => eventName === 'open-url'
      )?.[1];
      const event = { preventDefault: jest.fn() };

      if (!openUrlHandler) {
        throw new Error('open-url listener was not registered');
      }

      await openUrlHandler(event, 'tel:+491234567890');

      expect(event.preventDefault).toHaveBeenCalled();
      expect(getWebContentsByServerUrlMock).not.toHaveBeenCalled();

      await processDeepLinksInArgs();

      expect(mockBrowserWindow.focus).toHaveBeenCalled();
      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
    });

    it('processes open-url immediately when ready', async () => {
      setupDeepLinks();

      const listenerCalls = appMock.addListener.mock.calls as Array<
        [string, (...args: any[]) => Promise<void> | void]
      >;
      const openUrlHandler = listenerCalls.find(
        ([eventName]) => eventName === 'open-url'
      )?.[1];
      const event = { preventDefault: jest.fn() };

      if (!openUrlHandler) {
        throw new Error('open-url listener was not registered');
      }

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      await processDeepLinksInArgs();

      await openUrlHandler(event, 'tel:+491234567890');

      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
      expect(mockBrowserWindow.focus).toHaveBeenCalled();
    });

    it('processes second-instance argv immediately', async () => {
      setupDeepLinks();

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const listenerCalls = appMock.addListener.mock.calls as Array<
        [string, (...args: any[]) => Promise<void> | void]
      >;
      const secondInstanceHandler = listenerCalls.find(
        ([eventName]) => eventName === 'second-instance'
      )?.[1];
      const event = { preventDefault: jest.fn() };

      if (!secondInstanceHandler) {
        throw new Error('second-instance listener was not registered');
      }

      await secondInstanceHandler(event, [
        'electron',
        '.',
        'tel:+491234567890',
      ]);

      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockBrowserWindow.focus).toHaveBeenCalled();
      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
    });

    it('shows hidden root window when processing second-instance deep links', async () => {
      const hiddenWindow = {
        isVisible: jest.fn(() => false),
        isMinimized: jest.fn(() => false),
        focus: jest.fn(),
        showInactive: jest.fn(),
      };

      setupDeepLinks();
      getRootWindowMock.mockResolvedValue(hiddenWindow as any);
      getWebContentsByServerUrlMock.mockReturnValue(mockWebContents as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const listenerCalls = appMock.addListener.mock.calls as Array<
        [string, (...args: any[]) => Promise<void> | void]
      >;
      const secondInstanceHandler = listenerCalls.find(
        ([eventName]) => eventName === 'second-instance'
      )?.[1];
      const event = { preventDefault: jest.fn() };

      if (!secondInstanceHandler) {
        throw new Error('second-instance listener was not registered');
      }

      await secondInstanceHandler(event, [
        'electron',
        '.',
        'tel:+491234567890',
      ]);

      expect(hiddenWindow.showInactive).toHaveBeenCalled();
      expect(hiddenWindow.focus).toHaveBeenCalled();
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
    });

    it('should route rocketchat:// URL to normal deep link path, not telephony', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://auth?host=https://chat.example.com&token=abc&userId=123',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      // Normal deep link path taken
      expect(resolveServerUrlMock).toHaveBeenCalled();
      // Telephony modal NOT opened (telephony branch skipped)
      expect(listenMock).not.toHaveBeenCalled();
    });

    it('processes rocketchat://auth link with valid host/token/userId', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://auth?host=https://chat.example.com&token=abc&userId=123',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(resolveServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/home?resumeToken=abc&userId=123'
      );
      expect(endBrowserLogin).toHaveBeenCalledWith('https://chat.example.com');
    });

    it('does nothing when rocketchat://auth is missing required params', async () => {
      setupDeepLinks();

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://auth?host=https://chat.example.com&token=abc',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    const runSamlDeepLink = async (deepLink: string): Promise<void> => {
      const savedArgv = process.argv;
      process.argv = ['electron', '.', deepLink];

      await processDeepLinksInArgs();

      process.argv = savedArgv;
    };

    it('redeems a SAML credentialToken on the target server view', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      await runSamlDeepLink(
        'rocketchat://auth?type=saml&host=https://chat.example.com&credentialToken=saml-fresh-A'
      );

      expect(resolveServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      // The web client's own /saml/:token route redeems the token on this view's connection.
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/saml/saml-fresh-A'
      );
      expect(mockWebContents.loadURL).not.toHaveBeenCalledWith(
        expect.stringContaining('loginClient')
      );
    });

    it('percent-encodes the SAML credentialToken into the path', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      await runSamlDeepLink(
        'rocketchat://auth?type=saml&host=https://chat.example.com&credentialToken=saml%2Fescape%3FB'
      );

      // A token cannot break out of the /saml/ path segment and reach another route.
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/saml/saml%2Fescape%3FB'
      );
    });

    it('does nothing when the SAML deep link has no credentialToken', async () => {
      setupDeepLinks();

      await runSamlDeepLink(
        'rocketchat://auth?type=saml&host=https://chat.example.com'
      );

      expect(resolveServerUrlMock).not.toHaveBeenCalled();
      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('redeems a different SAML credentialToken after one was consumed', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      await runSamlDeepLink(
        'rocketchat://auth?type=saml&host=https://chat.example.com&credentialToken=saml-first-D'
      );
      await runSamlDeepLink(
        'rocketchat://auth?type=saml&host=https://chat.example.com&credentialToken=saml-second-D'
      );

      expect(mockWebContents.loadURL).toHaveBeenCalledTimes(2);
      expect(mockWebContents.loadURL).toHaveBeenLastCalledWith(
        'https://chat.example.com/saml/saml-second-D'
      );
    });

    it('asks to add an unknown server before redeeming a SAML credentialToken', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      askForServerAdditionMock.mockResolvedValue(true);
      selectMock.mockImplementation((selector: any) =>
        selector({ servers: [] })
      );

      await runSamlDeepLink(
        'rocketchat://auth?type=saml&host=https://chat.example.com&credentialToken=saml-add-E'
      );

      expect(askForServerAdditionMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(dispatchMock).toHaveBeenCalledWith({
        type: DEEP_LINKS_SERVER_ADDED,
        payload: 'https://chat.example.com',
      });
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/saml/saml-add-E'
      );
    });

    it('keeps using the resumeToken path for an unrecognized auth type', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      await runSamlDeepLink(
        'rocketchat://auth?type=whatever&host=https://chat.example.com&token=abc&userId=123'
      );

      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/home?resumeToken=abc&userId=123'
      );
    });

    it('processes rocketchat://room link when host and path are valid', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com&path=channel/general&token=abc&userId=123',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(resolveServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/channel/general?resumeToken=abc&userId=123'
      );
    });

    it('skips room deep links when path is missing', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('skips room deep links when path is invalid', async () => {
      setupDeepLinks();

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com&path=invalid%2Fpath',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('stops when room deep link server is declined from prompt', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      askForServerAdditionMock.mockResolvedValue(false);
      selectMock.mockImplementation((selector: any) =>
        selector({ servers: [] })
      );

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com&path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(askForServerAdditionMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('does not add an unknown server when adding servers is off', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      selectMock.mockImplementation((selector: any) =>
        selector({ servers: [], isAddNewServersEnabledOverride: false })
      );

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com&path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(askForServerAdditionMock).not.toHaveBeenCalled();
      expect(dispatchMock).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: DEEP_LINKS_SERVER_ADDED })
      );
      expect(warnAboutServerAdditionDisabled).toHaveBeenCalled();
      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('still asks to add an unknown server when adding servers is on', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      askForServerAdditionMock.mockResolvedValue(true);
      selectMock.mockImplementation((selector: any) =>
        selector({ servers: [], isAddNewServersEnabledOverride: null })
      );

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com&path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(askForServerAdditionMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(dispatchMock).toHaveBeenCalledWith({
        type: DEEP_LINKS_SERVER_ADDED,
        payload: 'https://chat.example.com',
      });
    });

    describe('contact with the host a link names', () => {
      const openRoomLink = async (host: string) => {
        setupDeepLinks();
        const savedArgv = process.argv;
        process.argv = [
          'electron',
          '.',
          `rocketchat://room?host=${host}&path=channel/general`,
        ];
        await processDeepLinksInArgs();
        process.argv = savedArgv;
      };

      const setServers = (...serverUrls: string[]) =>
        selectMock.mockImplementation((selector: any) =>
          selector({ servers: serverUrls.map((url) => ({ url })) })
        );

      const resolveTo = (url: string) =>
        resolveServerUrlMock.mockResolvedValue([
          url,
          ServerUrlResolutionStatus.OK,
        ] as any);

      it('shows a hidden window before it asks about a startup link', async () => {
        const hiddenWindow = {
          isVisible: jest.fn(() => false),
          focus: jest.fn(),
          showInactive: jest.fn(),
        };
        getRootWindowMock.mockResolvedValue(hiddenWindow as any);
        setServers();
        let wasShownFirst = false;
        askForServerAdditionMock.mockImplementationOnce(async () => {
          wasShownFirst = hiddenWindow.showInactive.mock.calls.length === 1;
          return false;
        });

        await openRoomLink('https://new.example.com');

        expect(wasShownFirst).toBe(true);
      });

      it('sends no request to an unknown host when the user declines', async () => {
        setServers('https://chat.example.com/');
        askForServerAdditionMock.mockResolvedValue(false);

        await openRoomLink('http://127.0.0.1:8765/probe');

        expect(askForServerAdditionMock).toHaveBeenCalledWith(
          'http://127.0.0.1:8765/probe'
        );
        expect(resolveServerUrlMock).not.toHaveBeenCalled();
      });

      it('sends no request to an unknown host when adding servers is off', async () => {
        selectMock.mockImplementation((selector: any) =>
          selector({ servers: [], isAddNewServersEnabledOverride: false })
        );

        await openRoomLink('other.example.com');

        expect(warnAboutServerAdditionDisabled).toHaveBeenCalled();
        expect(resolveServerUrlMock).not.toHaveBeenCalled();
      });

      it('asks once for an unknown host that the user accepts', async () => {
        setServers();
        askForServerAdditionMock.mockResolvedValue(true);
        resolveTo('https://other.example.com/');

        await openRoomLink('other.example.com');

        expect(askForServerAdditionMock).toHaveBeenCalledTimes(1);
        expect(dispatchMock).toHaveBeenCalledWith({
          type: DEEP_LINKS_SERVER_ADDED,
          payload: 'https://other.example.com/',
        });
      });

      it.each([
        ['another host', 'https://elsewhere.example.com/'],
        ['plain HTTP', 'http://other.example.com/'],
      ])(
        'asks again when the accepted server answers as %s',
        async (_name, resolvedUrl) => {
          setServers();
          askForServerAdditionMock
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false);
          resolveTo(resolvedUrl);

          await openRoomLink('other.example.com');

          expect(askForServerAdditionMock).toHaveBeenLastCalledWith(
            resolvedUrl
          );
          expect(dispatchMock).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: DEEP_LINKS_SERVER_ADDED })
          );
        }
      );

      it('opens an added rocket.chat workspace from its subdomain, also when adding servers is off', async () => {
        selectMock.mockImplementation((selector: any) =>
          selector({
            servers: [{ url: 'https://acme.rocket.chat/' }],
            isAddNewServersEnabledOverride: false,
          })
        );
        resolveTo('https://acme.rocket.chat/');

        await openRoomLink('acme');

        expect(resolveServerUrlMock).toHaveBeenCalledWith(
          'https://acme.rocket.chat/'
        );
        expect(warnAboutServerAdditionDisabled).not.toHaveBeenCalled();
        expect(mockWebContents.loadURL).toHaveBeenCalled();
      });

      it('does not ask for the host of an added workspace', async () => {
        setServers('https://chat.example.com/');
        resolveTo('https://chat.example.com/');

        await openRoomLink('chat.example.com');

        expect(askForServerAdditionMock).not.toHaveBeenCalled();
        expect(mockWebContents.loadURL).toHaveBeenCalled();
      });

      it.each([
        ['acme', 'http://acme.rocket.chat/'],
        ['chat.example.com:3000', 'http://chat.example.com:3000/'],
        ['http://chat.example.com', 'https://chat.example.com/'],
      ])('contacts %s only at its saved address', async (host, savedUrl) => {
        setServers(savedUrl);
        resolveTo(savedUrl);

        await openRoomLink(host);

        expect(resolveServerUrlMock.mock.calls).toEqual([[savedUrl]]);
        expect(askForServerAdditionMock).not.toHaveBeenCalled();
      });

      it('prefers the added workspace with the same scheme as the link', async () => {
        setServers('http://chat.example.com/', 'https://chat.example.com/');
        resolveTo('https://chat.example.com/');

        await openRoomLink('https://chat.example.com');

        expect(resolveServerUrlMock.mock.calls).toEqual([
          ['https://chat.example.com/'],
        ]);
        expect(askForServerAdditionMock).not.toHaveBeenCalled();
      });

      it('does not send an HTTPS link to a workspace saved with HTTP', async () => {
        setServers('http://chat.example.com/');
        askForServerAdditionMock.mockResolvedValue(false);

        await openRoomLink('https://chat.example.com');

        expect(askForServerAdditionMock).toHaveBeenCalledWith(
          'https://chat.example.com/'
        );
        expect(resolveServerUrlMock).not.toHaveBeenCalled();
      });

      it('shows the invalid address message for a host that is not a URL', async () => {
        setServers();
        resolveServerUrlMock.mockResolvedValue([
          'https://',
          ServerUrlResolutionStatus.INVALID_URL,
          new Error('Invalid URL'),
        ] as any);

        await openRoomLink('https://');

        expect(askForServerAdditionMock).not.toHaveBeenCalled();
        expect(warnAboutInvalidServerUrl).toHaveBeenCalled();
      });
    });

    describe('sign-in from a link on an added workspace', () => {
      const serverUrl = 'https://chat.example.com/sub/';

      const openLink = async (link: string, otherServers: string[] = []) => {
        setupDeepLinks();
        resolveServerUrlMock.mockResolvedValue([
          serverUrl,
          ServerUrlResolutionStatus.OK,
        ] as any);
        selectMock.mockImplementation((selector: any) =>
          selector({
            servers: [...otherServers, serverUrl].map((url) => ({ url })),
          })
        );
        const savedArgv = process.argv;
        process.argv = ['electron', '.', link];
        await processDeepLinksInArgs();
        process.argv = savedArgv;
      };

      const pageLink = (action: string, path: string) =>
        `rocketchat://${action}?host=chat.example.com/sub&path=${encodeURIComponent(path)}`;

      it.each([
        [
          'auth link',
          'rocketchat://auth?host=chat.example.com/sub&token=t&userId=u',
        ],
        [
          'SAML auth link',
          'rocketchat://auth?host=chat.example.com/sub&type=saml&credentialToken=t',
        ],
        [
          'room link with a token',
          `${pageLink('room', 'channel/general')}&token=t&userId=u`,
        ],
        [
          'token inside a room path',
          pageLink('room', 'channel/general?resumeToken=t&userId=u'),
        ],
        [
          'SAML token inside a room path',
          pageLink('room', 'channel/general?saml_idp_credentialToken=t'),
        ],
        [
          'login code inside a room path',
          pageLink('room', 'channel/general?loginCode=c'),
        ],
        [
          'token inside an invite path',
          pageLink('invite', 'invite/abc?resumeToken=t'),
        ],
        [
          'invite path that leads to a sign-in page',
          pageLink('invite', 'invite/../login-token/t'),
        ],
        [
          'token inside a conference path',
          pageLink('conference', 'conference/abc?resumeToken=t'),
        ],
      ])('does nothing when the user declines: %s', async (_name, link) => {
        (askForDeepLinkSignIn as jest.Mock).mockResolvedValue(false);

        await openLink(link);

        expect(askForServerAdditionMock).not.toHaveBeenCalled();
        expect(askForDeepLinkSignIn).toHaveBeenCalledWith(serverUrl);
        expect(mockWebContents.loadURL).not.toHaveBeenCalled();
        expect(requestConferenceWindowMock).not.toHaveBeenCalled();
      });

      it('opens an omnichannel room without a question', async () => {
        await openLink(pageLink('room', 'live/abc?msg=m1'));

        expect(askForDeepLinkSignIn).not.toHaveBeenCalled();
        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/sub/live/abc?msg=m1'
        );
      });

      it.each([
        ['host=https://chat.example.com', 0],
        ['host=https://chat.example.com&token=t&userId=u', 1],
        ['host=https://chat.example.com&type=saml&credentialToken=t', 1],
      ])('ends the browser login for auth?%s: %i', async (query, count) => {
        await openLink(`rocketchat://auth?${query}`);

        expect(endBrowserLogin).toHaveBeenCalledTimes(count);
      });

      it('signs in when the user accepts, also when the link names only the origin', async () => {
        await openLink(
          'rocketchat://auth?host=https://chat.example.com&token=t&userId=u'
        );

        expect(resolveServerUrlMock).toHaveBeenCalledWith(serverUrl);
        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/sub/home?resumeToken=t&userId=u'
        );
      });

      it.each([
        'auth?host=https://chat.example.com&token=t&userId=u',
        'auth?host=https://chat.example.com&type=saml&credentialToken=t',
      ])('finds the subfolder next to an HTTP workspace: %s', async (link) => {
        await openLink(`rocketchat://${link}`, ['http://chat.example.com/']);

        expect(resolveServerUrlMock).toHaveBeenCalledWith(serverUrl);
      });

      it.each([
        'auth?host=https://chat.example.com',
        'invite?host=chat.example.com&path=invite/abc',
        'room?host=chat.example.com&path=channel/general',
      ])('opens the root of the site, not the subfolder: %s', async (link) => {
        await openLink(`rocketchat://${link}`);

        expect(resolveServerUrlMock).toHaveBeenCalledWith(
          'https://chat.example.com/'
        );
      });

      it.each([
        ['room', 'channel/general?msg=abc'],
        ['invite', 'invite/abc'],
        ['conference', 'conference/abc?callUrl=x'],
      ])('opens a plain %s link without a question', async (action, path) => {
        await openLink(pageLink(action, path));

        expect(askForDeepLinkSignIn).not.toHaveBeenCalled();
        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          `${serverUrl}${path}`
        );
      });
    });

    it('does nothing for unsupported deep link URL', async () => {
      setupDeepLinks();

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'https://example.com/non-deep-link?path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
      expect(resolveServerUrlMock).not.toHaveBeenCalled();
    });

    it('adds the server when room deep-link server addition is approved', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);
      askForServerAdditionMock.mockResolvedValue(true);
      selectMock.mockImplementation((selector: any) =>
        selector({ servers: [] })
      );

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=https://chat.example.com&path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(askForServerAdditionMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(dispatchMock).toHaveBeenCalledWith({
        type: DEEP_LINKS_SERVER_ADDED,
        payload: 'https://chat.example.com',
      });
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/channel/general'
      );
    });

    it('does not throw for unsupported open-url links', async () => {
      setupDeepLinks();

      const listenerCalls = appMock.addListener.mock.calls as Array<
        [string, (...args: any[]) => Promise<void> | void]
      >;
      const openUrlHandler = listenerCalls.find(
        ([eventName]) => eventName === 'open-url'
      )?.[1];
      const event = { preventDefault: jest.fn() };

      if (!openUrlHandler) {
        throw new Error('open-url listener was not registered');
      }

      await processDeepLinksInArgs();
      await openUrlHandler(event, 'https://example.com/non-deep-link');

      expect(event.preventDefault).toHaveBeenCalled();
      expect(mockWebContents.send).not.toHaveBeenCalled();
      expect(getWebContentsByServerUrlMock).not.toHaveBeenCalled();
    });

    it('processes open-url when root window is hidden', async () => {
      const hiddenWindow = {
        isVisible: jest.fn(() => false),
        focus: jest.fn(),
        showInactive: jest.fn(),
      };

      setupDeepLinks();
      getRootWindowMock.mockResolvedValue(hiddenWindow as any);

      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: true,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      const listenerCalls = appMock.addListener.mock.calls as Array<
        [string, (...args: any[]) => Promise<void> | void]
      >;
      const openUrlHandler = listenerCalls.find(
        ([eventName]) => eventName === 'open-url'
      )?.[1];
      const event = { preventDefault: jest.fn() };

      if (!openUrlHandler) {
        throw new Error('open-url listener was not registered');
      }

      await processDeepLinksInArgs();
      await openUrlHandler(event, 'tel:+491234567890');

      expect(hiddenWindow.showInactive).toHaveBeenCalled();
      expect(hiddenWindow.focus).toHaveBeenCalled();
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
    });

    it('processes rocketchat://invite link when path is valid', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://invite?host=https://chat.example.com&path=invite/example',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(resolveServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/invite/example'
      );
    });

    it('skips invite deep links when path is invalid', async () => {
      setupDeepLinks();

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://invite?host=https://chat.example.com&path=channels/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    const runConferenceDeepLink = async (path: string) => {
      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockReturnValue([
        { url: 'https://chat.example.com', title: 'Chat' },
      ]);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        `rocketchat://conference?host=https://chat.example.com&path=${encodeURIComponent(path)}`,
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;
    };

    it('sends a conference call page to the video call window instead of the server view', async () => {
      setupDeepLinks();

      await runConferenceDeepLink('conference/room-1?scheduled=true');

      expect(resolveServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com/'
      );
      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
      expect(requestConferenceWindowMock).toHaveBeenCalledWith(
        'https://chat.example.com',
        mockWebContents,
        'https://chat.example.com/conference/room-1?scheduled=true'
      );
    });

    it('sends an embedded conference page to the video call window', async () => {
      setupDeepLinks();

      await runConferenceDeepLink('conference/room-1');

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
      expect(requestConferenceWindowMock).toHaveBeenCalledWith(
        'https://chat.example.com',
        mockWebContents,
        'https://chat.example.com/conference/room-1'
      );
    });

    it('keeps loading the callUrl conference redirect in the server view', async () => {
      setupDeepLinks();

      await runConferenceDeepLink(
        'conference/room-1?callUrl=https://meet.example.com/abc'
      );

      expect(mockWebContents.loadURL).toHaveBeenCalledWith(
        'https://chat.example.com/conference/room-1?callUrl=https://meet.example.com/abc'
      );
      expect(requestConferenceWindowMock).not.toHaveBeenCalled();
    });

    it('skips conference deep links when path is invalid', async () => {
      setupDeepLinks();

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://conference?host=https://chat.example.com&path=not-conference/room',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('warns when deep link server URL cannot be resolved', async () => {
      setupDeepLinks();
      selectMock.mockImplementation((selector: any) =>
        selector({ servers: [] })
      );

      const warnAboutInvalidServerUrlMock =
        warnAboutInvalidServerUrl as jest.MockedFunction<
          typeof warnAboutInvalidServerUrl
        >;

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.INVALID_URL,
        new Error('invalid server'),
      ] as any);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=bad-server&path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(warnAboutInvalidServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com',
        'invalid server'
      );
      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    it('does not say "not added" when an added workspace cannot be resolved', async () => {
      setupDeepLinks();
      selectMock.mockImplementation((selector: any) =>
        selector({
          servers: [{ url: 'https://chat.example.com/', title: 'Chat' }],
        })
      );
      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com/',
        ServerUrlResolutionStatus.TIMEOUT,
        new Error('timeout'),
      ] as any);

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://room?host=chat.example.com&path=channel/general',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(warnAboutUnreachableServer).toHaveBeenCalledWith(
        'https://chat.example.com/',
        'timeout'
      );
      expect(warnAboutInvalidServerUrl).not.toHaveBeenCalled();
      expect(mockWebContents.loadURL).not.toHaveBeenCalled();
    });

    describe('go.rocket.chat HTTPS shortener', () => {
      const runGoDeepLink = async (deepLink: string): Promise<void> => {
        const savedArgv = process.argv;
        process.argv = ['electron', '.', deepLink];

        await processDeepLinksInArgs();

        process.argv = savedArgv;
      };

      beforeEach(() => {
        resolveServerUrlMock.mockResolvedValue([
          'https://chat.example.com',
          ServerUrlResolutionStatus.OK,
          undefined,
        ] as any);
        selectMock.mockReturnValue([
          { url: 'https://chat.example.com', title: 'Chat' },
        ]);
      });

      it('processes https://go.rocket.chat/auth through the real parse/process path', async () => {
        setupDeepLinks();

        await runGoDeepLink(
          'https://go.rocket.chat/auth?host=https://chat.example.com&token=abc&userId=123'
        );

        expect(resolveServerUrlMock).toHaveBeenCalledWith(
          'https://chat.example.com/'
        );
        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/home?resumeToken=abc&userId=123'
        );
      });

      it('processes https://go.rocket.chat/room through the real parse/process path', async () => {
        setupDeepLinks();

        await runGoDeepLink(
          'https://go.rocket.chat/room?host=https://chat.example.com&path=channel/general&token=abc&userId=123'
        );

        expect(resolveServerUrlMock).toHaveBeenCalledWith(
          'https://chat.example.com/'
        );
        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/channel/general?resumeToken=abc&userId=123'
        );
      });

      it('processes https://go.rocket.chat/invite through the real parse/process path', async () => {
        setupDeepLinks();

        await runGoDeepLink(
          'https://go.rocket.chat/invite?host=https://chat.example.com&path=invite/example'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/invite/example'
        );
      });

      it('processes https://go.rocket.chat/conference through the real parse/process path', async () => {
        setupDeepLinks();

        await runGoDeepLink(
          'https://go.rocket.chat/conference?host=https://chat.example.com&path=conference/room-1'
        );

        expect(mockWebContents.loadURL).not.toHaveBeenCalled();
        expect(requestConferenceWindowMock).toHaveBeenCalledWith(
          'https://chat.example.com',
          mockWebContents,
          'https://chat.example.com/conference/room-1'
        );
      });

      it('redeems a SAML credentialToken from a go.rocket.chat auth link', async () => {
        setupDeepLinks();

        await runGoDeepLink(
          'https://go.rocket.chat/auth?type=saml&host=https://chat.example.com&credentialToken=saml-go-A'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/saml/saml-go-A'
        );
      });
    });

    describe('links that a server makes from its DeepLink_Url setting', () => {
      // The same text as getCloudUrl of the server.
      const runServerLink = async (
        deepLinkUrl: string,
        action: string,
        params: Record<string, string>
      ): Promise<void> => {
        const savedArgv = process.argv;
        process.argv = [
          'electron',
          '.',
          `${deepLinkUrl.replace(/\/+$/, '')}/${action}?${new URLSearchParams(params)}`,
        ];
        setupDeepLinks();
        await processDeepLinksInArgs();
        process.argv = savedArgv;
      };

      const setWorkspace = (url: string): void => {
        (convertToURL as jest.Mock).mockImplementation(
          jest.requireActual('../servers/main').convertToURL
        );
        selectMock.mockImplementation((selector: any) =>
          selector({ servers: [{ url }] })
        );
        resolveServerUrlMock.mockImplementation(async (input) => [
          convertToURL(input).href,
          ServerUrlResolutionStatus.OK,
        ]);
      };

      it.each([
        'acme-chat://',
        'acme-chat:',
        'acme-chat://open',
        'acme-chat://chat.example.com/',
        'rocketchat://',
        'https://go.rocket.chat/',
      ])('opens an invite and a room for %s', async (deepLinkUrl) => {
        setWorkspace('https://chat.example.com/');

        await runServerLink(deepLinkUrl, 'invite', {
          host: 'chat.example.com',
          path: 'invite/abc',
        });
        await runServerLink(deepLinkUrl, 'room', {
          rid: 'room-1',
          mid: 'message-1',
          host: 'chat.example.com',
          path: 'channel/general?msg=message-1',
        });

        expect(mockWebContents.loadURL.mock.calls).toEqual([
          ['https://chat.example.com/invite/abc'],
          ['https://chat.example.com/channel/general?msg=message-1'],
        ]);
      });

      it('opens an invite and a room of a workspace in a subfolder', async () => {
        setWorkspace('https://example.com/chat/');

        await runServerLink('acme-chat://', 'invite', {
          host: 'example.com/chat',
          path: 'chat/invite/abc',
        });
        await runServerLink('acme-chat://', 'room', {
          host: 'example.com/chat',
          path: 'chat/channel/general?msg=message-1',
        });

        expect(mockWebContents.loadURL.mock.calls).toEqual([
          ['https://example.com/chat/invite/abc'],
          ['https://example.com/chat/channel/general?msg=message-1'],
        ]);
      });

      it('opens a room of a workspace in a subfolder without the folder in the path', async () => {
        setWorkspace('https://example.com/chat/');

        await runServerLink('acme-chat://', 'room', {
          host: 'example.com/chat',
          path: '/channel/general',
        });

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://example.com/chat/channel/general'
        );
      });

      it('opens a room with a name that is not in Latin letters', async () => {
        setWorkspace('https://chat.example.com/');

        await runServerLink('acme-chat://', 'room', {
          host: 'chat.example.com',
          path: 'channel/продажи?msg=message-1',
        });

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          `https://chat.example.com/channel/${encodeURIComponent('продажи')}?msg=message-1`
        );
      });

      it('asks to add a new HTTP workspace with its HTTP address', async () => {
        setWorkspace('https://other.example.com/');
        askForServerAdditionMock.mockResolvedValue(true);

        await runServerLink('acme-chat://', 'invite', {
          host: '192.168.0.10:3000',
          path: 'invite/abc',
          secure: 'no',
        });

        expect(askForServerAdditionMock.mock.calls).toEqual([
          ['http://192.168.0.10:3000/'],
        ]);
        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'http://192.168.0.10:3000/invite/abc'
        );
      });

      it('adds a workspace from a login link that has only a host', async () => {
        setWorkspace('https://other.example.com/');
        askForServerAdditionMock.mockResolvedValue(true);

        await runServerLink('acme-chat://', 'auth', {
          host: 'chat.example.com',
        });

        expect(askForServerAdditionMock).toHaveBeenCalledWith(
          'https://chat.example.com/'
        );
        expect(dispatchMock).toHaveBeenCalledWith({
          type: DEEP_LINKS_SERVER_ADDED,
          payload: 'https://chat.example.com/',
        });
        expect(mockWebContents.loadURL).not.toHaveBeenCalled();
      });

      it('keeps HTTPS for an added workspace when a link asks for HTTP', async () => {
        setWorkspace('https://chat.example.com/');

        await runServerLink('acme-chat://', 'room', {
          host: 'chat.example.com',
          path: 'channel/general',
          secure: 'no',
        });

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/channel/general'
        );
      });
    });

    describe('links that a user clicks in a workspace', () => {
      const clickOn = (link: string, pageUrl: string): boolean =>
        openWorkspaceLink(link, { getURL: () => pageUrl } as WebContents);

      beforeEach(() => {
        selectMock.mockImplementation((selector: any) =>
          selector({
            servers: [
              { url: 'https://chat.example.com/' },
              { url: 'https://other.example.com/' },
            ],
          })
        );
        resolveServerUrlMock.mockResolvedValue([
          'https://chat.example.com/',
          ServerUrlResolutionStatus.OK,
        ]);
        setupDeepLinks();
      });

      it.each(['acme-chat:/', 'rocketchat:/', 'https://go.rocket.chat'])(
        'opens a room and an invite of the same workspace there for %s',
        async (start) => {
          const page = 'https://chat.example.com/home';
          const host = 'host=chat.example.com';

          expect(
            clickOn(`${start}/room?${host}&path=channel/general`, page)
          ).toBe(true);
          expect(clickOn(`${start}/invite?${host}&path=invite/abc`, page)).toBe(
            true
          );
          await new Promise(process.nextTick);

          expect(mockWebContents.loadURL.mock.calls).toEqual([
            ['https://chat.example.com/channel/general'],
            ['https://chat.example.com/invite/abc'],
          ]);
        }
      );

      it.each([
        [
          'another workspace',
          'room?host=other.example.com&path=channel/general',
        ],
        ['a new workspace', 'room?host=new.example.com&path=channel/general'],
        ['no workspace', 'room?path=channel/general'],
        ['a login', 'auth?host=chat.example.com&token=abc&userId=123'],
        ['a call', 'conference?host=chat.example.com&path=conference/abc'],
        ['a room without a path', 'room?host=chat.example.com&rid=abc'],
        ['an unknown action', 'help?host=chat.example.com'],
      ])('leaves a link to %s alone', (_name, link) => {
        expect(
          clickOn(`rocketchat://${link}`, 'https://chat.example.com/home')
        ).toBe(false);
        expect(resolveServerUrlMock).not.toHaveBeenCalled();
        expect(endBrowserLogin).not.toHaveBeenCalled();
      });

      it('leaves a link in a page of another site alone', () => {
        expect(
          clickOn(
            'rocketchat://room?host=chat.example.com&path=channel/general',
            'https://evil.example.com/'
          )
        ).toBe(false);
      });
    });

    describe('workspace URL with user:pass credentials', () => {
      const credentialedUrl = 'https://alice:s3cret@chat.example.com/';

      const runDeepLink = async (deepLink: string): Promise<void> => {
        const savedArgv = process.argv;
        process.argv = ['electron', '.', deepLink];

        await processDeepLinksInArgs();

        process.argv = savedArgv;
      };

      beforeEach(() => {
        resolveServerUrlMock.mockResolvedValue([
          credentialedUrl,
          ServerUrlResolutionStatus.OK,
          undefined,
        ] as any);
        selectMock.mockReturnValue([{ url: credentialedUrl, title: 'Chat' }]);
      });

      it('loads the resumeToken page without the credentials', async () => {
        setupDeepLinks();

        await runDeepLink(
          'rocketchat://auth?host=chat.example.com&token=abc&userId=123'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/home?resumeToken=abc&userId=123'
        );
      });

      it('loads the SAML page without the credentials', async () => {
        setupDeepLinks();

        await runDeepLink(
          'rocketchat://auth?type=saml&host=chat.example.com&credentialToken=saml-A'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/saml/saml-A'
        );
      });

      it('loads the room page without the credentials', async () => {
        setupDeepLinks();

        await runDeepLink(
          'rocketchat://room?host=chat.example.com&path=channel/general'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/channel/general'
        );
      });

      it('loads the invite page without the credentials', async () => {
        setupDeepLinks();

        await runDeepLink(
          'rocketchat://invite?host=chat.example.com&path=invite/example'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/invite/example'
        );
      });

      it('sends the conference page without the credentials', async () => {
        setupDeepLinks();

        await runDeepLink(
          'rocketchat://conference?host=chat.example.com&path=conference/room-1'
        );

        expect(mockWebContents.loadURL).not.toHaveBeenCalled();
        expect(requestConferenceWindowMock).toHaveBeenCalledWith(
          credentialedUrl,
          mockWebContents,
          'https://chat.example.com/conference/room-1'
        );
      });

      it('loads the callUrl conference redirect without the credentials', async () => {
        setupDeepLinks();

        await runDeepLink(
          'rocketchat://conference?host=chat.example.com&path=conference/room-1%3FcallUrl%3Dx'
        );

        expect(mockWebContents.loadURL).toHaveBeenCalledWith(
          'https://chat.example.com/conference/room-1?callUrl=x'
        );
      });
    });
  });

  describe('isTelephonyEnabled gate for tel: deep links', () => {
    const mockBrowserWindow = {
      isVisible: jest.fn(() => true),
      isMinimized: jest.fn(() => false),
      focus: jest.fn(),
      showInactive: jest.fn(),
    };

    const mockWebContents = {
      send: jest.fn(),
      isDestroyed: jest.fn(() => false),
      loadURL: jest.fn(() => Promise.resolve()),
    };

    beforeEach(() => {
      getRootWindowMock.mockResolvedValue(mockBrowserWindow as any);
      getWebContentsByServerUrlMock.mockReturnValue(mockWebContents as any);
    });

    it('does NOT open dialpad for tel: link when isTelephonyEnabled=false', async () => {
      setupDeepLinks();

      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: false,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      const savedArgv = process.argv;
      process.argv = ['electron', '.', 'tel:+491234567890'];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(getWebContentsByServerUrlMock).not.toHaveBeenCalled();
      expect(mockWebContents.send).not.toHaveBeenCalled();
      expect(resolveServerUrlMock).not.toHaveBeenCalled();
    });

    it('does NOT open dialpad for callto: link when isTelephonyEnabled=false', async () => {
      setupDeepLinks();

      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: false,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      const savedArgv = process.argv;
      process.argv = ['electron', '.', 'callto:+491234567890'];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(getWebContentsByServerUrlMock).not.toHaveBeenCalled();
      expect(mockWebContents.send).not.toHaveBeenCalled();
    });

    it('opens dialpad for tel: link when isTelephonyEnabled=true', async () => {
      setupDeepLinks();

      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: true,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      const savedArgv = process.argv;
      process.argv = ['electron', '.', 'tel:+491234567890'];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(getWebContentsByServerUrlMock).toHaveBeenCalledWith(
        'https://chat.example.com'
      );
      expect(mockWebContents.send).toHaveBeenCalledWith(
        'telephony/call-requested',
        {
          phoneNumber: '+491234567890',
          rawUri: 'tel:+491234567890',
        }
      );
    });

    it('does not gate non-telephony deep links on isTelephonyEnabled', async () => {
      setupDeepLinks();

      resolveServerUrlMock.mockResolvedValue([
        'https://chat.example.com',
        ServerUrlResolutionStatus.OK,
        undefined,
      ] as any);

      selectMock.mockImplementation((selector: any) =>
        selector({
          isTelephonyEnabled: false,
          servers: [{ url: 'https://chat.example.com', title: 'Chat' }],
        })
      );

      const savedArgv = process.argv;
      process.argv = [
        'electron',
        '.',
        'rocketchat://auth?host=https://chat.example.com&token=abc&userId=123',
      ];

      await processDeepLinksInArgs();

      process.argv = savedArgv;

      expect(resolveServerUrlMock).toHaveBeenCalled();
    });
  });
});

describe('telephonyPreferredServer reducer', () => {
  it('should return initial state as null', () => {
    expect(
      telephonyPreferredServer(undefined, { type: 'UNKNOWN_ACTION' } as any)
    ).toBe(null);
  });

  it('should set preferred server URL', () => {
    expect(
      telephonyPreferredServer(null, {
        type: TELEPHONY_PREFERRED_SERVER_SET,
        payload: 'https://chat.example.com',
      })
    ).toBe('https://chat.example.com');
  });

  it('should clear preferred server when payload is null', () => {
    expect(
      telephonyPreferredServer('https://chat.example.com', {
        type: TELEPHONY_PREFERRED_SERVER_SET,
        payload: null,
      })
    ).toBe(null);
  });
});
