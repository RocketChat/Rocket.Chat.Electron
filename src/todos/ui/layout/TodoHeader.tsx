import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** The fields over the views: they keep the gutter of the search over the conversations. */
export const TodoHeader = ({ children }: { children: ReactNode }) => (
  <Box
    display='flex'
    flexDirection='column'
    flexShrink={0}
    gap={8}
    paddingInline={16}
    paddingBlockStart={16}
    paddingBlockEnd={8}
  >
    {children}
  </Box>
);
