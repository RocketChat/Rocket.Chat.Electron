import {
  Box,
  States,
  StatesAction,
  StatesActions,
  StatesIcon,
  StatesSubtitle,
  StatesTitle,
} from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentWorkspaceRefusal } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';

/**
 * Why the workspace refuses the agent of the saved token: no `access-mcp` permission,
 * MCP off, or a refused token. Null while it lets the agent in or while the check runs.
 */
export const useWorkspaceRefusal = (
  workspaceUrl: string | null,
  hasCredentials: boolean | null
) => {
  const [answer, setAnswer] = useState<{
    url: string;
    refusal: AgentWorkspaceRefusal | null;
  } | null>(null);
  const [check, setCheck] = useState(0);

  useEffect(() => {
    if (!workspaceUrl || !hasCredentials) return undefined;
    let isCurrent = true;
    invoke('agent/workspace-access', workspaceUrl)
      .then((refusal) => isCurrent && setAnswer({ url: workspaceUrl, refusal }))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl, hasCredentials, check]);

  // The answer of another workspace, or of a token the user replaced, does not apply.
  const refusal =
    answer && hasCredentials && answer.url === workspaceUrl
      ? answer.refusal
      : null;

  // An administrator can give the permission while the user waits in another window.
  useEffect(() => {
    if (!refusal) return undefined;
    const recheck = () => setCheck((count) => count + 1);
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [refusal]);

  return { refusal, checkAgain: () => setCheck((count) => count + 1) };
};

/** Says why the workspace refuses the agent, and what the user can do about it. */
export const WorkspaceRefusalState = ({
  refusal,
  onConnectAgain,
  onCheckAgain,
}: {
  refusal: AgentWorkspaceRefusal;
  onConnectAgain: () => void;
  onCheckAgain: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Box
      display='flex'
      flexGrow={1}
      alignItems='center'
      justifyContent='center'
      padding={24}
    >
      <States>
        <StatesIcon name={refusal === 'token' ? 'key' : 'lock'} />
        <StatesTitle>{t(`agent.workspaceAccess.${refusal}.title`)}</StatesTitle>
        <StatesSubtitle>
          {t(`agent.workspaceAccess.${refusal}.description`)}
        </StatesSubtitle>
        <StatesActions>
          {refusal === 'token' && (
            <StatesAction onClick={onConnectAgain}>
              {t('agent.accountMismatch.connectAgain')}
            </StatesAction>
          )}
          <StatesAction
            variant={refusal === 'token' ? undefined : 'primary'}
            onClick={onCheckAgain}
          >
            {t('agent.workspaceAccess.checkAgain')}
          </StatesAction>
        </StatesActions>
      </States>
    </Box>
  );
};
