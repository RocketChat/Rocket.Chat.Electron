import { Box, Button, Dropdown, IconButton } from '@rocket.chat/fuselage';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import { dispatch } from '../../../store';
import type { RootState } from '../../../store/rootReducer';
import { ZOOM_POPOVER_BUTTON_CLICKED } from '../../actions';
import type { ZoomChange } from '../../common';
import { selectCurrentZoomLevel } from '../../selectors';
import { TabBarButtonWrapper } from '../TabBar/styles';
import { Backdrop, PanelLayer } from './DownloadsIndicator';

// Chrome shows its zoom bubble for about this long after a shortcut.
export const ZOOM_POPOVER_FLASH_MS = 2500;

// Electron scales the page by 1.2 for each zoom level.
export const getZoomPercent = (zoomLevel: number): number =>
  Math.round(1.2 ** zoomLevel * 100);

type ZoomIndicatorProps = {
  compact?: boolean;
};

export const ZoomIndicator = ({ compact = false }: ZoomIndicatorProps) => {
  const { t } = useTranslation();
  const url = useSelector(({ currentView }: RootState) =>
    typeof currentView === 'object' ? currentView.url : undefined
  );
  const zoomLevel = useSelector(selectCurrentZoomLevel);

  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);
  // 'open' stays until the user closes it. 'flash' closes by itself.
  const [mode, setMode] = useState<'closed' | 'open' | 'flash'>('closed');
  const previous = useRef({ url, zoomLevel });

  useEffect(() => {
    const { url: previousUrl, zoomLevel: previousZoomLevel } = previous.current;
    previous.current = { url, zoomLevel };
    if (previousUrl !== url) {
      setMode('closed');
      return;
    }
    // The first report of a workspace is not a change.
    if (previousZoomLevel === undefined || previousZoomLevel === zoomLevel) {
      return;
    }
    setMode((current) => (current === 'open' ? current : 'flash'));
  }, [url, zoomLevel]);

  useEffect(() => {
    if (mode !== 'flash') {
      return undefined;
    }
    const timer = setTimeout(() => setMode('closed'), ZOOM_POPOVER_FLASH_MS);
    return () => clearTimeout(timer);
  }, [mode, zoomLevel]);

  useEffect(() => {
    if (mode === 'closed') {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMode('closed');
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mode]);

  // The popover stays on screen at 100% so that Reset shows its result.
  if (zoomLevel === undefined || (zoomLevel === 0 && mode === 'closed')) {
    return null;
  }

  const percent = getZoomPercent(zoomLevel);
  const label = t('tabBar.zoom.label', { percent });
  const placement =
    process.platform === 'win32' ? 'bottom-start' : 'bottom-end';

  const changeZoom = (change: ZoomChange) => (): void => {
    dispatch({ type: ZOOM_POPOVER_BUTTON_CLICKED, payload: change });
  };

  return (
    <>
      <TabBarButtonWrapper>
        <IconButton
          ref={reference}
          size={compact ? 'tiny' : 'medium'}
          icon='magnifier'
          title={label}
          aria-label={label}
          aria-haspopup='dialog'
          aria-expanded={mode !== 'closed'}
          onClick={() =>
            setMode((current) => (current === 'open' ? 'closed' : 'open'))
          }
        />
      </TabBarButtonWrapper>
      {mode !== 'closed' && (
        <>
          {/* A flash must not catch clicks meant for the workspace. */}
          {mode === 'open' && (
            <Backdrop
              data-testid='zoom-popover-backdrop'
              onMouseDown={() => setMode('closed')}
            />
          )}
          <PanelLayer>
            <Dropdown reference={reference} ref={target} placement={placement}>
              <Box
                role='dialog'
                aria-label={label}
                display='flex'
                alignItems='center'
                gap='x8'
                padding='x8'
                style={{ WebkitAppRegion: 'no-drag' } as never}
                onMouseEnter={() => setMode('open')}
              >
                <Box
                  fontScale='p2b'
                  color='default'
                  textAlign='center'
                  aria-live='polite'
                  data-testid='zoom-percent'
                  style={{
                    fontVariantNumeric: 'tabular-nums',
                    minWidth: '4ch',
                  }}
                >
                  {t('tabBar.zoom.percent', { percent })}
                </Box>
                <Button
                  size='small'
                  compact
                  aria-label={t('menus.zoomOut')}
                  title={t('menus.zoomOut')}
                  onClick={changeZoom('out')}
                >
                  −
                </Button>
                <Button
                  size='small'
                  compact
                  aria-label={t('menus.zoomIn')}
                  title={t('menus.zoomIn')}
                  onClick={changeZoom('in')}
                >
                  +
                </Button>
                <Button
                  size='small'
                  disabled={zoomLevel === 0}
                  onClick={changeZoom('reset')}
                >
                  {t('tabBar.zoom.reset')}
                </Button>
              </Box>
            </Dropdown>
          </PanelLayer>
        </>
      )}
    </>
  );
};
