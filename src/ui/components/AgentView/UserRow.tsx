import { Box, Chip } from '@rocket.chat/fuselage';

import type { AgentEntry } from '../../../agent/common';
import { AttachedImages } from './AttachedImages';
import { CopyButton } from './CopyButton';
import { RevealOnHover } from './styles';

const strings = (data: unknown, key: 'links' | 'images'): string[] => {
  const list = (data as Record<string, unknown> | undefined)?.[key];
  return Array.isArray(list)
    ? list.filter((item) => typeof item === 'string')
    : [];
};

export const UserRow = ({ entry }: { entry: AgentEntry }) => (
  <RevealOnHover>
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      paddingBlock={8}
      paddingInline={12}
      borderRadius={8}
      bg='tint'
      color='default'
      fontScale='p2'
      style={{
        maxWidth: '80%',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
      }}
    >
      {strings(entry.data, 'images').length > 0 && (
        <AttachedImages images={strings(entry.data, 'images')} size={96} />
      )}
      {entry.text}
      {strings(entry.data, 'links').length > 0 && (
        <Box display='flex' flexWrap='wrap' gap={4}>
          {strings(entry.data, 'links').map((link) => (
            <Chip key={link} title={link} renderDismissSymbol={() => null}>
              {link}
            </Chip>
          ))}
        </Box>
      )}
    </Box>
    <CopyButton text={entry.text} />
  </RevealOnHover>
);
