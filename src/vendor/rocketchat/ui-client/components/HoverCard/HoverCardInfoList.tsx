// Copied from RocketChat/Rocket.Chat packages/ui-client/src/components/HoverCard/HoverCardInfoList.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { ItemGroup } from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';

export type HoverCardInfoListProps = { children: ReactNode };

const HoverCardInfoList = ({ children }: HoverCardInfoListProps) => <ItemGroup is='ul'>{children}</ItemGroup>;

export default HoverCardInfoList;
