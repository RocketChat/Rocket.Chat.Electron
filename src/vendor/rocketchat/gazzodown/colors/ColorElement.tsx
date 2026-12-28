// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/colors/ColorElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { memo } from 'react';

export type ColorElementProps = {
	r: number;
	g: number;
	b: number;
	a: number;
};

const ColorElement = ({ r, g, b, a }: ColorElementProps) => (
	<span>
		<span
			style={{
				backgroundColor: `rgba(${r}, ${g}, ${b}, ${(a / 255) * 100}%)`,
				display: 'inline-block',
				width: '1em',
				height: '1em',
				verticalAlign: 'middle',
				marginInlineEnd: '0.5em',
			}}
		/>
		rgba({r}, {g}, {b}, {(a / 255) * 100}%)
	</span>
);

export default memo(ColorElement);
