// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/UserStatus/Away.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type { ComponentPropsWithoutRef } from 'react';

import UserStatus from './UserStatus';

export type AwayProps = Omit<ComponentPropsWithoutRef<typeof UserStatus>, 'status'>;

function Away(props: AwayProps) {
	return <UserStatus status='away' {...props} />;
}

export default Away;
