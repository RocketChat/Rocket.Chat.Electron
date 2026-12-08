// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposerSkeleton.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Skeleton, Box } from '@rocket.chat/fuselage';

import { MessageComposer, MessageComposerToolbar } from './';

const MessageComposerSkeleton = () => (
	<MessageComposer>
		<Box width='100%' display='flex' alignItems='center' height='x52' paddingInline={12}>
			<Skeleton width='100%' height={36} />
		</Box>
		<MessageComposerToolbar height={36} />
	</MessageComposer>
);

export default MessageComposerSkeleton;
