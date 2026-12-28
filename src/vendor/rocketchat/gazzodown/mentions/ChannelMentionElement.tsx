// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/mentions/ChannelMentionElement.tsx at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import { MessageHighlight } from '@rocket.chat/fuselage';
import { useButtonPattern } from '@rocket.chat/fuselage-hooks';
import { memo, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { MarkupInteractionContext } from '../MarkupInteractionContext';

export type ChannelMentionElementProps = {
	mention: string;
};

const handleChannelMention = (mention: string, withSymbol: boolean | undefined): string => (withSymbol ? `#${mention}` : mention);

const ChannelMentionElement = ({ mention }: ChannelMentionElementProps) => {
	const { t } = useTranslation();
	const { resolveChannelMention, onChannelMentionClick, showMentionSymbol } = useContext(MarkupInteractionContext);

	const resolved = useMemo(() => resolveChannelMention?.(mention), [mention, resolveChannelMention]);
	const handleClick = useMemo(() => (resolved ? onChannelMentionClick?.(resolved) : undefined), [resolved, onChannelMentionClick]);
	const buttonProps = useButtonPattern((e) => handleClick?.(e));

	if (!resolved) {
		return <>#{mention}</>;
	}

	return (
		<MessageHighlight title={t('Mentions_channel')} variant='link' clickable {...buttonProps}>
			{handleChannelMention(resolved.fname ?? mention, showMentionSymbol)}
		</MessageHighlight>
	);
};

export default memo(ChannelMentionElement);
