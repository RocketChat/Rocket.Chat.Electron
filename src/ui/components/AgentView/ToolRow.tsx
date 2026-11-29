import { Box, Icon, Throbber } from '@rocket.chat/fuselage';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import { Details } from './styles';
import type { ToolData } from './transcript';

const toolStatusIcon = (status: ToolData['status'], t: TFunction) => {
  if (status === 'completed') {
    return (
      <Icon
        name='circle-check'
        size='x16'
        color='status-font-on-success'
        aria-label={t('agent.tool.done')}
      />
    );
  }
  if (status === 'failed') {
    return (
      <Icon
        name='error-circle'
        size='x16'
        color='danger'
        aria-label={t('agent.tool.failed')}
      />
    );
  }
  return (
    <Box display='flex' aria-label={t('agent.tool.running')}>
      <Throbber size='x8' inheritColor />
    </Box>
  );
};

export const ToolRow = ({ entry }: { entry: AgentEntry }) => {
  const { t } = useTranslation();
  const data = (entry.data ?? {}) as ToolData;
  const isFailed = data.status === 'failed';
  return (
    <Details>
      <summary>
        {toolStatusIcon(data.status, t)}
        {/* A long command truncates; the arguments give up their room first. */}
        <Box
          fontScale='c2'
          color={isFailed ? 'danger' : 'default'}
          withTruncatedText
        >
          {entry.text}
        </Box>
        {isFailed && (
          <Box fontScale='c1' color='danger' flexShrink={0}>
            {t('agent.tool.failed')}
          </Box>
        )}
        {data.input && (
          <Box
            fontScale='c1'
            color='hint'
            withTruncatedText
            style={{ flexShrink: 100 }}
          >
            {data.input}
          </Box>
        )}
      </summary>
      {data.input && <pre>{data.input}</pre>}
    </Details>
  );
};
