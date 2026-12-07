import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The add field over the list, aligned with the rows. */
export const TodoToolbar = ({ children }: { children: ReactNode }) => (
  <Box paddingInline={16} paddingBlock={12}>
    {children}
  </Box>
);
