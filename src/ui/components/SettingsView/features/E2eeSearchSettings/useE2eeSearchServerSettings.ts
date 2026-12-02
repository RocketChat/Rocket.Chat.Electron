import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';

import type { E2EESearchServerSettings } from '../../../../../e2eeSearch/types';
import { invoke } from '../../../../../ipc/renderer';
import type { RootState } from '../../../../../store/rootReducer';

// The settings of every server, read again after each change in the main
// process.
export const useE2eeSearchServerSettings = ():
  | E2EESearchServerSettings[]
  | undefined => {
  const revision = useSelector(
    ({ e2eeSearchSettingsRevision }: RootState) => e2eeSearchSettingsRevision
  );
  const [servers, setServers] = useState<E2EESearchServerSettings[]>();
  useEffect(() => {
    let current = true;
    invoke('e2ee-search-settings/get')
      .then((value) => {
        if (current) setServers(value);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [revision]);
  return servers;
};
