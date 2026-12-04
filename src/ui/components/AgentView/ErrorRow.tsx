import { Box, Callout, Icon } from '@rocket.chat/fuselage';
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
    <Callout
      type={isNotice ? 'info' : 'danger'}
      title={t(`agent.error.${errorKind}`)}
      data-agent-error={errorKind}
    >
      {isNotice && entry.text}
      {entry.text && !isNotice && (
        <Details>
          <summary>
            <Box fontScale='c1'>{t('agent.error.details')}</Box>
            <Icon name='chevron-down' size='x16' data-chevron />
          </summary>
          <pre>{entry.text}</pre>
        </Details>
      )}
    </Callout>
  );
};
