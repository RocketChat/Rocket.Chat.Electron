import { render, screen } from '../../ui/test-utils';
import { GeneralSection } from './GeneralSection';

let mockIsUpdateCheckAvailable = true;

jest.mock('../../ui/components/SettingsView/features/CheckForUpdates', () => ({
  CheckForUpdates: () => <div>CheckForUpdates</div>,
  useIsUpdateCheckAvailable: () => mockIsUpdateCheckAvailable,
}));
jest.mock(
  '../../ui/components/SettingsView/features/SettingGroupDivider',
  () => ({ SettingGroupDivider: () => <div>SettingGroupDivider</div> })
);
jest.mock(
  '../../ui/components/SettingsView/features/AvailableBrowsers',
  () => ({ AvailableBrowsers: () => <div>AvailableBrowsers</div> })
);
jest.mock(
  '../../ui/components/SettingsView/features/DownloadsPercentage',
  () => ({ DownloadsPercentage: () => <div>DownloadsPercentage</div> })
);
jest.mock(
  '../../ui/components/SettingsView/features/E2ePdfPreviewSizeLimit',
  () => ({ E2ePdfPreviewSizeLimit: () => <div>E2ePdfPreviewSizeLimit</div> })
);
jest.mock('../../ui/components/SettingsView/features/FlashFrame', () => ({
  FlashFrame: () => <div>FlashFrame</div>,
}));
jest.mock('../../ui/components/SettingsView/features/MenuBar', () => ({
  MenuBar: () => <div>MenuBar</div>,
}));
jest.mock(
  '../../ui/components/SettingsView/features/MenuBarUnreadCount',
  () => ({ MenuBarUnreadCount: () => <div>MenuBarUnreadCount</div> })
);
jest.mock('../../ui/components/SettingsView/features/MinimizeOnClose', () => ({
  MinimizeOnClose: () => <div>MinimizeOnClose</div>,
}));
jest.mock('../../ui/components/SettingsView/features/NTLMCredentials', () => ({
  NTLMCredentials: () => <div>NTLMCredentials</div>,
}));
jest.mock(
  '../../ui/components/SettingsView/features/OutlookCalendarSyncInterval',
  () => ({
    OutlookCalendarSyncInterval: () => <div>OutlookCalendarSyncInterval</div>,
  })
);
jest.mock('../../ui/components/SettingsView/features/TrayIcon', () => ({
  TrayIcon: () => <div>TrayIcon</div>,
}));
jest.mock(
  '../../ui/components/SettingsView/features/TrayIconUnreadCounter',
  () => ({ TrayIconUnreadCounter: () => <div>TrayIconUnreadCounter</div> })
);

describe('GeneralSection', () => {
  it.each([true, false])(
    'shows the update group and its divider only when updates are available: %s',
    (isAvailable) => {
      mockIsUpdateCheckAvailable = isAvailable;

      render(<GeneralSection />);

      expect(screen.queryAllByText('CheckForUpdates')).toHaveLength(
        isAvailable ? 1 : 0
      );
      expect(screen.queryAllByText('SettingGroupDivider')).toHaveLength(
        isAvailable ? 1 : 0
      );
      expect(screen.getByText('TrayIcon')).toBeInTheDocument();
    }
  );
});
