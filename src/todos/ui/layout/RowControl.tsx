import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/**
 * A control inside a row whose link covers the whole row: it lifts the control above the
 * link, so a click reaches the control instead of opening the message.
 */
export const RowControl = ({ children }: { children: ReactNode }) => (
  <Box position='relative' zIndex={1} display='flex' alignItems='center'>
    {children}
  </Box>
);
