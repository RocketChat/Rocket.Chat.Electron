import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/**
 * A row of the header over the list: the field takes the free width, and the action
 * beside it keeps its own width.
 */
export const TodoToolbar = ({
  field,
  action,
}: {
  field: ReactNode;
  action?: ReactNode;
}) => (
  <Box display='flex' alignItems='center' gap={8}>
    <Box display='flex' flexGrow={1} minWidth={0}>
      {field}
    </Box>
    {action && <Box flexShrink={0}>{action}</Box>}
  </Box>
);
