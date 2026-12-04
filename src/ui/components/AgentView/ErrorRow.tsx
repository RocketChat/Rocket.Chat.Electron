import { Box, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentEntry, AgentErrorKind } from '../../../agent/common';
import { Details } from './styles';

/**
 * A failure in plain words, with what to do; the raw text waits behind "Details".
 * A notice from the agent tools is not a failure: it shows its own plain text.
 */
export const ErrorRow = ({ entry }: { entry: AgentEntry }) => {
  const { t } = useTranslation();
  const { errorKind = 'other' } = (entry.data ?? {}) as {
    errorKind?: AgentErrorKind;
  };
  const isNotice = errorKind === 'notice';
  return (
    <Box
      padding={8}
      borderRadius='medium'
      backgroundColor='tint'
      borderInlineStartWidth='medium'
      borderInlineStartStyle='solid'
      borderInlineStartColor={isNotice ? 'stroke-medium' : 'stroke-error'}
      data-agent-error={errorKind}
    >
      <Box display='flex' alignItems='flex-start' gap={6}>
        <Icon
          name={isNotice ? 'info-circled' : 'error-circle'}
          size='x16'
          color={isNotice ? 'hint' : 'danger'}
        />
        <Box fontScale='p2' color='default' flexGrow={1}>
          {t(`agent.error.${errorKind}`)}
          {isNotice && (
            <Box fontScale='p2' color='hint' marginBlockStart={4}>
              {entry.text}
            </Box>
          )}
        </Box>
      </Box>
      {entry.text && !isNotice && (
        <Details>
          <summary>
            <Box fontScale='c1' paddingInlineStart={22}>
              {t('agent.error.details')}
            </Box>
            <Icon name='chevron-down' size='x16' data-chevron />
          </summary>
          <pre>{entry.text}</pre>
        </Details>
      )}
    </Box>
  );
};
