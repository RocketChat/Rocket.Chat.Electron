// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/emoji/EmojiElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';
import { memo } from 'react';

import Emoji from './Emoji';

export type EmojiElementProps = MessageParser.Emoji;

const EmojiElement = (emoji: EmojiElementProps) => <Emoji {...emoji} />;

export default memo(EmojiElement);
