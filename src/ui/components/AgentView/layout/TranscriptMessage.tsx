import {
  Box,
  Message,
  MessageContainer,
  MessageHeader,
  MessageName,
  MessageNameContainer,
  MessageRole,
  MessageRoles,
  MessageTimestamp,
  MessageToolbar,
  MessageToolbarWrapper,
  MessageUsername,
} from '@rocket.chat/fuselage';
import type { ReactNode } from 'react';
import { useContext } from 'react';
import { useTranslation } from 'react-i18next';

import { clockTime } from '../../../utils/chatListTime';
import { Hour12Context } from '../useAccountUser';

type TranscriptMessageProps = {
  avatar: ReactNode;
  name: string | undefined;
  /** Shows after the name. */
  username?: string;
  role?: string;
  createdAt: number;
  /** A follow-up of the same author shows no avatar and no header, as in a room. */
  sequential: boolean;
  /** The actions that show while the pointer is over the message. */
  actions?: ReactNode;
  children: ReactNode;
};

/**
 * A transcript row laid out as a message of the workspace: name, time, then the content. The
 * avatar is small and in the line of the name, so the content has the whole width of the panel.
 */
export const TranscriptMessage = ({
  avatar,
  name,
  username,
  role,
  createdAt,
  sequential,
  actions,
  children,
}: TranscriptMessageProps) => {
  const { i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const time = new Date(createdAt);
  return (
    <Message sequential={sequential}>
      <MessageContainer>
        {!sequential && (
          <MessageHeader>
            {avatar}
            {name && (
              <MessageNameContainer>
                <MessageName>{name}</MessageName>
                {username && (
                  <>
                    {' '}
                    <MessageUsername>@{username}</MessageUsername>
                  </>
                )}
              </MessageNameContainer>
            )}
            {role && (
              <MessageRoles>
                <MessageRole>{role}</MessageRole>
              </MessageRoles>
            )}
            <MessageTimestamp
              title={time.toLocaleString(i18n.language, { hour12 })}
            >
              {clockTime(createdAt, i18n.language, hour12)}
            </MessageTimestamp>
          </MessageHeader>
        )}
        <Box
          display='flex'
          flexDirection='column'
          gap={4}
          minWidth={0}
          // The avatar fills the line of the name, so a card below needs room of its own.
          paddingBlockStart={sequential ? undefined : 6}
        >
          {children}
        </Box>
      </MessageContainer>
      {actions && (
        <MessageToolbarWrapper>
          <MessageToolbar>{actions}</MessageToolbar>
        </MessageToolbarWrapper>
      )}
    </Message>
  );
};
