import { css } from '@rocket.chat/css-in-js';
import { Box, Button, ButtonGroup, Tile } from '@rocket.chat/fuselage';
import type { SyntheticEvent } from 'react';
import { useId } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import type { AgentOAuthConsent } from '../../../agent/common';
import {
  AvatarUrlContext,
  NO_AVATAR,
} from '../../../vendor/rocketchat/shims/ui-contexts';
import { UserCard } from '../../../vendor/rocketchat/ui-client/components/UserCard';
import { UserStatus } from '../../../vendor/rocketchat/ui-client/components/UserStatus';
import { localTime } from './UserCard';

// The card has the width of a hover card; here it takes the width of the form.
// Fuselage sets that width with !important, so only !important replaces it.
const fullWidthCard = css`
  & > [role='dialog'] {
    width: 100% !important;
  }
`;

type OAuthConsentProps = {
  consent: AgentOAuthConsent;
  isAuthorizing: boolean;
  onAuthorize: () => void;
  onCancel: () => void;
};

/** The workspace's OAuth consent page (core `AuthorizationFormPage`), in the agent view. */
export const OAuthConsent = ({
  consent: { appName, user },
  isAuthorizing,
  onAuthorize,
  onCancel,
}: OAuthConsentProps) => {
  const { t, i18n } = useTranslation();
  const titleId = useId();

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    onAuthorize();
  };

  return (
    <Box
      is='form'
      onSubmit={submit}
      aria-labelledby={titleId}
      width='full'
      maxWidth={576}
      textAlign='left'
    >
      <Tile flush>
        <Box padding={40}>
          <Box is='header' marginBlockEnd={24}>
            <Box
              id={titleId}
              marginBlockEnd={8}
              fontScale='h3'
              fontWeight={800}
            >
              {t('agent.consent.title')}
            </Box>
          </Box>
          <Box is='p' fontScale='p1' marginBlockEnd={16}>
            {t('agent.consent.loggedInAs')}
          </Box>
          {/* Outside rich content: its font rule would replace the icon font of the card. */}
          <Box className={fullWidthCard}>
            <AvatarUrlContext.Provider value={() => user.avatar || NO_AVATAR}>
              <UserCard
                user={{
                  username: user.username,
                  name: user.name ?? user.username,
                  status: <UserStatus status='online' />,
                  customStatus: user.statusText ?? <></>,
                  workspaceRoles: user.roles?.join(', '),
                  localTime:
                    user.utcOffset !== undefined &&
                    localTime(user.utcOffset, i18n.language),
                }}
              />
            </AvatarUrlContext.Provider>
          </Box>
          <Box
            is='p'
            fontScale='p1'
            marginBlockStart={16}
            wordBreak='break-word'
          >
            <Trans
              i18nKey='agent.consent.warning'
              values={{ appName }}
              components={{ strong: <strong /> }}
            />
          </Box>
          <Box
            is='footer'
            marginBlockStart={24}
            display='flex'
            alignItems='center'
            justifyContent='space-between'
          >
            <ButtonGroup stretch>
              <Button type='submit' variant='primary' loading={isAuthorizing}>
                {t('agent.consent.authorize')}
              </Button>
              <Button onClick={onCancel} disabled={isAuthorizing}>
                {t('agent.consent.cancel')}
              </Button>
            </ButtonGroup>
          </Box>
        </Box>
      </Tile>
    </Box>
  );
};
