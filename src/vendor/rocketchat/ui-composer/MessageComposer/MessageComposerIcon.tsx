// Copied from RocketChat/Rocket.Chat packages/ui-composer/src/MessageComposer/MessageComposerIcon.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Icon } from '@rocket.chat/fuselage';
import type { Keys } from '@rocket.chat/icons';
import type { HTMLAttributes } from 'react';

export type MessageComposerIconProps = { name: Keys } & Omit<HTMLAttributes<HTMLElement>, 'is' | 'color'>;

const MessageComposerIcon = ({ name, ...props }: MessageComposerIconProps) => <Icon name={name} size='x20' {...props} />;

export default MessageComposerIcon;
