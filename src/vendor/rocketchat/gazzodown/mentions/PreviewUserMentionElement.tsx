// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/mentions/PreviewUserMentionElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { memo } from 'react';

export type PreviewUserMentionElementProps = {
	mention: string;
};

const PreviewUserMentionElement = ({ mention }: PreviewUserMentionElementProps) => <>@{mention}</>;

export default memo(PreviewUserMentionElement);
