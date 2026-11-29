import { Icon } from '@rocket.chat/fuselage';

import { ActivityDot, ActivityGlyph } from './styles';

type AgentActivityGlyphProps = {
  size: 'x16' | 'x24';
  working?: boolean;
  waiting?: boolean;
  unread?: boolean;
};

/**
 * The agent's stars, with what it is doing: pulsing while it works, flashing while it
 * waits for the user, a dot for an unread answer.
 */
export const AgentActivityGlyph = ({
  size,
  working = false,
  waiting = false,
  unread = false,
}: AgentActivityGlyphProps) => (
  <ActivityGlyph data-working={working && !waiting} data-waiting={waiting}>
    <Icon name='stars' size={size} />
    {unread && <ActivityDot size={size === 'x16' ? 6 : 8} />}
  </ActivityGlyph>
);
