// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/UserCard/UserCardAction.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Button } from '@rocket.chat/fuselage';
import type { ComponentProps, ReactNode } from 'react';

export type UserCardActionProps = { label?: ReactNode } & ComponentProps<typeof Button>;

// Actions keep their icon next to the label — the redesign added the label,
// it did not drop the icon. Each action brings its own (data-driven per action).
const UserCardAction = ({ label, icon, ...props }: UserCardActionProps) => (
	<Button icon={icon} size='small' {...props}>
		{label}
	</Button>
);

export default UserCardAction;
