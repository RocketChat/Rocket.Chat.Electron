// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/UserCard/UserCardRole.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Tag } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

export type UserCardRoleProps = { children: ReactNode };

const UserCardRole = ({ children }: UserCardRoleProps) => <Tag medium>{children}</Tag>;

export default UserCardRole;
