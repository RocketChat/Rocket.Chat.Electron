import { Box, IconButton } from '@rocket.chat/fuselage';
import { useContext, useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentScheduledMessage } from '../../../agent/common';
import { scheduledTime } from './scheduledTime';
import { Hour12Context } from './useAccountUser';

/** The messages that wait for their time, and those that did not go out at it. */
export const ScheduledMessages = ({
  messages,
  onSelect,
  onCancel,
}: {
  messages: AgentScheduledMessage[];
  onSelect: (conversationId: string) => void;
  onCancel: (message: AgentScheduledMessage) => void;
}) => {
  const { t, i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const titleId = useId();
  if (!messages.length) return null;
  return (
    <Box
      flexShrink={0}
      paddingBlockEnd={8}
      borderBlockEndWidth='default'
      borderColor='extra-light'
      style={{ maxHeight: '40%', overflowY: 'auto' }}
    >
      <Box
        id={titleId}
        paddingInline={16}
        paddingBlock={4}
        fontScale='c2'
        color='hint'
      >
        {t('agent.scheduled.title')}
      </Box>
      <Box
        is='ul'
        aria-labelledby={titleId}
        margin={0}
        padding={0}
        style={{ listStyle: 'none' }}
      >
        {messages.map((message) => {
          const { conversationId, proposalId, room, text, sendAt, notSent } =
            message;
          const time = scheduledTime(sendAt, i18n.language, hour12);
          return (
            <Box
              is='li'
              key={`${conversationId}:${proposalId}`}
              display='flex'
              alignItems='center'
              gap={8}
              paddingInline={16}
              paddingBlock={4}
            >
              <Box
                is='button'
                type='button'
                flexGrow={1}
                minWidth={0}
                padding={0}
                textAlign='start'
                color='default'
                style={{ background: 'none', border: 0, cursor: 'pointer' }}
                onClick={() => onSelect(conversationId)}
              >
                <Box fontScale='c2' withTruncatedText>
                  {room}
                </Box>
                <Box fontScale='c1' color='hint' withTruncatedText>
                  {text}
                </Box>
                <Box fontScale='c1' color={notSent ? 'danger' : 'hint'}>
                  {notSent ? t('agent.scheduled.notSent', { time }) : time}
                </Box>
              </Box>
              <IconButton
                size='small'
                icon='cross'
                title={t('agent.scheduled.cancel')}
                aria-label={t('agent.scheduled.cancel')}
                onClick={() => onCancel(message)}
              />
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
