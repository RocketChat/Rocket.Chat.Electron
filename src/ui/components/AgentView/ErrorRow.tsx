import { Box, Button, ButtonGroup, Callout, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type {
  AgentEntry,
  AgentErrorKind,
  AgentProvider,
} from '../../../agent/common';
import { AGENT_PROVIDERS, AGENT_PROVIDER_NAMES } from '../../../agent/common';
import { Details } from './styles';

// The failures that the same prompt can get past; the others need a change outside the conversation.
const RETRY_KINDS: AgentErrorKind[] = [
  'network',
  'rateLimit',
  'model',
  'other',
];

// The texts that name the agent of the conversation; the other texts name no agent.
const NAMED_KINDS: AgentErrorKind[] = [
  'login',
  'model',
  'network',
  'rateLimit',
];

/**
 * A failure in plain words, with what to do; the raw text waits behind "Details".
 * A notice from the agent tools is not a failure: it shows its own plain text.
 */
export const ErrorRow = ({
  entry,
  agent,
  onRetry,
  onChooseModel,
}: {
  entry: AgentEntry;
  /** The agent of the conversation, which the text names. */
  agent: AgentProvider;
  /** Sends the failed prompt again; set only for the last answer. */
  onRetry?: () => void;
  onChooseModel?: () => void;
}) => {
  const { t } = useTranslation();
  const { errorKind = 'other' } = (entry.data ?? {}) as {
    errorKind?: AgentErrorKind;
  };
  const isNotice = errorKind === 'notice';
  // An unknown or removed agent has no name, so its failure gets the text that names none.
  const agentName = AGENT_PROVIDERS.includes(agent)
    ? AGENT_PROVIDER_NAMES[agent]
    : undefined;
  const textKind =
    agentName || !NAMED_KINDS.includes(errorKind) ? errorKind : 'other';
  const canRetry = onRetry && RETRY_KINDS.includes(errorKind);
  return (
    // The title is one cut line, so only the notice's short heading goes there; a failure's sentence goes in the body.
    <Callout
      type={isNotice ? 'info' : 'danger'}
      title={isNotice ? t('agent.error.notice') : undefined}
      data-agent-error={errorKind}
      actions={
        canRetry && (
          <ButtonGroup>
            {errorKind === 'model' && (
              <Button size='small' variant='secondary' onClick={onChooseModel}>
                {t('agent.error.chooseModel')}
              </Button>
            )}
            <Button size='small' variant='primary' onClick={onRetry}>
              {t('agent.error.retry')}
            </Button>
          </ButtonGroup>
        )
      }
    >
      {isNotice
        ? entry.text
        : t(`agent.error.${textKind}`, { agent: agentName })}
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
