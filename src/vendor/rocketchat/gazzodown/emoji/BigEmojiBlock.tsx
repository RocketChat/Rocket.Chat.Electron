// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/emoji/BigEmojiBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';

import BigEmojiElement from './BigEmojiElement';

export type BigEmojiBlockProps = {
	emoji: MessageParser.Emoji[];
};

const BigEmojiBlock = ({ emoji }: BigEmojiBlockProps) => (
	<div role='presentation'>
		{emoji.map((emoji, index) => (
			<BigEmojiElement key={index} {...emoji} />
		))}
	</div>
);

export default BigEmojiBlock;
