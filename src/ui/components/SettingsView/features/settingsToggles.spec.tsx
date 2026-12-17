import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ComponentType } from 'react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';

import {
  SETTINGS_SET_ANIMATED_IMAGES_CHANGED,
  SETTINGS_SET_DEBUG_LOGGING_CHANGED,
  SETTINGS_SET_DETAILED_EVENTS_LOGGING_CHANGED,
  SETTINGS_SET_FLASHFRAME_OPT_IN_CHANGED,
  SETTINGS_SET_HARDWARE_ACCELERATION_OPT_IN_CHANGED,
  SETTINGS_SET_INTERNALVIDEOCHATWINDOW_OPT_IN_CHANGED,
  SETTINGS_SET_IS_TRANSPARENT_WINDOW_ENABLED_CHANGED,
  SETTINGS_SET_IS_TRAY_ICON_ENABLED_CHANGED,
  SETTINGS_SET_IS_TRAY_ICON_UNREAD_COUNTER_ENABLED_CHANGED,
  SETTINGS_SET_IS_MENU_BAR_UNREAD_COUNT_ENABLED_CHANGED,
  SETTINGS_SET_IS_VIDEO_CALL_WINDOW_PERSISTENCE_ENABLED_CHANGED,
  SETTINGS_SET_REPORT_OPT_IN_CHANGED,
  SETTINGS_SET_VERBOSE_OUTLOOK_LOGGING_CHANGED,
} from '../../../actions';
import { AnimatedImages } from './AnimatedImages';
import { DebugLogging } from './DebugLogging';
import { DetailedEventsLogging } from './DetailedEventsLogging';
import { FlashFrame } from './FlashFrame';
import { HardwareAcceleration } from './HardwareAcceleration';
import { InternalVideoChatWindow } from './InternalVideoChatWindow';
import { MenuBarUnreadCount } from './MenuBarUnreadCount';
import { ReportErrors } from './ReportErrors';
import { TransparentWindow } from './TransparentWindow';
import { TrayIcon } from './TrayIcon';
import { TrayIconUnreadCounter } from './TrayIconUnreadCounter';
import { VerboseOutlookLogging } from './VerboseOutlookLogging';
import { VideoCallWindowPersistence } from './VideoCallWindowPersistence';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

type ToggleCase = {
  name: string;
  component: ComponentType;
  stateKey: string;
  actionType: string;
  extraState?: Record<string, unknown>;
};

const makeStore = (partial: Record<string, unknown>) => {
  const reducer = (state: Record<string, unknown> = partial) => state;
  return createStore(reducer as any);
};

const renderWithState = (
  component: ComponentType,
  state: Record<string, unknown>
) => {
  const Component = component;
  // The real store always holds this list; the reducer defaults it to [].
  const store = makeStore({ overriddenSettingKeys: [], ...state });
  const dispatchSpy = jest.spyOn(store, 'dispatch');
  const view = render(
    <Provider store={store}>
      <Component />
    </Provider>
  );
  return { store, dispatchSpy, ...view };
};

