import { Box, Button } from '@rocket.chat/fuselage';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { AgentView } from '.';
import { dispatch } from '../../../store';
import type { RootState } from '../../../store/rootReducer';
import {
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
} from '../../actions';

/**
 * The agent as a view of the main window. Once opened it stays mounted while hidden,
 * like the server views, so a "Send to agent" can bring it back with its state.
 */
export const AgentPane = () => {
  const { t } = useTranslation();
  const currentView = useSelector(({ currentView }: RootState) => currentView);
  const servers = useSelector(({ servers }: RootState) => servers);
  const isDeveloperModeEnabled = useSelector(
    ({ isDeveloperModeEnabled }: RootState) => isDeveloperModeEnabled
  );
  const isVisible = currentView === 'agent';

  const [lastServerUrl, setLastServerUrl] = useState<string | null>(null);
  const [hasOpened, setHasOpened] = useState(false);

  useEffect(() => {
    if (typeof currentView === 'object') setLastServerUrl(currentView.url);
    if (currentView === 'agent') setHasOpened(true);
  }, [currentView]);

  const returnUrl =
    servers.find(({ url }) => url === lastServerUrl)?.url ??
    servers[0]?.url ??
    null;

  const showHere = useCallback(() => {
    dispatch({ type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED });
  }, []);

  if (!isDeveloperModeEnabled || !(hasOpened || isVisible)) return null;

  return (
    <Box
      position='absolute'
      display={isVisible ? 'flex' : 'none'}
      flexDirection='column'
      bg='light'
      style={{ inset: 0 }}
    >
      <AgentView
        defaultWorkspaceUrl={returnUrl}
        onHandOff={showHere}
        isVisible={isVisible}
        headerActions={
          <Button
            small
            secondary
            icon='new-window'
            onClick={() =>
              dispatch({
                type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
                payload: returnUrl,
              })
            }
          >
            {t('agent.openInWindow')}
          </Button>
        }
      />
    </Box>
  );
};
