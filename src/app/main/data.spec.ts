import fs from 'fs';
import path from 'path';

import * as store from '../../store';
import {
  MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION,
  MENU_BAR_DEFAULT_REVISION,
} from '../PersistableValues';
import { APP_SETTINGS_LOADED } from '../actions';
import { mergePersistableValues } from './data';
import {
  getPersistedMeta,
  getPersistedValues,
  setPersistedMeta,
} from './persistence';
import { loadStateFromCli } from './stateCli';

jest.mock('./stateCli', () => ({
  loadStateFromCli: jest.fn().mockResolvedValue({}),
}));

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn().mockReturnValue('/user/data'),
    getVersion: jest.fn().mockReturnValue('1.0.0'),
  },
}));

jest.mock('electron-store', () => {
  return jest.fn(() => ({
    store: {},
    set: jest.fn(),
  }));
});

jest.mock('../../store');

jest.mock('./app', () => ({ setSaveSettingsBeforeRelaunch: jest.fn() }));

jest.mock('./persistence', () => ({
  getPersistedValues: jest.fn().mockReturnValue({}),
  persistValues: jest.fn(),
  // Literal 1 matches MENU_BAR_DEFAULT_REVISION (jest.mock factories are hoisted).
  getPersistedMeta: jest.fn().mockReturnValue(1),
  setPersistedMeta: jest.fn(),
}));

jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(false),
  promises: {
    readFile: jest.fn().mockRejectedValue(new Error('File not found')),
    unlink: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn().mockReturnValue('/user/data'),
    getVersion: jest.fn().mockReturnValue('0.0.0'),
    getAppPath: jest
      .fn()
      .mockReturnValue('/app/Rocket.Chat.app/Contents/Resources/app.asar'),
  },
}));

jest.mock('../../logging', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

const mockDispatch = jest.fn();
const mockSelect = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (store.dispatch as jest.Mock).mockImplementation(mockDispatch);
  (store.select as jest.Mock).mockImplementation(mockSelect);
  (getPersistedValues as jest.Mock).mockReturnValue({});
  (getPersistedMeta as jest.Mock).mockReturnValue(MENU_BAR_DEFAULT_REVISION);
  (loadStateFromCli as jest.Mock).mockResolvedValue({});
});

