import { Box, FieldGroup } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useId } from 'react';

type SettingSubsectionProps = {
  title: ReactNode;
  children: ReactNode;
};

/** A titled part of a long group of settings. Its title names the fields for screen readers. */
export const SettingSubsection = ({
  title,
  children,
}: SettingSubsectionProps) => {
  const titleId = useId();
  return (
    <Box display='flex' flexDirection='column' gap={8}>
      <Box is='h3' id={titleId} fontScale='h5' color='default'>
        {title}
      </Box>
      <FieldGroup aria-labelledby={titleId}>{children}</FieldGroup>
    </Box>
  );
};
