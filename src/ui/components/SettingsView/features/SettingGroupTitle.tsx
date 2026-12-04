import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

type SettingGroupTitleProps = {
  children: ReactNode;
  description?: ReactNode;
};

/** The heading of a group of settings inside a section, with an optional line under it. */
export const SettingGroupTitle = ({
  children,
  description,
}: SettingGroupTitleProps) => (
  <Box display='flex' flexDirection='column' gap={4} marginBlockEnd='x16'>
    <Box is='h2' fontScale='h4' color='default'>
      {children}
    </Box>
    {description && (
      <Box fontScale='p2' color='hint'>
        {description}
      </Box>
    )}
  </Box>
);
