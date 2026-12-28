import { createContext, useEffect, useState } from 'react';

import { invoke } from '../../../ipc/renderer';

export type AccountUser = {
  username: string;
  name?: string;
  avatar: string | null;
  /** The workspace shows people by their full name. */
  realNames: boolean;
  /** The clock that the user chose in the workspace; undefined follows the language. */
  hour12?: boolean;
};

/** The 12-hour or 24-hour clock of the workspace's user, for each time in the panel. */
export const Hour12Context = createContext<boolean | undefined>(undefined);

/** The user of the workspace's token, who writes the prompts; null while unknown. */
export const useAccountUser = (
  workspaceUrl: string | null,
  enabled: boolean
): AccountUser | null => {
  const [user, setUser] = useState<AccountUser | null>(null);

  useEffect(() => {
    setUser(null);
    if (!workspaceUrl || !enabled) return undefined;
    let isCurrent = true;
    invoke('agent/account-user', workspaceUrl)
      .then((next) => isCurrent && setUser(next))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl, enabled]);

  return user;
};
