import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The rows over the list: the add field, the list filter and the views. */
export const TodoHeader = ({ children }: { children: ReactNode }) => (
  <Box
    display='flex'
    flexDirection='column'
    gap={8}
    paddingInline={16}
    paddingBlock={12}
  >
    {children}
  </Box>
);
