import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

type SettingGroupTitleProps = {
  children: ReactNode;
  description?: ReactNode;
  /** A control for the whole group, at the end of the heading's line. */
  action?: ReactNode;
};

/** The heading of a group of settings inside a section, with an optional line under it. */
export const SettingGroupTitle = ({
  children,
  description,
  action,
}: SettingGroupTitleProps) => (
  <Box display='flex' flexDirection='column' gap={4} marginBlockEnd='x16'>
    <Box display='flex' alignItems='center' justifyContent='space-between'>
      <Box is='h2' fontScale='h4' color='default'>
        {children}
      </Box>
      {action}
    </Box>
    {description && (
      <Box fontScale='p2' color='hint'>
        {description}
      </Box>
    )}
  </Box>
);
