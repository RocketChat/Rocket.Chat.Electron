import { Box, Button } from '@rocket.chat/fuselage';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { invoke } from '../../ipc/renderer';
import type { RootState } from '../../store/rootReducer';

/** The workspaces that the agent can read, each with a button that takes the access away. */
export const AgentWorkspaceAccess = () => {
  const { t } = useTranslation();
  const servers = useSelector(({ servers }: RootState) => servers);
  const [revoking, setRevoking] = useState<string | null>(null);
  const connected = servers.filter((server) => server.agentCredentials?.oauth);

  if (connected.length === 0) {
    return (
      <Box fontScale='p2' color='hint'>
        {t('settings.options.agentWorkspaceAccess.none')}
      </Box>
    );
  }

  const revoke = async (url: string) => {
    setRevoking(url);
    try {
      await invoke('agent/revoke-access', url);
    } finally {
      setRevoking(null);
    }
  };

  return (
    <Box is='ul' display='flex' flexDirection='column' gap={12}>
      {connected.map(({ url, title }) => (
        <Box
          is='li'
          key={url}
          display='flex'
          alignItems='center'
          justifyContent='space-between'
          gap={16}
        >
          <Box display='flex' flexDirection='column' minWidth={0}>
            <Box fontScale='p2m' withTruncatedText>
              {title || url}
            </Box>
            <Box fontScale='c1' color='hint' withTruncatedText>
              {url}
            </Box>
          </Box>
          <Button
            variant='secondary-danger'
            size='small'
            loading={revoking === url}
            disabled={revoking !== null}
            onClick={() => void revoke(url)}
          >
            {t('settings.options.agentWorkspaceAccess.revoke')}
          </Button>
        </Box>
      ))}
    </Box>
  );
};
