import { Box, Button, Icon } from '@rocket.chat/fuselage';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { dispatch } from '../store';
import type { RootState } from '../store/rootReducer';
import { AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED } from '../ui/actions';
import { AgentView } from '../ui/components/AgentView';
import TooltipProvider from '../ui/components/utils/TooltipProvider';
import { WindowToolbar } from '../ui/windowChrome/WindowToolbar';
import type { PaletteTheme } from '../ui/windowChrome/appearance';
import { getCardStyle, resolveSurfaces } from '../ui/windowChrome/appearance';
import { WindowChromeGlobalStyles } from '../ui/windowChrome/styles';
import { useTransparency } from '../ui/windowChrome/useTransparency';
import { TRANSPARENCY_CHANNEL } from './constants';

type AgentWindowProps = {
  paletteTheme: PaletteTheme;
};

export const AgentWindow = ({ paletteTheme }: AgentWindowProps) => {
  const { t } = useTranslation();
  const isTransparent = useTransparency(TRANSPARENCY_CHANNEL);
  const surfaces = useMemo(
    () => resolveSurfaces(paletteTheme, isTransparent),
    [paletteTheme, isTransparent]
  );
  const cardStyle = useMemo(
    () => getCardStyle(paletteTheme, surfaces),
    [paletteTheme, surfaces]
  );
  // The main window shows the server the reader came from, which is the natural workspace.
  const defaultWorkspaceUrl = useSelector(({ currentView }: RootState) =>
    typeof currentView === 'object' ? currentView.url : null
  );

  return (
    <TooltipProvider>
      <WindowChromeGlobalStyles
        paletteTheme={paletteTheme}
        surfaces={surfaces}
      />
      <Box
        display='flex'
        flexDirection='column'
        height='100vh'
        width='100%'
        style={{ backgroundColor: surfaces.panel }}
      >
        <WindowToolbar>
          <Icon name='stars' size='x16' color='hint' />
          <Box
            marginInlineStart='x4'
            fontScale='p2b'
            color='default'
            withTruncatedText
          >
            {t('agent.title')}
          </Box>
        </WindowToolbar>
        <Box
          display='flex'
          flexDirection='column'
          flexGrow={1}
          style={{ minWidth: 0, minHeight: 0, ...cardStyle }}
        >
          <AgentView
            defaultWorkspaceUrl={defaultWorkspaceUrl}
            headerActions={
              <Button
                variant='secondary'
                size='small'
                icon='arrow-return'
                onClick={() =>
                  dispatch({ type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED })
                }
              >
                {t('agent.showInMainWindow')}
              </Button>
            }
          />
        </Box>
      </Box>
    </TooltipProvider>
  );
};
