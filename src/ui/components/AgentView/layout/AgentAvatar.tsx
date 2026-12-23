import { Box } from '@rocket.chat/fuselage';

import type { AgentProvider } from '../../../../agent/common';
import { AgentLogo } from '../AgentLogo';

/** The agent where a message or a room shows an avatar: its mark on a tile. */
export const AgentAvatar = ({
  provider,
  size,
  title,
}: {
  provider: AgentProvider;
  size: 'x20' | 'x36';
  title?: string;
}) => (
  <Box
    display='flex'
    alignItems='center'
    justifyContent='center'
    flexShrink={0}
    width={size}
    height={size}
    borderRadius='medium'
    borderWidth='default'
    borderColor='extra-light'
    backgroundColor='surface-neutral'
    color='default'
    title={title}
  >
    <AgentLogo provider={provider} size={size === 'x20' ? 14 : 22} />
  </Box>
);
