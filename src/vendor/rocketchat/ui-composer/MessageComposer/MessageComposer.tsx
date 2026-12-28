// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposer.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Box } from '@rocket.chat/fuselage';
import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { forwardRef } from 'react';

export type MessageComposerProps = Omit<HTMLAttributes<HTMLElement>, 'is'> & {
	children: ReactNode;
	is?: ElementType<any>;
	variant?: 'default' | 'error' | 'editing';
};

const MessageComposer = forwardRef<HTMLElement, MessageComposerProps>(function MessageComposer({ variant, ...props }, ref) {
	return (
		<Box
			rcx-input-box__wrapper
			marginBlockStart={2}
			backgroundColor={variant === 'editing' ? 'status-background-warning-2' : undefined}
			ref={ref}
			role='group'
			display='flex'
			flexDirection='column'
			overflow='hidden'
			padding={0}
			{...props}
		/>
	);
});

export default MessageComposer;
