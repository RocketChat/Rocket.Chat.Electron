import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The column of the To-do list: the controls stay in place, and the rows scroll under them. */
export const TodoPane = ({ children }: { children: ReactNode }) => (
  <Box display='flex' flexDirection='column' flexGrow={1} minHeight={0}>
    {children}
  </Box>
);
