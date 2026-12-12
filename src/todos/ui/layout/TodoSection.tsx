import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The rows of the selected view: they scroll, and keep clear of the views above them. */
export const TodoSection = ({ children }: { children: ReactNode }) => (
  <Box flexGrow={1} minHeight={0} paddingBlock={8} overflowY='auto'>
    {children}
  </Box>
);
