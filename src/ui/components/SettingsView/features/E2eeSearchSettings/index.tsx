import { Box } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import { ServerSettings } from './ServerSettings';
import { KEY } from './constants';
import { useE2eeSearchServerSettings } from './useE2eeSearchServerSettings';

// The local search of encrypted messages, for each workspace: the opt-in,
// the rooms to index and the indexing pace. The desktop app keeps these
// choices. The server never receives them.
export const E2eeSearchSettings = () => {
  const { t } = useTranslation();
  const servers = useE2eeSearchServerSettings();

  if (!servers) return null;
  if (servers.length === 0) {
    return (
      <Box fontScale='p2' color='hint'>
        {t(`${KEY}.noServers`)}
      </Box>
    );
  }
  return (
    <>
      {servers.map((server) => (
        <ServerSettings key={server.serverUrl} server={server} />
      ))}
    </>
  );
};
