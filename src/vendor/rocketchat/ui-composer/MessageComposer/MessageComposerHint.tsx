// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposerHint.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type { IconProps } from '@rocket.chat/fuselage';
import { Box, Icon, Tag } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

export type MessageComposerHintProps = {
	children: string;
	icon?: IconProps['name'];
	helperText?: ReactNode;
};

const MessageComposerHint = ({ icon, children, helperText }: MessageComposerHintProps) => (
	<Box paddingBlockStart={0} paddingBlockEnd={4} display='flex' flexDirection='row' justifyContent='space-between' alignItems='center'>
		<Tag icon={icon ? <Icon name={icon} size='x12' /> : undefined}>{children}</Tag>
		{helperText && (
			<Box fontScale='c1' color='hint'>
				{helperText}
			</Box>
		)}
	</Box>
);
export default MessageComposerHint;
