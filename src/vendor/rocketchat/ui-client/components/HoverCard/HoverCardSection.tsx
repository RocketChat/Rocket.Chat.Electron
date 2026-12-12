// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/HoverCard/HoverCardSection.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

export type HoverCardSectionProps = {
	/** A secondary section below the first one: tinted and separated by a top border. */
	tinted?: boolean;
	children: ReactNode;
};

const HoverCardSection = ({ tinted = false, children }: HoverCardSectionProps) => (
	<Box
		display='flex'
		flexDirection='column'
		paddingBlock='x16'
		paddingInline='x16'
		{...(tinted && { backgroundColor: 'tint', borderBlockStartWidth: 'default', borderBlockStartColor: 'stroke-extra-light' })}
	>
		{children}
	</Box>
);

export default HoverCardSection;
