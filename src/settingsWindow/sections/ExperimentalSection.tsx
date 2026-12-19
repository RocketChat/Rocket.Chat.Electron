import { Box, FieldGroup } from '@rocket.chat/fuselage';

import { PullRequestUpdates } from '../../ui/components/SettingsView/features/PullRequestUpdates';

/**
 * Features still being tried out. The whole section is listed only in
 * Developer Mode, so a regular user does not come across them.
 */
export const ExperimentalSection = () => (
  <Box is='form'>
    <FieldGroup>
      <PullRequestUpdates />
    </FieldGroup>
  </Box>
);
