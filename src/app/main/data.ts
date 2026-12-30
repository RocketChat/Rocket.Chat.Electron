import fs from 'fs';
import path from 'path';

import { app } from 'electron';

import { logger } from '../../logging';
import { select, dispatch, watch } from '../../store';
import { getSystemCertificateStatus } from '../../systemCertificates';
import { normalizeNumber } from '../../ui/main/rootWindow';
import {
  MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION,
  MENU_BAR_DEFAULT_REVISION,
} from '../PersistableValues';
import { APP_SETTINGS_LOADED } from '../actions';
import { selectPersistableValues } from '../selectors';
import { setSaveSettingsBeforeRelaunch } from './app';
import {
  getAppOverriddenSettingsPath,
  getUserDataOverriddenSettingsPath,
} from './overriddenSettings';
import {
  flushPersistedValues,
  getPersistedMeta,
  getPersistedValues,
  persistValues,
  setPersistedMeta,
} from './persistence';
import { loadStateFromCli } from './stateCli';

const loadUserDataOverriddenSettings = async (): Promise<
  Record<string, string>
> => {
  try {
    const filePath = getUserDataOverriddenSettingsPath();
    const content = await fs.promises.readFile(filePath, 'utf8');
    const json = JSON.parse(content);

    return json && typeof json === 'object' ? json : {};
  } catch (error) {
    return {};
  }
};

const loadAppAsarOverriddenSettings = async (): Promise<
  Record<string, string>
> => {
  try {
    const filePath = getAppOverriddenSettingsPath();
    const content = await fs.promises.readFile(filePath, 'utf8');
    const json = JSON.parse(content);

    return json && typeof json === 'object' ? json : {};
  } catch (error) {
    return {};
  }
};

// Only `false` or the string "false" counts, so a value of any other type
// keeps the default.
const isExplicitlyFalse = (value: unknown): boolean =>
  value === false ||
  (typeof value === 'string' && value.toLowerCase() === 'false');

