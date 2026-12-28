// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposerFile/MessageComposerFileGroup.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Box } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';

const MessageComposerFileGroup = ({ children, style, ...props }: ComponentProps<typeof Box>) => {
	return (
		<Box
			role='group'
			display='flex'
			width='100%'
			flexDirection='row'
			paddingInline={8}
			paddingBlockEnd={8}
			paddingBlockStart='x4'
			overflowX='auto'
			style={{ whiteSpace: 'nowrap', ...style }}
			{...props}
		>
			{children}
		</Box>
	);
};

export default MessageComposerFileGroup;
