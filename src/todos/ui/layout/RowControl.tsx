import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/**
 * A control inside a row whose link covers the whole row: it lifts the control above the
 * link, so a click reaches the control instead of opening the message.
 */
export const RowControl = ({
  children,
  title,
}: {
  children: ReactNode;
  /** The tooltip of a control whose own element is hidden, such as the input of a CheckBox. */
  title?: string;
}) => (
  <Box
    position='relative'
    zIndex={1}
    display='flex'
    alignItems='center'
    title={title}
  >
    {children}
  </Box>
);
