import { Box, Button, ButtonGroup, Icon } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { AgentEntry } from '../../../agent/common';
import type { PermissionData } from './transcript';
import { permissionRequestId, sortPermissionOptions } from './transcript';

type PermissionRowProps = {
  entry: AgentEntry;
  isResponding: boolean;
  onRespond: (requestId: string, optionId: string | null) => void;
};

/** The agent's question and its answers as buttons, like the actions of an app's message. */
export const PermissionRow = ({
  entry,
  isResponding,
  onRespond,
}: PermissionRowProps) => {
  const { t } = useTranslation();
  const data = (entry.data ?? {}) as PermissionData;
  const requestId = permissionRequestId(entry.ref);
  const isWaiting = data.status === 'waiting' && requestId !== null;
  const chosen = data.options?.find(({ kind }) => kind === data.status);

  return (
    <Box display='flex' flexDirection='column' gap={8}>
      <Box
        display='flex'
        alignItems='center'
        gap={6}
        fontScale='p2'
        color='default'
      >
        <Icon name='shield' size='x16' />
        <Box minWidth={0} style={{ overflowWrap: 'anywhere' }}>
          {entry.text}
        </Box>
      </Box>
      {isWaiting ? (
        <ButtonGroup wrap>
          {sortPermissionOptions(data.options ?? []).map((option) => (
            <Button
              key={option.optionId}
              size='small'
              variant={option.kind === 'allow_once' ? 'primary' : 'secondary'}
              disabled={isResponding}
              onClick={() => onRespond(requestId, option.optionId)}
            >
              {option.name}
            </Button>
          ))}
        </ButtonGroup>
      ) : (
        <Box fontScale='c1' color='hint'>
          {chosen
            ? t('agent.permission.answered', { option: chosen.name })
            : t('agent.permission.cancelled')}
        </Box>
      )}
    </Box>
  );
};
