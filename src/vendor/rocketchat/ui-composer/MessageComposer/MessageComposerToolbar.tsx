// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposerToolbar.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Box } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';

const MessageComposerToolbar = (props: ComponentProps<typeof Box>) => (
	<Box backgroundColor='surface-neutral' padding={4} display='flex' justifyContent='space-between' width='full' {...props} />
);

export default MessageComposerToolbar;
