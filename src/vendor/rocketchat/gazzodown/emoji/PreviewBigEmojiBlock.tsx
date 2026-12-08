// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/emoji/PreviewBigEmojiBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';

import PreviewEmojiElement from './PreviewEmojiElement';

export type PreviewBigEmojiBlockProps = {
	emoji: MessageParser.Emoji[];
};

const PreviewBigEmojiBlock = ({ emoji }: PreviewBigEmojiBlockProps) => (
	<>
		{emoji.map((emoji, index) => (
			<PreviewEmojiElement key={index} {...emoji} />
		))}
	</>
);

export default PreviewBigEmojiBlock;
