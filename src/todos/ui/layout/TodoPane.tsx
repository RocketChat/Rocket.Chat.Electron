import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The scrolling column of the To-do list: the header, then the rows. */
export const TodoPane = ({ children }: { children: ReactNode }) => (
  <Box
    display='flex'
    flexDirection='column'
    flexGrow={1}
    minHeight={0}
    paddingBlockEnd={8}
    style={{ overflowY: 'auto' }}
  >
    {children}
  </Box>
);
