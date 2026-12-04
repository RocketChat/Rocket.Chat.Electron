import { Box, Icon, Throbber } from '@rocket.chat/fuselage';
import type { TFunction } from 'i18next';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentEntry } from '../../../agent/common';
import type { RootState } from '../../../store/rootReducer';
import { highlightToolInput } from './codeHighlight';
import { Details } from './styles';
import { formatToolDuration, toolLabel } from './toolLabel';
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
  const { t, i18n } = useTranslation();
  const data = (entry.data ?? {}) as ToolData;
  const isFailed = data.status === 'failed';
  const servers = useSelector(({ servers }: RootState) => servers);
  const label = useMemo(
    () =>
      toolLabel(
        entry.text,
        data.input,
        servers.map(({ url }) => url),
        data.room
      ),
    [entry.text, data.input, servers, data.room]
  );
  // highlight.js escapes the text it colors, so its HTML is safe to set.
  const inputHtml = useMemo(
    () => (data.input ? highlightToolInput(data.input) : null),
    [data.input]
  );
  const duration =
    data.startedAt !== undefined && data.endedAt !== undefined
      ? formatToolDuration(data.endedAt - data.startedAt, i18n.language)
      : undefined;
  return (
    // A failure opens with its error in view.
    <Details open={isFailed && !!data.error}>
      <summary>
        {toolStatusIcon(data.status, t)}
        <Box
          fontScale='c2'
          color={isFailed ? 'danger' : 'default'}
          withTruncatedText
          flexGrow={1}
        >
          {label
            ? t(`agent.tool.label.${label.key}`, label.values)
            : entry.text}
        </Box>
        {isFailed && (
          <Box fontScale='c1' color='danger' flexShrink={0}>
            {t('agent.tool.failed')}
          </Box>
        )}
        {duration && (
          <Box fontScale='c1' color='hint' flexShrink={0}>
            {duration}
          </Box>
        )}
      </summary>
      {inputHtml ? (
        <pre className='hljs' dangerouslySetInnerHTML={{ __html: inputHtml }} />
      ) : (
        data.input && <pre>{data.input}</pre>
      )}
      {isFailed && data.error && (
        <Box
          marginBlockStart={4}
          padding={8}
          borderRadius='medium'
          backgroundColor='tint'
          borderInlineStartWidth='medium'
          borderInlineStartStyle='solid'
          borderInlineStartColor='stroke-error'
          color='danger'
        >
          <Box fontScale='c2'>{t('agent.tool.error')}</Box>
          <Box
            is='pre'
            fontScale='c1'
            marginBlock={0}
            style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
          >
            {data.error}
          </Box>
        </Box>
      )}
    </Details>
  );
};
