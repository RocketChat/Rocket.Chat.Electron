// Copied from RocketChat/Rocket.Chat packages/ui-avatar/src/itemMediaSize.ts at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type { AvatarProps } from '@rocket.chat/fuselage';

export type ItemMediaSizeName = 'condensed' | 'medium' | 'extended';

/**
 * The avatar size an `ItemMedia` holds at each list density, matching the sidebar view modes.
 */
export const ITEM_MEDIA_SIZE = {
	condensed: 'x20',
	medium: 'x28',
	extended: 'x36',
} as const satisfies Record<ItemMediaSizeName, AvatarProps['size']>;