export const mergePersistableValues = async (
  localStorage: Record<string, string>
): Promise<void> => {
  const initialValues = select(selectPersistableValues);
  const electronStoreValues = getPersistedValues();
  const userDataOverriddenSettings = await loadUserDataOverriddenSettings();
  const appAsarOverriddenSettings = await loadAppAsarOverriddenSettings();
  const cliStateOverrides = await loadStateFromCli();

  const localStorageValues = Object.fromEntries(
    Object.entries(localStorage).map(([key, value]) => {
      try {
        return [key, JSON.parse(value)];
      } catch (error) {
        return [];
      }
    })
  );

  const {
    outlookCalendarSyncInterval: _udSync,
    isContextMenuEnabled: _udContextMenu,
    isDeveloperModeEnabled: _udDeveloperMode,
    ...userDataPersistableOverrides
  } = userDataOverriddenSettings;
  const {
    outlookCalendarSyncInterval: _aaSync,
    isContextMenuEnabled: _aaContextMenu,
    isDeveloperModeEnabled: _aaDeveloperMode,
    ...appAsarPersistableOverrides
  } = appAsarOverriddenSettings;

  let values = selectPersistableValues({
    ...initialValues,
    ...electronStoreValues,
    ...localStorageValues,
    ...cliStateOverrides,
    ...userDataPersistableOverrides,
    ...appAsarPersistableOverrides,
  });

  if (localStorage.autohideMenu && !('isMenuBarEnabled' in cliStateOverrides)) {
    values = {
      ...values,
      isMenuBarEnabled: localStorage.autohideMenu !== 'true',
    };
  }

  if (
    localStorage.showWindowOnUnreadChanged &&
    !('isShowWindowOnUnreadChangedEnabled' in cliStateOverrides)
  ) {
    values = {
      ...values,
      isShowWindowOnUnreadChangedEnabled:
        localStorage.showWindowOnUnreadChanged === 'true',
    };
  }

  if (localStorage.hideTray && !('isTrayIconEnabled' in cliStateOverrides)) {
    values = {
      ...values,
      isTrayIconEnabled: localStorage.hideTray !== 'true',
    };
  }
  const userRootWindowState = await (async (): Promise<{
    isHidden?: boolean;
    isMaximized?: boolean;
    isMinimized?: boolean;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  } | null> => {
    try {
      const filePath = path.join(
        app.getPath('userData'),
        'main-window-state.json'
      );
      const content = await fs.promises.readFile(filePath, 'utf8');
      const json = JSON.parse(content);
      await fs.promises.unlink(filePath);

      return json && typeof json === 'object' ? json : {};
    } catch (error) {
      return {};
    }
  })();

  values = {
    ...values,
    rootWindowState: {
      focused: true,
      visible: !(
        userRootWindowState?.isHidden ?? !values?.rootWindowState?.visible
      ),
      maximized:
        userRootWindowState?.isMaximized ?? values?.rootWindowState?.maximized,
      minimized:
        userRootWindowState?.isMinimized ?? values?.rootWindowState?.minimized,
      fullscreen: false,
      normal: !(
        userRootWindowState?.isMinimized || userRootWindowState?.isMaximized
      ),
      bounds: {
        x:
          userRootWindowState?.x ??
          normalizeNumber(values?.rootWindowState?.bounds?.x),
        y:
          userRootWindowState?.y ??
          normalizeNumber(values?.rootWindowState?.bounds?.y),
        width:
          userRootWindowState?.width ?? values?.rootWindowState?.bounds?.width,
        height:
          userRootWindowState?.height ??
          values?.rootWindowState?.bounds?.height,
      },
    },
  };

  // One-shot policy: Windows used to force-hide the bar while storing
  // isMenuBarEnabled=true; Linux defaulted to always-on. Both now auto-hide
  // (Alt reveals) unless the user pins the bar. The revision is stored as
  // config meta so later persistValues() snapshots cannot re-apply the force.
  const appliedMenuBarRevision = getPersistedMeta('menuBarDefaultRevision', 0);
  if (appliedMenuBarRevision < MENU_BAR_DEFAULT_REVISION) {
    if (
      process.platform !== 'darwin' &&
      !('isMenuBarEnabled' in cliStateOverrides)
    ) {
      values = {
        ...values,
        isMenuBarEnabled: false,
      };
    }
    setPersistedMeta('menuBarDefaultRevision', MENU_BAR_DEFAULT_REVISION);
  }

  // One-shot policy: Mac App Store builds used to force the internal video
  // call window off. Turn it on once; a later user choice or an
  // overridden-settings.json value still wins.
  if (process.mas) {
    const appliedMasVideoCallRevision = getPersistedMeta(
      'masInternalVideoChatWindowDefaultRevision',
      0
    );
    if (
      appliedMasVideoCallRevision <
      MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION
    ) {
      const isOverridden =
        'isInternalVideoChatWindowEnabled' in userDataPersistableOverrides ||
        'isInternalVideoChatWindowEnabled' in appAsarPersistableOverrides ||
        'isInternalVideoChatWindowEnabled' in cliStateOverrides;
      if (!isOverridden) {
        values = {
          ...values,
          isInternalVideoChatWindowEnabled: true,
        };
      }
      setPersistedMeta(
        'masInternalVideoChatWindowDefaultRevision',
        MAS_INTERNAL_VIDEO_CHAT_WINDOW_DEFAULT_REVISION
      );
    }
  }

  const mergedOverrides: Record<string, unknown> = {
    ...userDataOverriddenSettings,
    ...appAsarOverriddenSettings,
  };

  const outlookCalendarSyncIntervalOverride =
    mergedOverrides.outlookCalendarSyncInterval !== undefined
      ? (() => {
          const raw = Number(mergedOverrides.outlookCalendarSyncInterval);
          return Number.isFinite(raw) && Number.isInteger(raw)
            ? Math.max(1, Math.min(60, raw))
            : 60;
        })()
      : null;

  const isInsecureOutlookEnabled =
    mergedOverrides.allowInsecureOutlookConnections === true ||
    String(mergedOverrides.allowInsecureOutlookConnections).toLowerCase() ===
      'true';

  const isNotificationQuickReplyEnabled =
    mergedOverrides.isNotificationQuickReplyEnabled === undefined
      ? values.isNotificationQuickReplyEnabled ?? true
      : mergedOverrides.isNotificationQuickReplyEnabled === true ||
        String(
          mergedOverrides.isNotificationQuickReplyEnabled
        ).toLowerCase() === 'true';

  // Admin lock: kept out of the persisted values so the user's own choice
  // comes back when the admin removes the entry.
  const isContextMenuEnabledOverride =
    mergedOverrides.isContextMenuEnabled === undefined
      ? null
      : mergedOverrides.isContextMenuEnabled === true ||
        String(mergedOverrides.isContextMenuEnabled).toLowerCase() === 'true';

  const isDeveloperModeEnabledOverride =
    mergedOverrides.isDeveloperModeEnabled === undefined
      ? null
      : mergedOverrides.isDeveloperModeEnabled === true ||
        String(mergedOverrides.isDeveloperModeEnabled).toLowerCase() === 'true';

  // Admin lock: not saved with the persisted values, so removing the entry
  // restores adding servers at the next start. Like the other admin flags, a
  // value other than true turns adding servers off.
  const isAddNewServersEnabledOverride =
    mergedOverrides.isAddNewServersEnabled === undefined
      ? null
      : mergedOverrides.isAddNewServersEnabled === true ||
        String(mergedOverrides.isAddNewServersEnabled).toLowerCase() === 'true';
  // Shown unless the administrator explicitly turns it off.
  const isPerformanceSettingsSectionEnabled = !isExplicitlyFalse(
    mergedOverrides.isPerformanceSettingsSectionEnabled
  );

  dispatch({
    type: APP_SETTINGS_LOADED,
    payload: {
      ...values,
      allowInsecureOutlookConnections: isInsecureOutlookEnabled,
      outlookCalendarSyncIntervalOverride,
      isNotificationQuickReplyEnabled,
      isContextMenuEnabledOverride,
      isDeveloperModeEnabledOverride,
      isAddNewServersEnabledOverride,
      isPerformanceSettingsSectionEnabled,
      overriddenSettingKeys: Object.keys(mergedOverrides),
    },
  });

  if (isInsecureOutlookEnabled && getSystemCertificateStatus().applied) {
    logger.warn(
      'Both allowInsecureOutlookConnections and system CA certificates are active. ' +
        'System CAs should make the insecure bypass unnecessary. ' +
        'Consider removing allowInsecureOutlookConnections from overridden-settings.json.'
    );
  }
};

export const watchAndPersistChanges = (): void => {
  watch(selectPersistableValues, (values) => {
    persistValues(values);
  });

  setSaveSettingsBeforeRelaunch(() => {
    persistValues(select(selectPersistableValues));
    flushPersistedValues();
  });
};
