import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** A group of rows, with the space the list keeps between groups. */
export const TodoSection = ({ children }: { children: ReactNode }) => (
  <Box paddingInline={8} paddingBlockEnd={8}>
    {children}
  </Box>
);
