// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/blocks/HeadingBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';

import InlineElements from '../elements/InlineElements';

export type HeadingBlockProps = {
	children?: MessageParser.Inlines[];
	level?: 1 | 2 | 3 | 4;
};

const HeadingBlock = ({ children = [], level = 1 }: HeadingBlockProps) => {
	const HeadingTag = `h${level}` as const;

	return (
		<HeadingTag>
			<InlineElements>{children}</InlineElements>
		</HeadingTag>
	);
};

export default HeadingBlock;
