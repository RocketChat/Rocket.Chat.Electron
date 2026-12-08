// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/emoji/useEmojiDescriptors.ts at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';
import DOMPurify from 'dompurify';
import { useContext, useMemo } from 'react';

import { MarkupInteractionContext } from '../MarkupInteractionContext';

export const useEmojiDescriptors = (emoji: MessageParser.Emoji) => {
	const { detectEmoji } = useContext(MarkupInteractionContext);

	const fallback = useMemo(() => ('unicode' in emoji ? emoji.unicode : `:${emoji.shortCode ?? emoji.value.value}:`), [emoji]);

	const sanitizedFallback = useMemo(() => DOMPurify.sanitize(fallback), [fallback]);

	const descriptors = useMemo(() => {
		const detected = detectEmoji?.(sanitizedFallback);
		return detected?.length !== 0 ? detected : undefined;
	}, [detectEmoji, sanitizedFallback]);

	return { descriptors, sanitizedFallback };
};