const simpleToggles: ToggleCase[] = [
  {
    name: 'AnimatedImages',
    component: AnimatedImages,
    stateKey: 'isAnimatedImagesEnabled',
    actionType: SETTINGS_SET_ANIMATED_IMAGES_CHANGED,
  },
  {
    name: 'DebugLogging',
    component: DebugLogging,
    stateKey: 'isDebugLoggingEnabled',
    actionType: SETTINGS_SET_DEBUG_LOGGING_CHANGED,
  },
  {
    name: 'DetailedEventsLogging',
    component: DetailedEventsLogging,
    stateKey: 'isDetailedEventsLoggingEnabled',
    actionType: SETTINGS_SET_DETAILED_EVENTS_LOGGING_CHANGED,
  },
  {
    name: 'HardwareAcceleration',
    component: HardwareAcceleration,
    stateKey: 'isHardwareAccelerationEnabled',
    actionType: SETTINGS_SET_HARDWARE_ACCELERATION_OPT_IN_CHANGED,
  },
  {
    name: 'ReportErrors',
    component: ReportErrors,
    stateKey: 'isReportEnabled',
    actionType: SETTINGS_SET_REPORT_OPT_IN_CHANGED,
  },
  {
    name: 'TrayIcon',
    component: TrayIcon,
    stateKey: 'isTrayIconEnabled',
    actionType: SETTINGS_SET_IS_TRAY_ICON_ENABLED_CHANGED,
  },
  {
    name: 'TrayIconUnreadCounter',
    component: TrayIconUnreadCounter,
    stateKey: 'isTrayIconUnreadCounterEnabled',
    actionType: SETTINGS_SET_IS_TRAY_ICON_UNREAD_COUNTER_ENABLED_CHANGED,
    extraState: { isTrayIconEnabled: true },
  },
  {
    name: 'MenuBarUnreadCount',
    component: MenuBarUnreadCount,
    stateKey: 'isMenuBarUnreadCountEnabled',
    actionType: SETTINGS_SET_IS_MENU_BAR_UNREAD_COUNT_ENABLED_CHANGED,
    extraState: { isTrayIconEnabled: true },
  },
  {
    name: 'TransparentWindow',
    component: TransparentWindow,
    stateKey: 'isTransparentWindowEnabled',
    actionType: SETTINGS_SET_IS_TRANSPARENT_WINDOW_ENABLED_CHANGED,
  },
  {
    name: 'VerboseOutlookLogging',
    component: VerboseOutlookLogging,
    stateKey: 'isVerboseOutlookLoggingEnabled',
    actionType: SETTINGS_SET_VERBOSE_OUTLOOK_LOGGING_CHANGED,
  },
  {
    name: 'VideoCallWindowPersistence',
    component: VideoCallWindowPersistence,
    stateKey: 'isVideoCallWindowPersistenceEnabled',
    actionType: SETTINGS_SET_IS_VIDEO_CALL_WINDOW_PERSISTENCE_ENABLED_CHANGED,
  },
  {
    name: 'InternalVideoChatWindow',
    component: InternalVideoChatWindow,
    stateKey: 'isInternalVideoChatWindowEnabled',
    actionType: SETTINGS_SET_INTERNALVIDEOCHATWINDOW_OPT_IN_CHANGED,
  },
  {
    name: 'FlashFrame',
    component: FlashFrame,
    stateKey: 'isFlashFrameEnabled',
    actionType: SETTINGS_SET_FLASHFRAME_OPT_IN_CHANGED,
  },
];

describe.each(simpleToggles)(
  '$name',
  ({ component, stateKey, actionType, extraState = {} }) => {
    it('renders unchecked when setting is false', () => {
      renderWithState(component, { [stateKey]: false, ...extraState });
      expect(screen.getByRole('checkbox')).not.toBeChecked();
    });

    it('renders checked when setting is true', () => {
      renderWithState(component, { [stateKey]: true, ...extraState });
      expect(screen.getByRole('checkbox')).toBeChecked();
    });

    it('dispatches change action on toggle', () => {
      const { dispatchSpy } = renderWithState(component, {
        [stateKey]: false,
        ...extraState,
      });

      fireEvent.click(screen.getByRole('checkbox'));

      expect(dispatchSpy).toHaveBeenCalledWith({
        type: actionType,
        payload: true,
      });
    });
  }
);

describe('TrayIconUnreadCounter', () => {
  it('is disabled while the tray icon is turned off', () => {
    renderWithState(TrayIconUnreadCounter, {
      isTrayIconEnabled: false,
      isTrayIconUnreadCounterEnabled: false,
    });
    expect(screen.getByRole('checkbox')).toBeDisabled();
  });
});

describe('MenuBarUnreadCount', () => {
  it('is disabled while the menu bar extra is turned off', () => {
    renderWithState(MenuBarUnreadCount, {
      isTrayIconEnabled: false,
      isMenuBarUnreadCountEnabled: true,
    });
    expect(screen.getByRole('checkbox')).toBeDisabled();
  });
});

describe.each([
  {
    name: 'HardwareAcceleration',
    component: HardwareAcceleration,
    stateKey: 'isHardwareAccelerationEnabled',
    hintKey: 'settings.options.hardwareAcceleration.hint',
  },
  {
    name: 'TransparentWindow',
    component: TransparentWindow,
    stateKey: 'isTransparentWindowEnabled',
    hintKey: undefined,
  },
])('$name set by an administrator', ({ component, stateKey, hintKey }) => {
  it('is read-only and says that the administrator controls it', () => {
    renderWithState(component, {
      [stateKey]: false,
      overriddenSettingKeys: [stateKey],
    });

    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(
      screen.getByText('settings.overriddenByAdministrator')
    ).toBeInTheDocument();
    if (hintKey) {
      expect(screen.queryByText(hintKey)).not.toBeInTheDocument();
    }
  });

  it('stays editable when the administrator sets another setting', () => {
    renderWithState(component, {
      [stateKey]: false,
      overriddenSettingKeys: ['isReportEnabled'],
    });

    expect(screen.getByRole('checkbox')).toBeEnabled();
    expect(
      screen.queryByText('settings.overriddenByAdministrator')
    ).not.toBeInTheDocument();
  });
});
