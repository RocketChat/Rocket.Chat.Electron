// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/blocks/NestedListsBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { css } from '@rocket.chat/css-in-js';
import { Box } from '@rocket.chat/fuselage';
import type * as MessageParser from '@rocket.chat/message-parser';

import Markup from '../Markup';

// The message body strips list indentation, so nested lists win it back here.
const nestedListsStyle = css`
	padding-inline-start: 1.25rem;

	&& > ul,
	&& > ol {
		padding-block: 0;
	}
`;

type NestedListsBlockProps = {
	lists: MessageParser.NestedList[];
};

const NestedListsBlock = ({ lists }: NestedListsBlockProps) => (
	<Box className={nestedListsStyle}>
		<Markup tokens={lists} />
	</Box>
);

export default NestedListsBlock;
