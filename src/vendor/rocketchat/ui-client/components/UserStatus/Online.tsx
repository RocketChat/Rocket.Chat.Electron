// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/UserStatus/Online.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type { UserStatusProps } from './UserStatus';
import UserStatus from './UserStatus';

export type OnlineProps = Omit<UserStatusProps, 'status'>;

function Online(props: OnlineProps) {
	return <UserStatus status='online' {...props} />;
}

export default Online;
