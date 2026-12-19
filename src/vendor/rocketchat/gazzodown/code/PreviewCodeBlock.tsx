// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/code/PreviewCodeBlock.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type * as MessageParser from '@rocket.chat/message-parser';
import { useMemo } from 'react';

export type PreviewCodeBlockProps = {
	language?: string;
	lines: MessageParser.CodeLine[];
};

export const PreviewCodeBlock = ({ lines }: PreviewCodeBlockProps) => {
	const firstLine = useMemo(() => lines.find((line) => line.value.value.trim())?.value.value.trim(), [lines]);

	if (!firstLine) {
		return null;
	}

	return <>{firstLine}</>;
};

export default PreviewCodeBlock;
