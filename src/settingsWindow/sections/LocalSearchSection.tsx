import { Box, FieldGroup } from '@rocket.chat/fuselage';

import { ClearE2eeSearchIndex } from '../../ui/components/SettingsView/features/ClearE2eeSearchIndex';
import { E2eeSearchIndexStats } from '../../ui/components/SettingsView/features/E2eeSearchIndexStats';
import { E2eeSearchSettings } from '../../ui/components/SettingsView/features/E2eeSearchSettings';
import { SettingGroupDivider } from '../../ui/components/SettingsView/features/SettingGroupDivider';

// The local search of encrypted messages: the choices of each workspace, and
// the index that this computer keeps.
export const LocalSearchSection = () => (
  <Box is='form'>
    <E2eeSearchSettings />

    <SettingGroupDivider />

    <FieldGroup>
      <E2eeSearchIndexStats />
      <ClearE2eeSearchIndex />
    </FieldGroup>
  </Box>
);
