import {
  Box,
  MessageBlock,
  MessageBody,
  MessageHighlight,
} from '@rocket.chat/fuselage';
import { useContext } from 'react';

import type {
  AgentEntry,
  AgentMention,
  AgentPromptInput,
  AgentPromptView,
} from '../../../agent/common';
import { AttachedImages } from './AttachedImages';
import { LinkChip } from './LinkChip';
import { mentionText } from './MentionPopup';
import { OpenViewChip } from './OpenView';
import type { Draft } from './drafts';
import { FIND_TEXT } from './findInLog';
import { RealNamesContext, splitAtMentions } from './userMentions';
import { ConversationWorkspaceContext } from './workspaceLinks';

const strings = (data: unknown, key: 'links' | 'images'): string[] => {
  const list = (data as Record<string, unknown> | undefined)?.[key];
  return Array.isArray(list)
    ? list.filter((item) => typeof item === 'string')
    : [];
};

// The open room or thread that went with the message, as the store keeps it.
const viewOf = (data: unknown): AgentPromptView | undefined => {
  const view = (data as { view?: Partial<AgentPromptView> } | undefined)?.view;
  return typeof view?.link === 'string' && typeof view.label === 'string'
    ? { link: view.link, label: view.label }
    : undefined;
};

const mentionsOf = (data: unknown): AgentMention[] => {
  const list = (data as { mentions?: unknown } | undefined)?.mentions;
  return Array.isArray(list) ? list : [];
};

/** A sent prompt as a draft, so the user can change it and send it again. */
export const draftOfPrompt = ({ text, data }: AgentEntry): Draft => ({
  text,
  links: strings(data, 'links'),
  // The text already has the quote.
  quote: null,
  images: strings(data, 'images'),
  mentions: mentionsOf(data),
});

/** A sent prompt with all that went with it, to send it again as it was. */
export const inputOfPrompt = (entry: AgentEntry): AgentPromptInput => {
  const { text, links, images, mentions } = draftOfPrompt(entry);
  return { text, links, images, mentions, view: viewOf(entry.data) };
};

/** The prompt's text, with each mention as the workspace shows it in a message. */
const PromptText = ({ entry }: { entry: AgentEntry }) => {
  const realNames = useContext(RealNamesContext);
  const mentions = new Map(
    mentionsOf(entry.data).map((mention) => [mentionText(mention), mention])
  );
  return splitAtMentions(entry.text, mentions).map((part, index) => {
    if (typeof part === 'string') return part;
    if (part.kind === 'room') {
      return (
        <MessageHighlight key={index} variant='link'>
          {part.fname || part.name}
        </MessageHighlight>
      );
    }
    return (
      <MessageHighlight key={index} variant='other'>
        {(realNames && part.name) || part.username}
      </MessageHighlight>
    );
  });
};

/** The user's prompt as the body of a message, then its images and the room or links that went with it. */
export const UserRow = ({ entry }: { entry: AgentEntry }) => {
  const images = strings(entry.data, 'images');
  const links = strings(entry.data, 'links');
  const view = viewOf(entry.data);
  const workspaceUrl = useContext(ConversationWorkspaceContext);
  return (
    <>
      {entry.text && (
        <MessageBody
          {...FIND_TEXT}
          style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        >
          <PromptText entry={entry} />
        </MessageBody>
      )}
      {images.length > 0 && (
        <MessageBlock>
          <AttachedImages images={images} size={96} />
        </MessageBlock>
      )}
      {(view || links.length > 0) && (
        <MessageBlock>
          <Box display='flex' flexWrap='wrap' gap={4}>
            {view && <OpenViewChip view={view} />}
            {links.map((link) => (
              <LinkChip key={link} link={link} workspaceUrl={workspaceUrl} />
            ))}
          </Box>
        </MessageBlock>
      )}
    </>
  );
};
