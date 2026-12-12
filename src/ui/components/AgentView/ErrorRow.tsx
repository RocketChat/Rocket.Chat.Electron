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
    // The title is one cut line, so only the notice's short heading goes there; a failure's sentence goes in the body.
    <Callout
      type={isNotice ? 'info' : 'danger'}
      title={isNotice ? t('agent.error.notice') : undefined}
      data-agent-error={errorKind}
    >
      {isNotice ? entry.text : t(`agent.error.${errorKind}`)}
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
