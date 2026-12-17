import { Box, PaletteStyleTag } from '@rocket.chat/fuselage';
import { useLayoutEffect, useRef } from 'react';
import { useSelector } from 'react-redux';

import type { RootState } from '../../../store/rootReducer';
import { selectIsAgentFullView } from '../../reducers/isAgentPanelExpanded';
import { AddServerView } from '../AddServerView';
import { AgentPane } from '../AgentView/AgentPane';
import { ClearCacheDialog } from '../ClearCacheDialog';
import { OutlookCredentialsDialog } from '../OutlookCredentialsDialog';
import { RootScreenSharePicker } from '../RootScreenSharePicker';
import { ScreenSharingDialog } from '../ScreenSharingDialog';
import { SelectClientCertificateDialog } from '../SelectClientCertificateDialog';
import { ServerInfoModal } from '../ServerInfoModal';
import { ServersView } from '../ServersView';
import { SupportedVersionDialog } from '../SupportedVersionDialog';
import { TabBar } from '../TabBar';
import { AgentButton } from '../TabBar/AgentButton';
import { MeatballMenuButton } from '../TabBar/MeatballMenuButton';
import { WindowControls } from '../TabBar/WindowControls';
import { TelephonyDefaultHandlerPromptModal } from '../TelephonyDefaultHandlerPromptModal';
import { TelephonyServerSelectModal } from '../TelephonyServerSelectModal';
import { TopBar } from '../TopBar';
import { DownloadsIndicator } from '../TopBar/DownloadsIndicator';
import { ServerSwitcher } from '../TopBar/ServerSwitcher';
import { UpdateLabel } from '../TopBar/UpdateLabel';
import { ZoomIndicator } from '../TopBar/ZoomIndicator';
import { useShellTheme } from '../hooks/useShellTheme';
import TooltipProvider from '../utils/TooltipProvider';
import {
  CLIENT_CHROME_CORNER_RADIUS_PX,
  GlobalStyles,
  WindowDragBar,
} from './styles';

const usesLinuxClientChromeRounding = process.platform === 'linux';