describe('mergePersistableValues', () => {
  const mockInitialValues = {
    isMenuBarEnabled: true,
    navigationLayout: 'tabs' as const,
    rootWindowState: {
      focused: true,
      visible: true,
      maximized: false,
      minimized: false,
      fullscreen: false,
      normal: true,
      bounds: { x: 0, y: 0, width: 1200, height: 800 },
    },
  };

  beforeEach(() => {
    mockSelect.mockReturnValue(mockInitialValues);
  });

  describe('menu bar settings (no layout coupling)', () => {
    const originalPlatform = process.platform;

    afterEach(() => {
      Object.defineProperty(process, 'platform', {
        value: originalPlatform,
        writable: true,
        configurable: true,
      });
    });

    it('preserves isMenuBarEnabled=false on Linux with tabs layout (no recovery force-on)', async () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });
      const localStorage = {};

      mockSelect.mockReturnValue({
        ...mockInitialValues,
        isMenuBarEnabled: false,
        navigationLayout: 'tabs',
      });

      await mergePersistableValues(localStorage);

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: false,
        }),
      });
    });

    it('preserves isMenuBarEnabled=false on Windows with tabs layout', async () => {
      Object.defineProperty(process, 'platform', {
        value: 'win32',
        writable: true,
        configurable: true,
      });
      const localStorage = {};

      mockSelect.mockReturnValue({
        ...mockInitialValues,
        isMenuBarEnabled: false,
        navigationLayout: 'tabs',
      });

      await mergePersistableValues(localStorage);

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: false,
        }),
      });
    });

    it('one-shot: forces isMenuBarEnabled off on Linux when menuBarDefaultRevision is stale', async () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });
      (getPersistedMeta as jest.Mock).mockReturnValue(0);
      mockSelect.mockReturnValue({
        ...mockInitialValues,
        isMenuBarEnabled: true,
        navigationLayout: 'tabs',
      });

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: false,
        }),
      });
      expect(setPersistedMeta).toHaveBeenCalledWith(
        'menuBarDefaultRevision',
        MENU_BAR_DEFAULT_REVISION
      );
    });

    it('one-shot: does not re-force isMenuBarEnabled after revision is applied', async () => {
      Object.defineProperty(process, 'platform', {
        value: 'linux',
        writable: true,
        configurable: true,
      });
      (getPersistedMeta as jest.Mock).mockReturnValue(
        MENU_BAR_DEFAULT_REVISION
      );
      mockSelect.mockReturnValue({
        ...mockInitialValues,
        isMenuBarEnabled: true,
        navigationLayout: 'tabs',
      });

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: true,
        }),
      });
      expect(setPersistedMeta).not.toHaveBeenCalled();
    });
  });

  describe('Mac App Store internal video call window default', () => {
    const processMasDescriptor = Object.getOwnPropertyDescriptor(
      process,
      'mas'
    );

    const mockMasRevision = (revision: number) => {
      (getPersistedMeta as jest.Mock).mockImplementation(
        (key: string, fallback: unknown) => {
          if (key === 'masInternalVideoChatWindowDefaultRevision') {
            return revision;
          }
          if (key === 'menuBarDefaultRevision') {
            return MENU_BAR_DEFAULT_REVISION;
          }
          return fallback;
        }
      );
    };

    beforeEach(() => {
      Object.defineProperty(process, 'mas', {
        value: true,
        writable: true,
        configurable: true,
      });
      mockSelect.mockReturnValue({
        ...mockInitialValues,
        isInternalVideoChatWindowEnabled: false,
      });
    });

    afterEach(() => {
      if (processMasDescriptor) {
        Object.defineProperty(process, 'mas', processMasDescriptor);
      } else {
        delete (process as { mas?: boolean }).mas;
      }
    });

    it('one-shot: turns the internal window on when the revision is stale', async () => {
      mockMasRevision(0);

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isInternalVideoChatWindowEnabled: true,
        }),
      });
      expect(setPersistedMeta).toHaveBeenCalledWith(
        'masInternalVideoChatWindowDefaultRevision',
        MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION
      );
    });

    it('one-shot: keeps the user choice after the revision is applied', async () => {
      mockMasRevision(MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION);

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isInternalVideoChatWindowEnabled: false,
        }),
      });
      expect(setPersistedMeta).not.toHaveBeenCalled();
    });

    it('one-shot: keeps an overridden-settings.json value', async () => {
      mockMasRevision(0);
      (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
        JSON.stringify({ isInternalVideoChatWindowEnabled: false })
      );

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isInternalVideoChatWindowEnabled: false,
        }),
      });
      expect(setPersistedMeta).toHaveBeenCalledWith(
        'masInternalVideoChatWindowDefaultRevision',
        MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION
      );
    });

    it('does nothing outside the Mac App Store build', async () => {
      Object.defineProperty(process, 'mas', {
        value: false,
        writable: true,
        configurable: true,
      });
      mockMasRevision(0);

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isInternalVideoChatWindowEnabled: false,
        }),
      });
      expect(setPersistedMeta).not.toHaveBeenCalled();
    });
  });

  describe('legacy localStorage migration', () => {
    it('should handle autohideMenu from localStorage', async () => {
      const localStorage = {
        autohideMenu: 'true',
      };

      mockSelect.mockReturnValue({
        ...mockInitialValues,
        isMenuBarEnabled: false,
        navigationLayout: 'sidebar',
      });

      await mergePersistableValues(localStorage);

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: false,
        }),
      });
    });
  });

  describe('overridden settings', () => {
    it('applies isNotificationQuickReplyEnabled=false from overridden-settings.json', async () => {
      (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
        JSON.stringify({ isNotificationQuickReplyEnabled: false })
      );

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isNotificationQuickReplyEnabled: false,
        }),
      });
    });

    it.each([
      [false, false],
      ['false', false],
      [true, true],
      ['TRUE', true],
    ])(
      'locks the context menu to the admin value %p',
      async (adminValue, expected) => {
        (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
          JSON.stringify({ isContextMenuEnabled: adminValue })
        );

        await mergePersistableValues({});

        const { payload } = mockDispatch.mock.calls.find(
          ([action]) => action.type === APP_SETTINGS_LOADED
        )[0];
        expect(payload.isContextMenuEnabledOverride).toBe(expected);
        // The admin value stays out of the persisted user choice.
        expect(payload.isContextMenuEnabled).toBeUndefined();
      }
    );

    it.each([
      [false, false],
      ['false', false],
      [true, true],
      ['TRUE', true],
    ])(
      'locks Developer Mode to the admin value %p',
      async (adminValue, expected) => {
        (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
          JSON.stringify({ isDeveloperModeEnabled: adminValue })
        );

        await mergePersistableValues({});

        const { payload } = mockDispatch.mock.calls.find(
          ([action]) => action.type === APP_SETTINGS_LOADED
        )[0];
        expect(payload.isDeveloperModeEnabledOverride).toBe(expected);
        // The admin value stays out of the persisted user choice.
        expect(payload.isDeveloperModeEnabled).toBeUndefined();
      }
    );

    it('does not lock Developer Mode when no admin value is set', async () => {
      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isDeveloperModeEnabledOverride: null,
        }),
      });
    });

    it('does not lock the context menu when no admin value is set', async () => {
      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isContextMenuEnabledOverride: null,
        }),
      });
    });

    it.each([
      [false, false],
      ['false', false],
      ['FALSE', false],
      [true, true],
      ['true', true],
      // Like the other admin flags, any value that is not true turns it off.
      ['no', false],
    ])(
      'sets the add-servers admin value to %p as %p',
      async (adminValue, expected) => {
        (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
          JSON.stringify({ isAddNewServersEnabled: adminValue })
        );

        await mergePersistableValues({});

        const { payload } = mockDispatch.mock.calls.find(
          ([action]) => action.type === APP_SETTINGS_LOADED
        )[0];
        expect(payload.isAddNewServersEnabledOverride).toBe(expected);
        // The admin value is not saved as the user's setting.
        expect(payload.isAddNewServersEnabled).toBeUndefined();
      }
    );

    it('does not block adding servers when no admin value is set', async () => {
      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isAddNewServersEnabledOverride: null,
        }),
      });
    });

    it('ignores a persisted isAddNewServersEnabled=false when no admin value is set', async () => {
      // An older build saved the admin value into the user's settings.
      (getPersistedValues as jest.Mock).mockReturnValue({
        isAddNewServersEnabled: false,
      });

      await mergePersistableValues({});

      const { payload } = mockDispatch.mock.calls.find(
        ([action]) => action.type === APP_SETTINGS_LOADED
      )[0];
      expect(payload.isAddNewServersEnabledOverride).toBeNull();
      expect(payload.isAddNewServersEnabled).toBeUndefined();
    });

    it('applies the Performance settings and lists every overridden key', async () => {
      (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
        JSON.stringify({
          isHardwareAccelerationEnabled: false,
          isTransparentWindowEnabled: true,
        })
      );

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isHardwareAccelerationEnabled: false,
          isTransparentWindowEnabled: true,
          overriddenSettingKeys: [
            'isHardwareAccelerationEnabled',
            'isTransparentWindowEnabled',
          ],
        }),
      });
    });

    it('shows the Performance section when no file sets it', async () => {
      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isPerformanceSettingsSectionEnabled: true,
        }),
      });
    });

    it.each([false, 'false', 'FALSE'])(
      'hides the Performance section when the file sets it to %p',
      async (value) => {
        (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
          JSON.stringify({ isPerformanceSettingsSectionEnabled: value })
        );

        await mergePersistableValues({});

        expect(mockDispatch).toHaveBeenCalledWith({
          type: APP_SETTINGS_LOADED,
          payload: expect.objectContaining({
            isPerformanceSettingsSectionEnabled: false,
          }),
        });
      }
    );

    it.each([true, 'true', 'yes', 0, ['false'], { toString: 'false' }, null])(
      'keeps the Performance section for the value %p',
      async (value) => {
        (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
          JSON.stringify({ isPerformanceSettingsSectionEnabled: value })
        );

        await mergePersistableValues({});

        expect(mockDispatch).toHaveBeenCalledWith({
          type: APP_SETTINGS_LOADED,
          payload: expect.objectContaining({
            isPerformanceSettingsSectionEnabled: true,
          }),
        });
      }
    );

    it('lists no overridden keys when no file exists', async () => {
      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({ overriddenSettingKeys: [] }),
      });
    });

    it('defaults isNotificationQuickReplyEnabled to true when not overridden', async () => {
      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isNotificationQuickReplyEnabled: true,
        }),
      });
    });
  });

  describe('CLI state overrides', () => {
    it('applies values from --load-state over disk persisted values', async () => {
      (getPersistedValues as jest.Mock).mockReturnValue({
        isMenuBarEnabled: true,
      });
      (loadStateFromCli as jest.Mock).mockResolvedValueOnce({
        isMenuBarEnabled: false,
      });

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: false,
        }),
      });
    });

    it('allows overridden-settings.json to take precedence over CLI state', async () => {
      (loadStateFromCli as jest.Mock).mockResolvedValueOnce({
        isNotificationQuickReplyEnabled: true,
      });
      (fs.promises.readFile as jest.Mock).mockResolvedValueOnce(
        JSON.stringify({ isNotificationQuickReplyEnabled: false })
      );

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isNotificationQuickReplyEnabled: false,
        }),
      });
    });

    it('preserves CLI isNotificationQuickReplyEnabled when no file override exists', async () => {
      (loadStateFromCli as jest.Mock).mockResolvedValueOnce({
        isNotificationQuickReplyEnabled: false,
      });

      await mergePersistableValues({});

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isNotificationQuickReplyEnabled: false,
        }),
      });
    });

    it('skips legacy localStorage conversions when CLI supplies the setting', async () => {
      (loadStateFromCli as jest.Mock).mockResolvedValueOnce({
        isMenuBarEnabled: true,
        isShowWindowOnUnreadChangedEnabled: false,
        isTrayIconEnabled: true,
      });

      await mergePersistableValues({
        autohideMenu: 'true',
        showWindowOnUnreadChanged: 'true',
        hideTray: 'true',
      });

      expect(mockDispatch).toHaveBeenCalledWith({
        type: APP_SETTINGS_LOADED,
        payload: expect.objectContaining({
          isMenuBarEnabled: true,
          isShowWindowOnUnreadChangedEnabled: false,
          isTrayIconEnabled: true,
        }),
      });
    });
  });

  describe('machine-wide overridden-settings.json on macOS', () => {
    const originalPlatform = process.platform;
    const machineFile =
      '/Library/Preferences/Rocket.Chat/overridden-settings.json';
    const userFile = path.join('/user/data', 'overridden-settings.json');

    const setPlatform = (value: string): void => {
      Object.defineProperty(process, 'platform', {
        value,
        writable: true,
        configurable: true,
      });
    };

    beforeEach(() => {
      (fs.existsSync as jest.Mock).mockImplementation(
        (filePath: string) => filePath === machineFile
      );
      (fs.promises.readFile as jest.Mock).mockImplementation(
        async (filePath: string) => {
          if (filePath === machineFile) {
            return JSON.stringify({ isAddNewServersEnabled: false });
          }
          if (filePath === userFile) {
            return JSON.stringify({ isAddNewServersEnabled: true });
          }
          throw new Error('File not found');
        }
      );
    });

    afterEach(() => {
      setPlatform(originalPlatform);
      (fs.existsSync as jest.Mock).mockReturnValue(false);
      (fs.promises.readFile as jest.Mock)
        .mockReset()
        .mockRejectedValue(new Error('File not found'));
    });

    it('lets the machine-wide file win over the user file', async () => {
      setPlatform('darwin');

      await mergePersistableValues({});

      const { payload } = mockDispatch.mock.calls.find(
        ([action]) => action.type === APP_SETTINGS_LOADED
      )[0];
      expect(payload.isAddNewServersEnabledOverride).toBe(false);
    });

    it('does not read the machine-wide file outside macOS', async () => {
      setPlatform('win32');

      await mergePersistableValues({});

      const { payload } = mockDispatch.mock.calls.find(
        ([action]) => action.type === APP_SETTINGS_LOADED
      )[0];
      expect(payload.isAddNewServersEnabledOverride).toBe(true);
    });
  });
});
