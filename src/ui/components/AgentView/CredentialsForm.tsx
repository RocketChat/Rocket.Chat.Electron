import { Box, Button, Callout } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentOAuthConsent } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import { OAuthConsent } from './OAuthConsent';

type CredentialsFormProps = {
  workspaceUrl: string;
  onSaved: () => void;
};

/** Connects the agent to the workspace with OAuth, after the user's consent. */
export const CredentialsForm = ({
  workspaceUrl,
  onSaved,
}: CredentialsFormProps) => {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [consent, setConsent] = useState<AgentOAuthConsent | null>(null);

  const askConsent = async () => {
    setIsConnecting(true);
    setError(null);
    try {
      const result = await invoke('agent/oauth-consent', workspaceUrl);
      if (result.ok) setConsent(result.consent);
      else setError(result.error);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsConnecting(false);
    }
  };

  const authorize = async () => {
    setIsConnecting(true);
    setError(null);
    try {
      const result = await invoke('agent/connect-oauth', workspaceUrl);
      if (result.ok) {
        onSaved();
        return;
      }
      setConsent(null);
      setError(result.error);
    } catch (caught) {
      setConsent(null);
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setIsConnecting(false);
    }
  };

  if (consent) {
    return (
      <Box padding={24} color='default'>
        <OAuthConsent
          consent={consent}
          isAuthorizing={isConnecting}
          onAuthorize={() => void authorize()}
          onCancel={() => setConsent(null)}
        />
      </Box>
    );
  }

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={12}
      padding={24}
      color='default'
      style={{ maxWidth: 440 }}
    >
      <Box fontScale='h4'>{t('agent.credentials.title')}</Box>
      <Box fontScale='p2' color='hint'>
        {t('agent.credentials.description')}
      </Box>
      <Box fontScale='p2' color='hint'>
        {t('agent.credentials.dataNotice')}
      </Box>
      <Box>
        <Button
          variant='primary'
          loading={isConnecting}
          disabled={isConnecting}
          onClick={() => void askConsent()}
        >
          {t('agent.credentials.connect')}
        </Button>
      </Box>
      {error && <Callout type='danger'>{error}</Callout>}
    </Box>
  );
};
