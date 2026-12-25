import { Global } from '@emotion/react';
import { css } from '@rocket.chat/css-in-js';
import { Box, ContextualbarAction, Palette } from '@rocket.chat/fuselage';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { AgentView } from '.';
import { dispatch } from '../../../store';
import type { RootState } from '../../../store/rootReducer';
import {
  AGENT_PANEL_EXPANDED_SET,
  AGENT_PANEL_RESIZED,
  AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
  AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED,
  SIDE_BAR_AGENT_BUTTON_CLICKED,
} from '../../actions';
import { selectIsAgentFullView } from '../../reducers/isAgentPanelExpanded';
import { selectIsDeveloperModeEnabled } from '../../selectors';
import { scrollbarStyles } from '../../windowChrome/styles';
import { ResizeHandle, useDragWidth } from './ResizeHandle';

// Core's handle look: a 3px line on the panel's edge, lit with stroke-highlight on hover.
// The ResizeHandle box keeps the 8px hit area and the keyboard focus.
const handleLook = css`
  position: relative;
  &::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 4px;
    width: 3px;
  }
  &:hover::before {
    background-color: ${Palette.stroke['stroke-highlight']};
  }
`;

const MIN_WIDTH = 360;
// The workspace keeps this much room next to the panel.
const MIN_WORKSPACE_WIDTH = 480;

const maxWidth = () =>
  Math.max(MIN_WIDTH, window.innerWidth - MIN_WORKSPACE_WIDTH);

const saveWidth = (width: number) =>
  dispatch({ type: AGENT_PANEL_RESIZED, payload: width });

/**
 * The agent in the main window: a side panel next to the workspace, which gets narrower,
 * or the full workspace area, like a view of its own. Once opened, the panel stays mounted
 * while closed, like the server views, so a "Send to agent" brings it back with its state.
 */
export const AgentPane = () => {
  const { t } = useTranslation();
  const isOpen = useSelector(
    ({ isAgentPanelOpen }: RootState) => isAgentPanelOpen
  );
  const currentView = useSelector(({ currentView }: RootState) => currentView);
  const servers = useSelector(({ servers }: RootState) => servers);
  const isDeveloperModeEnabled = useSelector(selectIsDeveloperModeEnabled);
  const isFull = useSelector(selectIsAgentFullView);
  const isFindOn = useSelector(
    ({ agentSettings }: RootState) => agentSettings.findInConversation !== false
  );
  const navigationLayout = useSelector(
    ({ navigationLayout }: RootState) => navigationLayout
  );

  const [hasOpened, setHasOpened] = useState(false);
  const savedWidth = useSelector(
    ({ agentPanelWidth }: RootState) => agentPanelWidth
  );
  // The width follows the pointer while dragging and is saved once, at the end.
  const [width, setDragWidth] = useDragWidth(savedWidth);

  useEffect(() => {
    if (isOpen) setHasOpened(true);
  }, [isOpen]);

  const workspaceUrl =
    (typeof currentView === 'object' &&
      servers.find(({ url }) => url === currentView.url)?.url) ||
    servers[0]?.url ||
    null;

  const showHere = useCallback(() => {
    dispatch({ type: AGENT_VIEW_SHOW_IN_MAIN_WINDOW_REQUESTED });
  }, []);

  if (!isDeveloperModeEnabled || !(hasOpened || isOpen)) return null;

  return (
    <>
      {/* The secondary windows' scrollbars; the rest of the main window keeps its own. */}
      <Global styles={scrollbarStyles('[data-agent-panel]')} />
      <ResizeHandle
        label={t('agent.resizePanel')}
        width={width}
        min={MIN_WIDTH}
        max={maxWidth()}
        edge='start'
        getBox={(handle) =>
          handle.parentElement?.querySelector('[data-agent-panel]')
        }
        onDrag={setDragWidth}
        onResize={saveWidth}
        hidden={!isOpen || isFull}
        className={handleLook}
      />
      <Box
        data-agent-panel={isFull ? 'full' : 'side'}
        // A click on text keeps the focus in the panel, so Cmd/Ctrl+F is for the conversation.
        tabIndex={isFindOn ? -1 : undefined}
        display={isOpen ? 'flex' : 'none'}
        flexDirection='column'
        // In the full view a wide line, such as a row of starter prompts, must not push it past the window.
        flexShrink={isFull ? 1 : 0}
        flexGrow={isFull ? 1 : 0}
        backgroundColor='room'
        style={{
          ...(isFull
            ? { minWidth: 0 }
            : {
                width,
                maxWidth: `calc(100vw - ${MIN_WORKSPACE_WIDTH}px)`,
                minWidth: MIN_WIDTH,
              }),
          boxShadow: '0 0 3px 0px rgba(0,0,0,0.1)',
          border: '1px solid rgba(0,0,0,0.1)',
          overflow: 'hidden',
          outline: 'none',
          borderRadius: process.platform === 'darwin' ? '14px' : '8px',
          // In the full view it takes the place and margins of the workspace card.
          margin:
            isFull && navigationLayout !== 'sidebar'
              ? '0 4px 4px'
              : '0 4px 4px 0',
        }}
      >
        <AgentView
          defaultWorkspaceUrl={workspaceUrl}
          onHandOff={showHere}
          isVisible={isOpen}
          isNarrow={!isFull}
          followsWorkspace={!isFull}
          headerActions={
            <>
              <ContextualbarAction
                name={isFull ? 'arrow-collapse' : 'arrow-expand'}
                title={t(isFull ? 'agent.showAsPanel' : 'agent.expandPanel')}
                aria-label={t(
                  isFull ? 'agent.showAsPanel' : 'agent.expandPanel'
                )}
                onClick={() =>
                  dispatch({ type: AGENT_PANEL_EXPANDED_SET, payload: !isFull })
                }
              />
              <ContextualbarAction
                name='new-window'
                title={t('agent.openInWindow')}
                aria-label={t('agent.openInWindow')}
                onClick={() =>
                  dispatch({
                    type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
                    payload: workspaceUrl,
                  })
                }
              />
              <ContextualbarAction
                name='cross'
                title={t('agent.closePanel')}
                aria-label={t('agent.closePanel')}
                onClick={() =>
                  dispatch({ type: SIDE_BAR_AGENT_BUTTON_CLICKED })
                }
              />
            </>
          }
        />
      </Box>
    </>
  );
};
