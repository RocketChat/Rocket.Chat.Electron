import { Box, FieldGroup } from '@rocket.chat/fuselage';

import { Dictation } from '../../ui/components/SettingsView/features/Dictation';

export const DictationSection = () => (
  <Box is='form'>
    <FieldGroup>
      <Dictation />
    </FieldGroup>
  </Box>
);
