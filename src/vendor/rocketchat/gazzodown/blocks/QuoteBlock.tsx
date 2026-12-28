// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/blocks/QuoteBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';

import ParagraphBlock from './ParagraphBlock';

export type QuoteBlockProps = {
	children: MessageParser.Paragraph[];
};

const QuoteBlock = ({ children }: QuoteBlockProps) => (
	<blockquote>
		{children.map((paragraph, index) => (
			<ParagraphBlock key={index}>{paragraph.value}</ParagraphBlock>
		))}
	</blockquote>
);

export default QuoteBlock;
