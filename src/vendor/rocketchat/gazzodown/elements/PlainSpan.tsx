// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/elements/PlainSpan.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { Fragment, memo, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { MarkupInteractionContext } from '../MarkupInteractionContext';

export type PlainSpanProps = {
	text: string;
};

const PlainSpan = ({ text }: PlainSpanProps) => {
	const { t } = useTranslation();
	const { highlightRegex, markRegex } = useContext(MarkupInteractionContext);

	const content = useMemo(() => {
		if (highlightRegex) {
			const chunks = text.split(highlightRegex());
			const head = chunks.shift() ?? '';

			return (
				<>
					<>{head}</>
					{chunks.map((chunk, i) => {
						if (i % 2 === 0) {
							return (
								<mark title={t('Highlighted_chosen_word')} key={i} className='highlight-text'>
									{chunk}
								</mark>
							);
						}

						return <Fragment key={i}>{chunk}</Fragment>;
					})}
				</>
			);
		}

		if (markRegex) {
			const chunks = text.split(markRegex());
			const head = chunks.shift() ?? '';

			return (
				<>
					<>{head}</>
					{chunks.map((chunk, i) => {
						if (i % 2 === 0) {
							return <mark key={i}>{chunk}</mark>;
						}

						return <Fragment key={i}>{chunk}</Fragment>;
					})}
				</>
			);
		}

		return text;
	}, [highlightRegex, markRegex, text, t]);

	return <>{content}</>;
};

export default memo(PlainSpan);
