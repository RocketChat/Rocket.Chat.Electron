import { Box, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentEntry, AgentErrorKind } from '../../../agent/common';
import { Details } from './styles';

/** A failure in plain words, with what to do; the raw text waits behind "Details". */
export const ErrorRow = ({ entry }: { entry: AgentEntry }) => {
  const { t } = useTranslation();
  const { errorKind = 'other' } = (entry.data ?? {}) as {
    errorKind?: AgentErrorKind;
  };
  return (
    <Box
      p={8}
      borderRadius={4}
      bg='tint'
      borderInlineStartWidth={4}
      borderInlineStartStyle='solid'
      borderInlineStartColor='stroke-error'
      data-agent-error={errorKind}
    >
      <Box display='flex' alignItems='flex-start' gap={6}>
        <Icon name='error-circle' size='x16' color='danger' />
        <Box fontScale='p2' color='default' flexGrow={1}>
          {t(`agent.error.${errorKind}`)}
        </Box>
      </Box>
      {entry.text && (
        <Details>
          <summary>
            <Box fontScale='c1' pis={22}>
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
