import { Icon } from '@rocket.chat/fuselage';

import { ActivityDot, ActivityGlyph } from './styles';

type AgentActivityGlyphProps = {
  size: 'x16' | 'x24';
  working?: boolean;
  unread?: boolean;
};

/** The agent's stars, with what it is doing: pulsing while it works, a dot for an unread answer. */
export const AgentActivityGlyph = ({
  size,
  working = false,
  unread = false,
}: AgentActivityGlyphProps) => (
  <ActivityGlyph data-working={working}>
    <Icon name='stars' size={size} />
    {unread && <ActivityDot size={size === 'x16' ? 6 : 8} />}
  </ActivityGlyph>
);
