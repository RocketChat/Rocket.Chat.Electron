import fs from 'fs';

import { app } from 'electron';

import brand from '../../brand.json';
import { ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED } from '../../ui/actions';
// eslint-disable-next-line import/order
import {
  UPDATE_SKIPPED,
  UPDATES_CHECK_FOR_UPDATES_REQUESTED,
  UPDATES_INSTALL_REQUESTED,
  UPDATES_NEW_VERSION_AVAILABLE,
  UPDATES_PULL_REQUEST_BUILD_LEFT,
  UPDATES_READY,
  UPDATES_SKIP_REQUESTED,
} from '../actions';

const listeners = new Map<string, Function>();
const select = jest.fn();
const dispatch = jest.fn();
// Mirrors electron-updater: the constructor allows prereleases when the
// running version has a prerelease id, and the `channel` setter always
// turns `allowDowngrade` on.
const verifyPublisher = jest.fn(async () => 'not signed by the publisher');
const autoUpdater = {
  logger: null as unknown,
  verifyUpdateCodeSignature: verifyPublisher as (
    publisherNames: string[],
    path: string
  ) => Promise<string | null>,
  setFeedURL: jest.fn(),
  autoDownload: false,
  allowPrerelease: true,
  allowDowngrade: false,
  _channel: null as string | null,
  get channel(): string | null {
    return this._channel;
  },
  set channel(value: string | null) {
    this._channel = value;
    this.allowDowngrade = true;
  },
  checkForUpdates: jest.fn(async () => undefined),
  checkForUpdatesAndNotify: jest.fn(async () => undefined),
  quitAndInstall: jest.fn(),
  downloadUpdate: jest.fn(async () => undefined),
  on: jest.fn(),
  once: jest.fn(),
  addListener: jest.fn(),
  removeListener: jest.fn(),
  removeAllListeners: jest.fn(),
  updateConfigPath: '',
};

jest.mock('fs', () => ({
  promises: {
    readFile: jest.fn(async () => '{}'),
  },
}));

jest.mock('electron', () => ({
  app: {
    getAppPath: jest.fn(() => '/app'),
    getPath: jest.fn(() => '/userData'),
    getVersion: jest.fn(() => '4.19.0'),
    isPackaged: true,
    on: jest.fn(),
  },
  powerMonitor: {
    on: jest.fn(),
  },
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
    getFocusedWindow: jest.fn(() => null),
  },
  autoUpdater: {
    on: jest.fn(),
  },
}));

jest.mock('electron-updater', () => ({
  autoUpdater,
}));

jest.mock('../../store', () => ({
  select: (...args: unknown[]) => select(...args),
  dispatch: (...args: unknown[]) => dispatch(...args),
  listen: (type: string, fn: Function) => {
    listeners.set(type, fn);
    return () => listeners.delete(type);
  },
}));

jest.mock('../../ui/main/serverView/uiPreviewPackage', () => ({
  readUiPreviewPullRequest: jest.fn(),
}));

jest.mock('../../ui/main/dialogs', () => ({
  askUpdateInstall: jest.fn(async () => 0),
  AskUpdateInstallResponse: { INSTALL_UPDATE_AND_RESTART: 0 },
  warnAboutInstallUpdateLater: jest.fn(),
  warnAboutUpdateDownload: jest.fn(),
  warnAboutUpdateSkipped: jest.fn(),
}));

// Must stay below the `autoUpdater` const and jest.mock('electron-updater', ...)
// above: importing '../main' pulls in electron-updater, whose mock factory
// closes over `autoUpdater` — hoisting this import breaks that initialization order.
// eslint-disable-next-line import/first
import { RELEASE_FEED, setupUpdates } from '../main';

