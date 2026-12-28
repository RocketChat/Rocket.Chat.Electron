// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/UserCard/UserCardRoles.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Box } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

export type UserCardRolesProps = { children: ReactNode };

const UserCardRoles = ({ children }: UserCardRolesProps) => (
	<Box display='flex' flexWrap='wrap' gap='x4'>
		{children}
	</Box>
);

export default UserCardRoles;
