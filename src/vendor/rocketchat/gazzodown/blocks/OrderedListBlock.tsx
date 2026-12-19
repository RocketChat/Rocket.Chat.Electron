// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/blocks/OrderedListBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';

import NestedListsBlock from './NestedListsBlock';
import InlineElements from '../elements/InlineElements';

export type OrderedListBlockProps = {
	items: MessageParser.ListItem[];
};

const OrderedListBlock = ({ items }: OrderedListBlockProps) => (
	<ol>
		{items.map(({ value, number, nested }, index) => (
			<li key={index} value={number}>
				<InlineElements>{value}</InlineElements>
				{nested && <NestedListsBlock lists={nested} />}
			</li>
		))}
	</ol>
);

export default OrderedListBlock;