describe('updates/setupUpdates', () => {
  // `isUpdatingAllowed` is computed by the real loadConfiguration() selector
  // straight from process.platform/process.mas/process.windowsStore — never
  // from the mocked store state — so it varies by CI runner OS unless pinned
  // here. Force the win32-without-windowsStore branch deterministically.
  const originalPlatform = process.platform;
  const originalWindowsStore = process.windowsStore;

  beforeEach(() => {
    jest.clearAllMocks();
    listeners.clear();
    Object.defineProperty(process, 'platform', {
      value: 'win32',
      configurable: true,
    });
    Object.defineProperty(process, 'windowsStore', {
      value: false,
      configurable: true,
    });
    select.mockImplementation((selector: any) =>
      selector({
        isUpdatingEnabled: true,
        doCheckForUpdatesOnStartup: false,
        skippedUpdateVersion: null,
        isReportEnabled: true,
        isFlashFrameEnabled: true,
        isHardwareAccelerationEnabled: true,
        isInternalVideoChatWindowEnabled: true,
        isVideoCallScreenCaptureFallbackEnabled: false,
        updateChannel: 'latest',
        isEachUpdatesSettingConfigurable: true,
        isUpdatingAllowed: true,
        newUpdateVersion: null,
      })
    );
    (fs.promises.readFile as jest.Mock).mockResolvedValue('{}');
    autoUpdater.allowPrerelease = true;
    autoUpdater.allowDowngrade = false;
    autoUpdater._channel = null;
    jest.mocked(app.getVersion).mockReturnValue('4.19.0');
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', {
      value: originalPlatform,
      configurable: true,
    });
    Object.defineProperty(process, 'windowsStore', {
      value: originalWindowsStore,
      configurable: true,
    });
  });

  it('wires autoUpdater and action listeners', async () => {
    await setupUpdates();
    // electron-updater may use on() and/or addListener()
    expect(
      (autoUpdater.on as jest.Mock).mock.calls.length +
        (autoUpdater.addListener as jest.Mock).mock.calls.length
    ).toBeGreaterThan(0);
    expect(listeners.has(UPDATES_CHECK_FOR_UPDATES_REQUESTED)).toBe(true);
    expect(listeners.has(UPDATES_SKIP_REQUESTED)).toBe(true);
    expect(listeners.has(UPDATES_INSTALL_REQUESTED)).toBe(true);
    expect(listeners.has(ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED)).toBe(true);
  });

  it('checks for updates when requested', async () => {
    await setupUpdates();
    await listeners.get(UPDATES_CHECK_FOR_UPDATES_REQUESTED)?.({
      type: UPDATES_CHECK_FOR_UPDATES_REQUESTED,
    });
    expect(autoUpdater.checkForUpdates).toHaveBeenCalled();
  });

  it('dispatches UPDATE_SKIPPED when skip dialog action fires', async () => {
    await setupUpdates();
    await listeners.get(UPDATES_SKIP_REQUESTED)?.({
      type: UPDATES_SKIP_REQUESTED,
      payload: '9.9.9',
    });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({
        type: UPDATE_SKIPPED,
        payload: '9.9.9',
      })
    );
  });

  it('loads update.json configuration files', async () => {
    await setupUpdates();
    expect(fs.promises.readFile).toHaveBeenCalled();
  });

  describe('update channel', () => {
    const feed = (pr: number) =>
      `https://s3.us-east-1.wasabisys.com/builds.cloud.rocket.chat/pr-${pr}/windows-latest/`;

    const withChannel = (
      updateChannel: string,
      {
        isPullRequestUpdatesEnabled = false,
        isEachUpdatesSettingConfigurable = true,
        pullRequestBuildLeft = null as string | null,
        isDeveloperModeEnabledOverride = null as boolean | null,
      } = {}
    ) =>
      select.mockImplementation((selector: any) =>
        selector({
          isUpdatingEnabled: true,
          doCheckForUpdatesOnStartup: false,
          skippedUpdateVersion: null,
          updateChannel,
          isEachUpdatesSettingConfigurable,
          isUpdatingAllowed: true,
          newUpdateVersion: null,
          isDeveloperModeEnabled: true,
          isDeveloperModeEnabledOverride,
          isPullRequestUpdatesEnabled,
          trackedPullRequests: [],
          pullRequestBuildLeft,
        })
      );

    const changeChannel = (payload: string) =>
      listeners.get(ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED)?.({
        type: ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED,
        payload,
      });

    const readyChannel = () =>
      dispatch.mock.calls.find(([action]) => action.type === UPDATES_READY)?.[0]
        .payload.updateChannel;

    it('turns prereleases and downgrades off on the stable channel', async () => {
      withChannel('latest');
      await setupUpdates();
      expect(autoUpdater.channel).toBe('latest');
      expect(autoUpdater.allowPrerelease).toBe(false);
      expect(autoUpdater.allowDowngrade).toBe(false);
    });

    it.each(['alpha', 'beta'])(
      'allows prereleases but no downgrades on the %s channel',
      async (channel) => {
        withChannel(channel);
        await setupUpdates();
        expect(autoUpdater.channel).toBe(channel);
        expect(autoUpdater.allowPrerelease).toBe(true);
        expect(autoUpdater.allowDowngrade).toBe(false);
      }
    );

    it('reads the latest files of a white-label feed on every channel', async () => {
      const replaced = jest.replaceProperty(brand, 'isWhiteLabel', true);
      withChannel('beta');
      await setupUpdates();
      replaced.restore();
      expect(readyChannel()).toBe('latest');
    });

    it('keeps the same rules when the user changes the channel', async () => {
      withChannel('alpha');
      await setupUpdates();

      await changeChannel('latest');
      expect(autoUpdater.channel).toBe('latest');
      expect(autoUpdater.allowPrerelease).toBe(false);
      expect(autoUpdater.allowDowngrade).toBe(false);

      await changeChannel('beta');
      expect(autoUpdater.channel).toBe('beta');
      expect(autoUpdater.allowPrerelease).toBe(true);
      expect(autoUpdater.allowDowngrade).toBe(false);
    });

    it('checks the new channel at once', async () => {
      withChannel('latest');
      await setupUpdates();
      dispatch.mockClear();

      await changeChannel('alpha');
      expect(dispatch).toHaveBeenCalledWith({
        type: UPDATES_CHECK_FOR_UPDATES_REQUESTED,
      });
    });

    it('reads a pull request channel from its feed, without the Windows publisher check', async () => {
      withChannel('pr-3700', { isPullRequestUpdatesEnabled: true });
      await setupUpdates();
      expect(autoUpdater.setFeedURL).toHaveBeenCalledWith({
        provider: 'generic',
        url: feed(3700),
      });
      expect(autoUpdater.channel).toBe('latest');
      await expect(
        autoUpdater.verifyUpdateCodeSignature(['Rocket.Chat'], 'setup.exe')
      ).resolves.toBeNull();

      await changeChannel('alpha');
      expect(autoUpdater.setFeedURL).toHaveBeenLastCalledWith(RELEASE_FEED);
      expect(autoUpdater.verifyUpdateCodeSignature).toBe(verifyPublisher);
    });

    it.each([
      [
        'the Experimental toggle is off',
        { isPullRequestUpdatesEnabled: false },
      ],
      [
        'an administrator fixed the update settings',
        {
          isPullRequestUpdatesEnabled: true,
          isEachUpdatesSettingConfigurable: false,
        },
      ],
      [
        'an administrator locked Developer Mode off',
        {
          isPullRequestUpdatesEnabled: true,
          isDeveloperModeEnabledOverride: false,
        },
      ],
    ])(
      'keeps the release feed for a saved pull request channel when %s',
      async (_, options) => {
        withChannel('pr-3700', options);
        await setupUpdates();
        expect(autoUpdater.setFeedURL).not.toHaveBeenCalledWith(
          expect.objectContaining({ provider: 'generic' })
        );
        expect(autoUpdater.verifyUpdateCodeSignature).toBe(verifyPublisher);
        expect(autoUpdater.allowDowngrade).toBe(false);

        dispatch.mockClear();
        await changeChannel('pr-3710');
        expect(dispatch).not.toHaveBeenCalled();
      }
    );

    it('checks a newly selected channel after the running check, not inside it', async () => {
      let channel = 'pr-3700';
      select.mockImplementation((selector: any) =>
        selector({
          isUpdatingEnabled: true,
          doCheckForUpdatesOnStartup: false,
          skippedUpdateVersion: null,
          updateChannel: channel,
          isEachUpdatesSettingConfigurable: true,
          isUpdatingAllowed: true,
          newUpdateVersion: null,
          isDeveloperModeEnabled: true,
          isPullRequestUpdatesEnabled: true,
          trackedPullRequests: [],
        })
      );
      await setupUpdates();
      const feeds: unknown[] = [];
      let finishFirstCheck: () => void = () => undefined;
      jest
        .mocked(autoUpdater.checkForUpdates)
        .mockImplementationOnce(() => {
          feeds.push(jest.mocked(autoUpdater.setFeedURL).mock.lastCall?.[0]);
          return new Promise((resolve) => {
            finishFirstCheck = () => resolve(undefined);
          });
        })
        .mockImplementation(async () => {
          feeds.push(jest.mocked(autoUpdater.setFeedURL).mock.lastCall?.[0]);
          return undefined;
        });
      const requestCheck = () =>
        listeners.get(UPDATES_CHECK_FOR_UPDATES_REQUESTED)?.({
          type: UPDATES_CHECK_FOR_UPDATES_REQUESTED,
        });

      const first = requestCheck();
      await new Promise((resolve) => setTimeout(resolve, 150));
      channel = 'pr-3710';
      await changeChannel('pr-3710');
      const second = requestCheck();
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(autoUpdater.setFeedURL).toHaveBeenLastCalledWith({
        provider: 'generic',
        url: feed(3700),
      });

      finishFirstCheck();
      await Promise.all([first, second]);
      expect(feeds).toEqual([
        { provider: 'generic', url: feed(3700) },
        { provider: 'generic', url: feed(3710) },
      ]);
    });

    it('keeps a pull request build on its own pull request', async () => {
      jest.mocked(app.getVersion).mockReturnValue('4.19.0-pr.3700.2141');
      withChannel('alpha');
      await setupUpdates();
      expect(readyChannel()).toBe('pr-3700');
      expect(autoUpdater.setFeedURL).toHaveBeenCalledWith({
        provider: 'generic',
        url: feed(3700),
      });
    });

    it('lets a pull request build switch to another pull request', async () => {
      jest.mocked(app.getVersion).mockReturnValue('4.19.0-pr.3700.2141');
      withChannel('pr-3710');
      await setupUpdates();
      expect(readyChannel()).toBe('pr-3710');
    });

    it('reads the release feed when a pull request build goes back to a release channel', async () => {
      jest.mocked(app.getVersion).mockReturnValue('4.19.0-pr.3700.2141');
      withChannel('pr-3700');
      await setupUpdates();

      await changeChannel('alpha');
      expect(autoUpdater.setFeedURL).toHaveBeenLastCalledWith(RELEASE_FEED);
      expect(autoUpdater.channel).toBe('alpha');
      expect(dispatch).toHaveBeenCalledWith({
        type: UPDATES_PULL_REQUEST_BUILD_LEFT,
        payload: '4.19.0-pr.3700.2141',
      });
    });

    it('keeps a release channel chosen on this pull request build across a restart', async () => {
      jest.mocked(app.getVersion).mockReturnValue('4.19.0-pr.3700.2141');
      withChannel('alpha', { pullRequestBuildLeft: '4.19.0-pr.3700.2141' });
      await setupUpdates();
      expect(readyChannel()).toBe('alpha');
      expect(autoUpdater.setFeedURL).toHaveBeenLastCalledWith(RELEASE_FEED);
    });

    it('follows its own pull request again after a newer build is installed by hand', async () => {
      jest.mocked(app.getVersion).mockReturnValue('4.19.0-pr.3700.2142');
      withChannel('alpha', { pullRequestBuildLeft: '4.19.0-pr.3700.2141' });
      await setupUpdates();
      expect(readyChannel()).toBe('pr-3700');
    });

    it.each([
      ['4.19.0', 'alpha', true, true],
      ['4.19.0', 'alpha', false, false],
      ['4.19.0', 'latest', true, false],
      ['4.19.0-pr.3700.2141', 'pr-3700', true, false],
      ['4.19.0-pr.3700.2141', 'pr-3710', true, true],
    ])(
      'on %s, the %s channel allows downgrades with the toggle %s: %s',
      async (version, channel, isPullRequestUpdatesEnabled, expected) => {
        jest.mocked(app.getVersion).mockReturnValue(version);
        withChannel(channel, { isPullRequestUpdatesEnabled });
        await setupUpdates();
        expect(autoUpdater.allowDowngrade).toBe(expected);
      }
    );

    it('offers an older build when downgrades are allowed', async () => {
      withChannel('alpha', { isPullRequestUpdatesEnabled: true });
      await setupUpdates();
      const onUpdateAvailable = (
        autoUpdater.addListener as jest.Mock
      ).mock.calls.find(([event]) => event === 'update-available')?.[1];

      onUpdateAvailable({ version: '4.18.0-alpha.1' });
      expect(dispatch).toHaveBeenCalledWith({
        type: UPDATES_NEW_VERSION_AVAILABLE,
        payload: '4.18.0-alpha.1',
      });
    });
  });

  it('turns updates off in a build without a release feed', async () => {
    jest.resetModules();
    jest.doMock('../../../electron-builder.json', () => ({ publish: null }));
    try {
      const withoutFeed = await import('../main');
      await withoutFeed.setupUpdates();
    } finally {
      jest.dontMock('../../../electron-builder.json');
    }

    expect(dispatch).toHaveBeenCalledWith({
      type: UPDATES_READY,
      payload: expect.objectContaining({ isUpdatingAllowed: false }),
    });
    expect(autoUpdater.setFeedURL).not.toHaveBeenCalled();
    expect(autoUpdater.addListener).not.toHaveBeenCalled();
    expect(listeners.has(ABOUT_DIALOG_UPDATE_CHANNEL_CHANGED)).toBe(false);
  });
});
