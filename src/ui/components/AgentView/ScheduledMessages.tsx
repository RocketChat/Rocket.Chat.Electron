import { Box, IconButton } from '@rocket.chat/fuselage';
import { useContext, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentScheduledMessage } from '../../../agent/common';
import { SendLaterPicker } from './SendLaterPicker';
import { scheduledTime } from './scheduledTime';
import { Hour12Context } from './useAccountUser';

/** The messages that wait for their time, and those that did not go out at it. */
export const ScheduledMessages = ({
  messages,
  onSelect,
  onCancel,
  onChangeTime,
}: {
  messages: AgentScheduledMessage[];
  onSelect: (conversationId: string) => void;
  onCancel: (message: AgentScheduledMessage) => void;
  onChangeTime: (message: AgentScheduledMessage, sendAt: number) => void;
}) => {
  const { t, i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const titleId = useId();
  const [changingKey, setChangingKey] = useState<string | null>(null);
  const changeButton = useRef<HTMLElement | null>(null);
  const closePicker = () => {
    setChangingKey(null);
    changeButton.current?.focus();
  };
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
          const key = `${conversationId}:${proposalId}`;
          // A missed message gets its new time on its card, where an unsent edit of it shows.
          const isChanging = key === changingKey && !notSent;
          return (
            <Box is='li' key={key} paddingInline={16} paddingBlock={4}>
              <Box display='flex' alignItems='center' gap={8}>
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
                    {notSent && t('agent.scheduled.notSent', { time })}
                    {/* Next to the time in the picker, the current time says which one it is. */}
                    {!notSent &&
                      (isChanging
                        ? t('agent.proposal.scheduled', { time })
                        : time)}
                  </Box>
                </Box>
                {!notSent && (
                  <IconButton
                    size='small'
                    icon='clock'
                    title={t('agent.proposal.changeTime')}
                    aria-label={t('agent.proposal.changeTime')}
                    aria-expanded={isChanging}
                    onClick={(event) => {
                      changeButton.current = event.currentTarget;
                      setChangingKey(isChanging ? null : key);
                    }}
                  />
                )}
                {/* Beside the open picker, the cross reads as "close the picker". It keeps its space, so a second click on the clock does not hit it. */}
                <IconButton
                  size='small'
                  icon='cross'
                  style={{ visibility: isChanging ? 'hidden' : undefined }}
                  title={t('agent.scheduled.cancel')}
                  aria-label={t('agent.scheduled.cancel')}
                  onClick={() => onCancel(message)}
                />
              </Box>
              {isChanging && (
                <Box paddingBlockStart={4}>
                  <SendLaterPicker
                    current={sendAt}
                    onSchedule={(next) => {
                      onChangeTime(message, next);
                      closePicker();
                    }}
                    onClose={closePicker}
                  />
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
};
