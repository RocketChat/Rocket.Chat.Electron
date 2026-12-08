// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/katex/KatexElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import katex from 'katex';
import { useMemo } from 'react';

import '../../styles/katex-dist-katex-css';

export type KatexElementProps = {
	code: string;
};

const KatexElement = ({ code }: KatexElementProps) => {
	const html = useMemo(
		() =>
			katex.renderToString(code, {
				displayMode: false,
				macros: {
					'\\href': '\\@secondoftwo',
				},
				maxSize: 100,
			}),
		[code],
	);

	return <span dangerouslySetInnerHTML={{ __html: html }} />;
};

export default KatexElement;
