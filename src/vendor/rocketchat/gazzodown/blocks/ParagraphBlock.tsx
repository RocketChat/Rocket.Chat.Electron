// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/blocks/ParagraphBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';

import InlineElements from '../elements/InlineElements';

export type ParagraphBlockProps = {
	children: MessageParser.Inlines[];
};

const ParagraphBlock = ({ children }: ParagraphBlockProps) => (
	<div>
		<InlineElements>{children}</InlineElements>
	</div>
);

export default ParagraphBlock;
