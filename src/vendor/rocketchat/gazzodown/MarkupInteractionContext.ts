// Copied from RocketChat/Rocket.Chat packages/gazzodown/src/MarkupInteractionContext.ts at e206626ed35f1f72b23fc00418ae5054187b3340.
// Do not edit: run scripts/sync-core-ui.mjs sync to update.
import type { MessageMention } from '../shims/core-typings';
import type * as MessageParser from '@rocket.chat/message-parser';
import type { AriaAttributes, FormEvent, UIEvent } from 'react';
import { createContext } from 'react';

export type UserMention = MessageMention;
export type ChannelMention = MessageMention;

type MarkupInteractionContextValue = {
	detectEmoji?: (text: string) => { name: string; className: string; image?: string; content: string }[];
	highlightRegex?: () => RegExp;
	markRegex?: () => RegExp;
	onTaskChecked?: (task: MessageParser.Task) => ((e: FormEvent) => void) | undefined;
	resolveUserMention?: (mention: string) => MessageMention | undefined;
	onUserMentionClick?: (mentionedUser: MessageMention) => ((e: UIEvent) => void) | undefined;
	onUserMentionHover?: (mentionedUser: MessageMention) => ((e: UIEvent) => void) | undefined;
	resolveChannelMention?: (mention: string) => MessageMention | undefined;
	onChannelMentionClick?: (mentionedChannel: MessageMention) => ((e: UIEvent) => void) | undefined;
	convertAsciiToEmoji?: boolean;
	useEmoji?: boolean;
	useRealName?: boolean;
	isMobile?: boolean;
	ownUserId?: string | null;
	showMentionSymbol?: boolean;
	triggerProps?: AriaAttributes;
	language?: string;
};

export const MarkupInteractionContext = createContext<MarkupInteractionContextValue>({});
