import { Box } from '@rocket.chat/fuselage';

import type { AgentProvider } from '../../../../agent/common';
import { AgentLogo } from '../AgentLogo';

// The colors of each company's own app icon, the same in each theme.
const TILES: Record<AgentProvider, { background: string; logo: string }> = {
  claude: { background: '#D97757', logo: '#FFFFFF' },
  codex: { background: '#FFFFFF', logo: '#000000' },
  grok: { background: '#000000', logo: '#FFFFFF' },
  opencode: { background: '#131010', logo: '#FFFFFF' },
};

/** The agent where a message or a room shows an avatar: its logo on a tile. */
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
    // The line keeps a white tile apart from a light page, and a black one from a dark page.
    borderWidth='default'
    borderColor='extra-light'
    style={{ background: TILES[provider].background }}
    title={title}
  >
    <AgentLogo
      provider={provider}
      size={size === 'x20' ? 14 : 22}
      color={TILES[provider].logo}
    />
  </Box>
);
