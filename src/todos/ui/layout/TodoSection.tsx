import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The rows of the selected view, with the space the list keeps around them. */
export const TodoSection = ({ children }: { children: ReactNode }) => (
  <Box paddingInline={8} paddingBlockEnd={8}>
    {children}
  </Box>
);
