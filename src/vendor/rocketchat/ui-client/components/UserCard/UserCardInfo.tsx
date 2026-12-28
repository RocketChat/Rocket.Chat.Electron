// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/UserCard/UserCardInfo.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Box } from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';

const UserCardInfo = (props: ComponentProps<typeof Box>) => (
	<Box marginBlock={8} is='span' fontScale='p2' color='hint' withTruncatedText {...props} />
);

export default UserCardInfo;
