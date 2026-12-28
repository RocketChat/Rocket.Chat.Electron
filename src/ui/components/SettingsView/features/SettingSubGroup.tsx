import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

type SettingSubGroupProps = {
  /** The name of the group for screen readers, usually the label of the setting above it. */
  label: string;
  children: ReactNode;
};

/**
 * Settings that belong to the setting above them, indented under it, so that
 * the reader sees where they end.
 */
export const SettingSubGroup = ({ label, children }: SettingSubGroupProps) => (
  <Box
    role='group'
    aria-label={label}
    display='flex'
    flexDirection='column'
    gap={24}
    marginBlockStart={12}
    paddingInlineStart={16}
    borderInlineStartWidth='medium'
    borderInlineStartStyle='solid'
    borderInlineStartColor='extra-light'
  >
    {children}
  </Box>
);
