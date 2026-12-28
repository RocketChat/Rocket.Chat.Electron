import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

/** One thing that carries over between conversations, with the control that stops it. */
export const AgentMemoryItem = ({
  title,
  details,
  action,
}: {
  title: string;
  details: (string | false)[];
  action: ReactNode;
}) => (
  <Box
    is='li'
    display='flex'
    alignItems='center'
    gap={8}
    width='full'
    aria-label={title}
  >
    <Box display='flex' flexDirection='column' flexGrow={1} minWidth={0}>
      <Box fontScale='p2m' withTruncatedText>
        {title}
      </Box>
      {details.map(
        (detail) =>
          detail && (
            <Box key={detail} fontScale='c1' color='hint' withTruncatedText>
              {detail}
            </Box>
          )
      )}
    </Box>
    <Box flexShrink={0}>{action}</Box>
  </Box>
);
