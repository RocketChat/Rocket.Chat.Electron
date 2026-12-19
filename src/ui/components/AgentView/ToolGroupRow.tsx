import { Box, Icon } from '@rocket.chat/fuselage';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentEntry } from '../../../agent/common';
import type { RootState } from '../../../store/rootReducer';
import { ToolRow } from './ToolRow';
import { Details } from './styles';
import { toolGroupKey, toolLabel } from './toolLabel';
import type { ToolData } from './transcript';

/** A run of successful tool calls as one row, "Read 3 rooms", that opens to show each call. */
export const ToolGroupRow = ({ tools }: { tools: AgentEntry[] }) => {
  const { t } = useTranslation();
  const servers = useSelector(({ servers }: RootState) => servers);
  const key = useMemo(() => {
    const urls = servers.map(({ url }) => url);
    return toolGroupKey(
      tools.map(({ text, data }) => {
        const { input, room } = (data ?? {}) as ToolData;
        return toolLabel(text, input, urls, room);
      })
    );
  }, [tools, servers]);
  return (
    <Details data-tool-group>
      <summary>
        <Icon
          name='circle-check'
          size='x16'
          color='status-font-on-success'
          aria-label={t('agent.tool.done')}
        />
        <Box fontScale='c1' withTruncatedText>
          {t(`agent.tool.group.${key}`, { count: tools.length })}
        </Box>
        <Icon name='chevron-down' size='x16' data-chevron />
      </summary>
      <Box
        display='flex'
        flexDirection='column'
        gap={4}
        marginBlockStart={4}
        paddingInlineStart={22}
      >
        {tools.map((entry, index) => (
          <ToolRow key={entry.ref ?? `tool-${index}`} entry={entry} />
        ))}
      </Box>
    </Details>
  );
};