export const Shell = () => {
  const appPath = useSelector(({ appPath }: RootState) => appPath);
  const isTransparentWindowEnabled = useSelector(
    ({ isTransparentWindowEnabled }: RootState) => isTransparentWindowEnabled
  );
  // Match the immutable native root window until the confirmed restart.
  const startupTransparency = useRef(isTransparentWindowEnabled);
  const appliedTransparency =
    process.platform === 'darwin'
      ? startupTransparency.current
      : isTransparentWindowEnabled;
  const navigationLayout = useSelector(
    ({ navigationLayout }: RootState) => navigationLayout
  );
  const isAgentFullView = useSelector(selectIsAgentFullView);
  const isWindowExpanded = useSelector(
    ({ rootWindowState }: RootState) =>
      rootWindowState.maximized || rootWindowState.fullscreen
  );

  const shellTheme = useShellTheme();

  useLayoutEffect(() => {
    if (!appPath) {
      return undefined;
    }

    const linkElement = document.createElement('link');
    linkElement.rel = 'stylesheet';
    linkElement.href = `${appPath}/app/icons/rocketchat.css`;
    document.head.append(linkElement);

    return () => {
      linkElement.remove();
    };
  }, [appPath]);

  return (
    <TooltipProvider>
      <PaletteStyleTag
        theme={shellTheme}
        selector=':root'
        // tagId='sidebar-palette'
      />
      <GlobalStyles isTransparentWindowEnabled={appliedTransparency} />
      {navigationLayout !== 'tabs' && process.platform === 'darwin' && (
        <WindowDragBar />
      )}
      <Box
        backgroundColor={
          appliedTransparency ? 'transparent' : 'surface-neutral'
        }
        display='flex'
        flexWrap='nowrap'
        height='100%'
        width='100%'
        maxWidth='100%'
        flexDirection='column'
        style={
          usesLinuxClientChromeRounding
            ? {
                // Soft outer corners on Linux only; drop when maximized.
                borderRadius: isWindowExpanded
                  ? 0
                  : CLIENT_CHROME_CORNER_RADIUS_PX,
                overflow: 'hidden',
                boxSizing: 'border-box',
                // Inset hairline stays inside the box (outer box-shadow was
                // adding ~1px and caused a horizontal scrollbar on Linux).
                boxShadow: isWindowExpanded
                  ? undefined
                  : 'inset 0 0 0 1px var(--rcx-color-shadow-elevation-border)',
              }
            : undefined
        }
      >
        {/* Windows + Linux: client-side window chrome (min/max/close in-strip). */}
        {navigationLayout === 'tabs' &&
          (process.platform === 'win32' || process.platform === 'linux') && (
            <TabBar
              isTransparentWindowEnabled={appliedTransparency}
              leadingSlot={
                <>
                  <MeatballMenuButton />
                  <AgentButton />
                  <UpdateLabel />
                  <DownloadsIndicator />
                  <ZoomIndicator />
                </>
              }
              trailingSlot={<WindowControls />}
            />
          )}
        {/* macOS tabs: system traffic lights; meatball/downloads/update trail. */}
        {navigationLayout === 'tabs' && process.platform === 'darwin' && (
          <TabBar
            isTransparentWindowEnabled={appliedTransparency}
            trailingSlot={
              <>
                <UpdateLabel />
                <ZoomIndicator />
                <DownloadsIndicator />
                <AgentButton />
                <MeatballMenuButton />
              </>
            }
          />
        )}
        {navigationLayout !== 'tabs' && process.platform === 'darwin' && (
          <TopBar
            centerSlot={
              navigationLayout === 'hidden' ? <ServerSwitcher /> : undefined
            }
            trailingSlot={
              <>
                <UpdateLabel />
                <ZoomIndicator compact />
                <DownloadsIndicator compact />
                <AgentButton tiny />
              </>
            }
          />
        )}
        {navigationLayout !== 'tabs' &&
          (process.platform === 'win32' || process.platform === 'linux') && (
            <TopBar
              leadingSlot={
                <>
                  {navigationLayout === 'hidden' && <MeatballMenuButton tiny />}
                  <AgentButton tiny />
                  <UpdateLabel />
                  <DownloadsIndicator compact />
                  <ZoomIndicator compact />
                </>
              }
              centerSlot={
                navigationLayout === 'hidden' ? <ServerSwitcher /> : undefined
              }
              trailingSlot={<WindowControls />}
              textAlignment='left'
            />
          )}
        <Box
          display='flex'
          flexDirection='row'
          flexGrow={1}
          style={{ minHeight: 0 }}
        >
          {navigationLayout === 'sidebar' && (
            <TabBar
              isTransparentWindowEnabled={appliedTransparency}
              orientation='vertical'
              trailingSlot={<MeatballMenuButton orientation='vertical' />}
            />
          )}
          <Box
            flexGrow={1}
            position='relative'
            alignSelf='stretch'
            // The full agent view covers the workspace; the webviews stay loaded behind it.
            display={isAgentFullView ? 'none' : undefined}
            style={{
              minWidth: 0,
              boxShadow: '0 0 3px 0px rgba(0,0,0,0.1)',
              border: '1px solid rgba(0,0,0,0.1)',
              overflow: 'hidden',
              borderRadius: process.platform === 'darwin' ? '14px' : '8px',
              margin: '4px',
              marginTop: '0px',
              // Always set marginLeft explicitly: toggling it via a conditional
              // spread leaves React unable to restore the '4px' shorthand value
              // when the key is removed, so it would stick at 0 after switching.
              marginLeft: navigationLayout === 'sidebar' ? '0px' : '4px',
            }}
          >
            <ServersView />
            <AddServerView />
          </Box>
          <AgentPane />
        </Box>
      </Box>
      <ServerInfoModal />
      <SupportedVersionDialog />
      <ScreenSharingDialog />
      <RootScreenSharePicker />
      <SelectClientCertificateDialog />
      <ClearCacheDialog />
      <OutlookCredentialsDialog />
      <TelephonyServerSelectModal />
      <TelephonyDefaultHandlerPromptModal />
    </TooltipProvider>
  );
};
