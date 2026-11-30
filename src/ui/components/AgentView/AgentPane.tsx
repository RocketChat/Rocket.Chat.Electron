import { Box, IconButton } from '@rocket.chat/fuselage';
import type { KeyboardEvent, PointerEvent } from 'react';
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

const MIN_WIDTH = 360;
// The workspace keeps this much room next to the panel.
const MIN_WORKSPACE_WIDTH = 480;
const KEYBOARD_STEP = 16;

const maxWidth = () =>
  Math.max(MIN_WIDTH, window.innerWidth - MIN_WORKSPACE_WIDTH);
const clampWidth = (width: number) =>
  Math.round(Math.min(maxWidth(), Math.max(MIN_WIDTH, width)));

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
  const isDeveloperModeEnabled = useSelector(
    ({ isDeveloperModeEnabled }: RootState) => isDeveloperModeEnabled
  );
  const isFull = useSelector(selectIsAgentFullView);
  const navigationLayout = useSelector(
    ({ navigationLayout }: RootState) => navigationLayout
  );

  const [hasOpened, setHasOpened] = useState(false);
  const savedWidth = useSelector(
    ({ agentPanelWidth }: RootState) => agentPanelWidth
  );
  // The width follows the pointer while dragging and is saved once, at the end.
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const width = dragWidth ?? savedWidth;
  const isResizing = dragWidth !== null;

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

  // A webview under the pointer takes its events, so a cover catches them while dragging.
  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const panelRight = event.currentTarget.parentElement
      ?.querySelector('[data-agent-panel]')
      ?.getBoundingClientRect().right;
    if (panelRight === undefined) return;
    let latest = clampWidth(width);
    setDragWidth(latest);
    const move = (moved: globalThis.PointerEvent) => {
      latest = clampWidth(panelRight - moved.clientX);
      setDragWidth(latest);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      saveWidth(latest);
      setDragWidth(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const resizeWithKeys = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: KEYBOARD_STEP, ArrowRight: -KEYBOARD_STEP }[
      event.key
    ];
    if (!step) return;
    event.preventDefault();
    saveWidth(clampWidth(width + step));
  };

  if (!isDeveloperModeEnabled || !(hasOpened || isOpen)) return null;

  return (
    <>
      <Box
        role='separator'
        aria-orientation='vertical'
        aria-label={t('agent.resizePanel')}
        aria-valuenow={width}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={maxWidth()}
        tabIndex={0}
        display={isOpen && !isFull ? 'block' : 'none'}
        flexShrink={0}
        onPointerDown={startResize}
        onKeyDown={resizeWithKeys}
        style={{ width: 8, marginLeft: -4, cursor: 'col-resize' }}
      />
      {isResizing && (
        <Box
          position='fixed'
          style={{ inset: 0, zIndex: 1000, cursor: 'col-resize' }}
        />
      )}
      <Box
        data-agent-panel
        display={isOpen ? 'flex' : 'none'}
        flexDirection='column'
        // In the full view a wide line, such as a row of starter prompts, must not push it past the window.
        flexShrink={isFull ? 1 : 0}
        flexGrow={isFull ? 1 : 0}
        bg='light'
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
              <IconButton
                small
                icon={isFull ? 'arrow-collapse' : 'arrow-expand'}
                title={t(isFull ? 'agent.showAsPanel' : 'agent.expandPanel')}
                aria-label={t(
                  isFull ? 'agent.showAsPanel' : 'agent.expandPanel'
                )}
                onClick={() =>
                  dispatch({ type: AGENT_PANEL_EXPANDED_SET, payload: !isFull })
                }
              />
              <IconButton
                small
                icon='new-window'
                title={t('agent.openInWindow')}
                aria-label={t('agent.openInWindow')}
                onClick={() =>
                  dispatch({
                    type: AGENT_VIEW_OPEN_IN_WINDOW_CLICKED,
                    payload: workspaceUrl,
                  })
                }
              />
              <IconButton
                small
                icon='cross'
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
