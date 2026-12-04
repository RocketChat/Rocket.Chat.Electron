import { Box, Chip, MessageBlock, MessageBody } from '@rocket.chat/fuselage';

import type { AgentEntry, AgentPromptView } from '../../../agent/common';
import { AttachedImages } from './AttachedImages';
import { OpenViewChip } from './OpenView';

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

/** The user's prompt as the body of a message, then its images and the room or links that went with it. */
export const UserRow = ({ entry }: { entry: AgentEntry }) => {
  const images = strings(entry.data, 'images');
  const links = strings(entry.data, 'links');
  const view = viewOf(entry.data);
  return (
    <>
      {entry.text && (
        <MessageBody
          style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        >
          {entry.text}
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
              <Chip key={link} title={link} renderDismissSymbol={() => null}>
                {link}
              </Chip>
            ))}
          </Box>
        </MessageBlock>
      )}
    </>
  );
};
