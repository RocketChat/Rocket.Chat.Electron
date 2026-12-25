import { Box, Button, ButtonGroup, Icon } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentActionProposal, AgentEntry } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';

type ActionRowProps = {
  entry: AgentEntry;
  conversationId: string | null;
};

/** A workspace action that the agent asked for; it runs only when the user approves it. */
export const ActionRow = ({ entry, conversationId }: ActionRowProps) => {
  const { t } = useTranslation();
  const [isBusy, setIsBusy] = useState(false);
  const action = entry.data as AgentActionProposal;
  const actionId = (entry.ref ?? '').replace(/^action:/, '');
  const title = t(`agent.action.titles.${action.tool}`, {
    defaultValue: action.title,
  });
  // A deletion cannot be undone, so its button says what it does.
  const isDeletion = action.tool === 'delete_message';
  const isOpen = action.status === 'proposed' || action.status === 'failed';

  // The card shows the stored result, also when the app refuses the action.
  const answer = (channel: 'agent/approve-action' | 'agent/deny-action') => {
    if (!conversationId || !isOpen) return;
    setIsBusy(true);
    invoke(channel, conversationId, actionId)
      .catch(() => undefined)
      .finally(() => setIsBusy(false));
  };

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={8}
      padding={12}
      borderRadius='medium'
      borderWidth='default'
      borderColor='light'
    >
      <Box display='flex' alignItems='center' gap={6} fontScale='p2b'>
        <Icon name='shield' size='x16' />
        <Box minWidth={0} style={{ overflowWrap: 'anywhere' }}>
          {title}
        </Box>
      </Box>
      {/* All of what runs shows here, so a long value scrolls instead of being cut. */}
      <Box
        role='group'
        aria-label={title}
        tabIndex={0}
        style={{ maxHeight: 240, overflowY: 'auto' }}
      >
        <Box
          is='dl'
          display='grid'
          marginBlock={0}
          fontScale='c1'
          style={{ gridTemplateColumns: 'auto 1fr', columnGap: 12, rowGap: 4 }}
        >
          {[
            ...(action.room
              ? [{ label: t('agent.action.room'), value: action.room }]
              : []),
            ...action.details,
          ].map(({ label, value }) => (
            <Box key={label} display='contents'>
              <Box is='dt' color='hint'>
                {label}
              </Box>
              <Box
                is='dd'
                margin={0}
                style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}
              >
                {value}
              </Box>
            </Box>
          ))}
        </Box>
      </Box>
      {action.status === 'failed' && (
        <Box fontScale='c1' color='danger' style={{ overflowWrap: 'anywhere' }}>
          {t('agent.action.failed', { error: action.error })}
        </Box>
      )}
      {isOpen ? (
        <ButtonGroup wrap>
          <Button
            size='small'
            variant={isDeletion ? 'danger' : 'primary'}
            disabled={isBusy || !conversationId}
            onClick={() => answer('agent/approve-action')}
          >
            {action.status === 'failed'
              ? t('agent.action.retry')
              : t(
                  isDeletion
                    ? 'agent.deleteDialog.delete'
                    : 'agent.action.approve'
                )}
          </Button>
          <Button
            size='small'
            variant='secondary'
            disabled={isBusy || !conversationId}
            onClick={() => answer('agent/deny-action')}
          >
            {t('agent.action.deny')}
          </Button>
        </ButtonGroup>
      ) : (
        <Box fontScale='c1' color='hint'>
          {action.status === 'done'
            ? action.result
            : t(`agent.action.${action.status}`)}
        </Box>
      )}
    </Box>
  );
};
