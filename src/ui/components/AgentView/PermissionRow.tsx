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
  const chosen =
    data.options?.find(({ optionId }) => optionId === data.chosen) ??
    data.options?.find(({ kind }) => kind === data.status);
  // A question offers several answers of one kind, in the agent's order, and none is the default.
  const isQuestion =
    (data.options ?? []).filter(({ kind }) => kind === 'allow_once').length > 1;
  // A send as the user shows its message: agents title these questions vaguely.
  const sendTitle = data.send?.text
    ? t(data.send.room ? 'agent.permission.sendTo' : 'agent.permission.send', {
        text: data.send.text,
        room: data.send.room,
      })
    : t('agent.tool.label.sendMessage');
  const title = data.send ? sendTitle : entry.text;

  return (
    <Box display='flex' flexDirection='column' gap={isWaiting ? 8 : 4}>
      <Box
        display='flex'
        alignItems='center'
        gap={6}
        // An answered question is a record, as quiet as the steps around it.
        fontScale={isWaiting ? 'p2' : 'c1'}
        color={isWaiting ? 'default' : 'hint'}
      >
        <Icon name={isQuestion ? 'help' : 'shield'} size='x16' />
        <Box minWidth={0} style={{ overflowWrap: 'anywhere' }}>
          {title}
        </Box>
      </Box>
      {data.send?.code && (
        <Box
          is='pre'
          padding={8}
          borderRadius='medium'
          backgroundColor='tint'
          fontScale='c1'
          marginBlock={0}
          style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        >
          {data.send.code}
        </Box>
      )}
      {isWaiting ? (
        <ButtonGroup wrap>
          {(isQuestion
            ? data.options ?? []
            : sortPermissionOptions(data.options ?? [])
          ).map((option) => (
            <Button
              key={option.optionId}
              size='small'
              variant={
                option.kind === 'allow_once' && !isQuestion
                  ? 'primary'
                  : 'secondary'
              }
              disabled={isResponding}
              onClick={() => onRespond(requestId, option.optionId)}
              // Agents name this answer in a long sentence: the tooltip keeps its scope.
              title={option.kind === 'allow_always' ? option.name : undefined}
            >
              {option.kind === 'allow_always'
                ? t('agent.permission.alwaysAllow')
                : option.name}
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
