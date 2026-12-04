import { Box } from '@rocket.chat/fuselage';

import type { AgentProvider } from '../../../../agent/common';
import { AgentLogo } from '../AgentLogo';

/** The agent where a message shows its author: its logo on a tile of avatar size. */
export const AgentAvatar = ({
  provider,
  title,
}: {
  provider: AgentProvider;
  title?: string;
}) => (
  <Box
    display='flex'
    alignItems='center'
    justifyContent='center'
    flexShrink={0}
    width='x36'
    height='x36'
    borderRadius='medium'
    backgroundColor='tint'
    color='default'
    title={title}
  >
    <AgentLogo provider={provider} size={20} />
  </Box>
);
