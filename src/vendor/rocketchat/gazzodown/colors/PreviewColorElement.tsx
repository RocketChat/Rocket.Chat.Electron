// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/colors/PreviewColorElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { memo } from 'react';

const toHexByte = (value: number): string => value.toString(16).padStart(2, '0');

export type PreviewColorElementProps = {
	r: number;
	g: number;
	b: number;
	a: number;
};

const PreviewColorElement = ({ r, g, b, a }: PreviewColorElementProps) => {
	if (a === 255) {
		return (
			<>
				#{toHexByte(r)}
				{toHexByte(g)}
				{toHexByte(b)}
			</>
		);
	}

	return (
		<>
			#{toHexByte(r)}
			{toHexByte(g)}
			{toHexByte(b)}
			{toHexByte(a)}
		</>
	);
};

export default memo(PreviewColorElement);
