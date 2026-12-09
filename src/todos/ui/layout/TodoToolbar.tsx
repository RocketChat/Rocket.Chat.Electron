import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/**
 * A row of fields over the list: the field takes the free width, and the actions beside
 * it keep their own. In a narrow list the actions move to a line of their own.
 */
export const TodoToolbar = ({
  field,
  actions,
}: {
  field: ReactNode;
  actions?: ReactNode;
}) => (
  <Box display='flex' alignItems='center' flexWrap='wrap' gap={8}>
    <Box display='flex' flexGrow={1} minWidth={0}>
      {field}
    </Box>
    {actions && (
      <Box display='flex' alignItems='center' flexShrink={0} gap={8}>
        {actions}
      </Box>
    )}
  </Box>
);
