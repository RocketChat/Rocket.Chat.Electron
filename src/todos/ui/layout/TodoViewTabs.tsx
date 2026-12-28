import { css } from '@rocket.chat/css-in-js';
import { Box, Tabs } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

// All five views fit the narrowest agent panel; longer labels scroll sideways.
const compactTabs = css`
  .rcx-tabs__wrapper {
    margin-inline: 12px;
  }
  .rcx-tabs__item {
    margin-inline: 4px;
    font-size: 0.875rem;
  }
`;

/** The switch between the views of the To-do list. */
export const TodoViewTabs = ({ children }: { children: ReactNode }) => (
  <Box className={compactTabs} flexShrink={0}>
    <Tabs>{children}</Tabs>
  </Box>
);
