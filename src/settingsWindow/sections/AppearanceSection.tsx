import { Box, FieldGroup } from '@rocket.chat/fuselage';
import { useSelector } from 'react-redux';

import { AnimatedImages } from '../../ui/components/SettingsView/features/AnimatedImages';
import { NavigationLayout } from '../../ui/components/SettingsView/features/NavigationLayout';
import { SettingGroupDivider } from '../../ui/components/SettingsView/features/SettingGroupDivider';
import { ThemeAppearance } from '../../ui/components/SettingsView/features/ThemeAppearance';
import { TransparentWindow } from '../../ui/components/SettingsView/features/TransparentWindow';
import { UiPreview } from '../../ui/components/SettingsView/features/UiPreview';
import { selectIsDeveloperModeEnabled } from '../../ui/selectors';
import { isDarwin } from '../../ui/windowChrome/appearance';

/** How the app looks: theme, workspace switcher, window material, and, in Developer Mode, which web UI build a workspace runs. */
export const AppearanceSection = () => {
  const isDeveloperModeEnabled = useSelector(selectIsDeveloperModeEnabled);

  return (
    <Box is='form'>
      <FieldGroup>
        <ThemeAppearance />
        <NavigationLayout />
        <AnimatedImages />
        {isDarwin && <TransparentWindow />}
      </FieldGroup>

      {isDeveloperModeEnabled && (
        <>
          <SettingGroupDivider />

          <FieldGroup>
            <UiPreview />
          </FieldGroup>
        </>
      )}
    </Box>
  );
};
