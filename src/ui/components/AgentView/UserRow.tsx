import { Box, Chip } from '@rocket.chat/fuselage';

import type { AgentEntry } from '../../../agent/common';

const userLinks = (data: unknown): string[] => {
  const links = (data as { links?: unknown } | undefined)?.links;
  return Array.isArray(links)
    ? links.filter((link) => typeof link === 'string')
    : [];
};

export const UserRow = ({ entry }: { entry: AgentEntry }) => (
  <Box display='flex' justifyContent='flex-end'>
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
      {entry.text}
      {userLinks(entry.data).length > 0 && (
        <Box display='flex' flexWrap='wrap' gap={4}>
          {userLinks(entry.data).map((link) => (
            <Chip key={link} title={link} renderDismissSymbol={() => null}>
              {link}
            </Chip>
          ))}
        </Box>
      )}
    </Box>
  </Box>
);
