// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/mentions/PreviewChannelMentionElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { memo } from 'react';

export type PreviewChannelMentionElementProps = {
	mention: string;
};

const PreviewChannelMentionElement = ({ mention }: PreviewChannelMentionElementProps) => <>#{mention}</>;

export default memo(PreviewChannelMentionElement);
