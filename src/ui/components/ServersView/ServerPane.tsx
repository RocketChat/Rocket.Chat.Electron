import type { FoundInPageEvent, IpcMessageEvent } from 'electron';
import { ipcRenderer } from 'electron';
import { useRef, useEffect, useLayoutEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import {
  getServerLoadUrl,
  isConferencePageUrl,
  SERVER_VIEW_BOOTED_CHANNEL,
} from '../../../servers/common';
import type { ServerFailure } from '../../../servers/common';
import { listen } from '../../../store';
import type { RootAction } from '../../../store/actions';
import type { RootState } from '../../../store/rootReducer';
import {
  LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED,
  MENU_BAR_FIND_IN_PAGE_CLICKED,
  WEBVIEW_ATTACHED,
  WEBVIEW_READY,
} from '../../actions';
import { getServerPanelId, getServerTabId } from '../utils/getServerDomId';
import ErrorView from './ErrorView';
import { FindInPageBar } from './FindInPageBar';
import UnsupportedServer from './UnsupportedServer';
import { StyledWebView, Wrapper } from './styles';

type ServerPaneProps = {
  lastPath: string | undefined;
  serverUrl: string;
  isSelected: boolean;
  isFailed: boolean;
  failure?: ServerFailure;
  isSupported: boolean | undefined;
  supportedVersionsFetchState?: 'idle' | 'loading' | 'success' | 'error';
  title: string | undefined;
  userLoggedIn?: boolean;
  isTabPanel?: boolean;
};

export const ServerPane = ({
  lastPath,
  serverUrl,
  isSelected,
  isFailed,
  failure,
  isSupported,
  supportedVersionsFetchState,
  userLoggedIn,
  isTabPanel = false,
}: ServerPaneProps) => {
  const dispatch = useDispatch<Dispatch<RootAction>>();

  const webviewRef =
    useRef<ReturnType<(typeof document)['createElement']>>(null);
  const findInputRef = useRef<HTMLInputElement>(null);

  const hiddenStartup = useSelector(
    (state: RootState) => state.isRootWindowInHiddenStartup
  );
  const [hasBooted, setHasBooted] = useState(false);
  useEffect(() => {
    const webview = webviewRef.current;
    if (!hiddenStartup || !webview) return undefined;
    const handleBooted = (event: IpcMessageEvent): void => {
      if (event.channel === SERVER_VIEW_BOOTED_CHANNEL) setHasBooted(true);
    };
    const handleNavigation = (): void => setHasBooted(false);
    webview.addEventListener('ipc-message', handleBooted);
    webview.addEventListener('did-navigate', handleNavigation);
    return () => {
      webview.removeEventListener('ipc-message', handleBooted);
      webview.removeEventListener('did-navigate', handleNavigation);
    };
  }, [hiddenStartup]);

  const suppressStartupPaint = hiddenStartup && hasBooted && isSelected;
  const isPaneVisible = isSelected && !suppressStartupPaint;
  useLayoutEffect(() => {
    if (suppressStartupPaint) {
      // A hidden host has no paint tick to apply the guest's new visibility.
      // Flush layout once so Chromium actually stops its embedded visual work.
      webviewRef.current?.getBoundingClientRect();
    }
  }, [suppressStartupPaint]);

  const [isFindBarOpen, setIsFindBarOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findResult, setFindResult] = useState({
    activeMatchOrdinal: 0,
    matches: 0,
  });
  const [focusRequest, setFocusRequest] = useState(0);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) {
      return;
    }

    const handleWindowFocus = (): void => {
      if (!isSelected || isFailed || isFindBarOpen) {
        return;
      }

      if (webview) webview.focus();
    };

    window.addEventListener('focus', handleWindowFocus);

    return () => {
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [isFailed, isSelected, isFindBarOpen, serverUrl]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) {
      return;
    }
    let step = false;
    const addEventListenerOnce = (
      e: 'did-attach' | 'dom-ready',
      cb: () => void
    ): void => {
      const handler = () => {
        cb();
        webview.removeEventListener(e, handler);
      };
      webview.addEventListener(e, handler);
    };

    const handleAttachReady = (): void => {
      step &&
        setTimeout(() => {
          dispatch({
            type: WEBVIEW_READY,
            payload: {
              url: serverUrl,
              webContentsId: webview.getWebContentsId(),
            },
          });
        }, 300);
      step = true;
    };
    addEventListenerOnce('did-attach', handleAttachReady);
    addEventListenerOnce('dom-ready', handleAttachReady);

    return () => {
      webview.removeEventListener('did-attach', handleAttachReady);
      webview.removeEventListener('dom-ready', handleAttachReady);
    };
  }, [dispatch, serverUrl]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) {
      return;
    }
    const addEventListenerOnce = (e: 'did-attach', cb: () => void): void => {
      const handler = () => {
        cb();
        webview.removeEventListener(e, handler);
      };
      webview.addEventListener(e, handler);
    };

    const handleAttachReady = (): void => {
      setTimeout(() => {
        dispatch({
          type: WEBVIEW_ATTACHED,
          payload: {
            url: serverUrl,
            webContentsId: webview.getWebContentsId(),
          },
        });
      }, 300);
    };

    addEventListenerOnce('did-attach', handleAttachReady);

    return () => {
      webview.removeEventListener('did-attach', handleAttachReady);
    };
  }, [dispatch, serverUrl]);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) {
      return;
    }

    const shouldLoad = isSelected || userLoggedIn !== false;

    if (!webview.src && shouldLoad) {
      webview.src =
        lastPath && !isConferencePageUrl(lastPath, serverUrl)
          ? lastPath
          : getServerLoadUrl(serverUrl);
    }
  }, [lastPath, serverUrl, isSelected, userLoggedIn]);

  const handleReload = (): void => {
    dispatch({
      type: LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED,
      payload: { url: serverUrl },
    });
  };

  useEffect(() => {
    const webview = webviewRef.current;
    if (isSelected) {
      setTimeout(() => {
        webview?.focus();
      }, 100);
    } else {
      webview?.blur();
    }
  }, [isSelected]);

  useEffect(() => {
    const handleOnline = () => {
      ipcRenderer.invoke('refresh-supported-versions', serverUrl);

      if (isFailed) {
        dispatch({
          type: LOADING_ERROR_VIEW_RELOAD_SERVER_CLICKED,
          payload: { url: serverUrl },
        });
      }
    };

    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, [dispatch, isFailed, serverUrl]);

  const closeFindBar = (restoreFocus = true): void => {
    const webview = webviewRef.current;
    try {
      webview?.stopFindInPage('clearSelection');
    } catch {
      // webview may not be attached; nothing to clear
    }
    setIsFindBarOpen(false);
    setFindQuery('');
    setFindResult({ activeMatchOrdinal: 0, matches: 0 });
    if (restoreFocus) {
      webview?.focus();
    }
  };

  useEffect(() => {
    const unsubscribe = listen(MENU_BAR_FIND_IN_PAGE_CLICKED, () => {
      if (!isSelected || isFailed) {
        return;
      }

      setIsFindBarOpen(true);
      setFocusRequest((n) => n + 1);
    });

    return unsubscribe;
  }, [isSelected, isFailed]);

  useEffect(() => {
    if (!isFindBarOpen) {
      return;
    }

    const input = findInputRef.current;
    input?.focus();
    input?.select();

    const rafId = requestAnimationFrame(() => {
      if (document.activeElement !== input) {
        input?.focus();
        input?.select();
      }
    });

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [isFindBarOpen, focusRequest]);

  useEffect(() => {
    if (!isSelected && isFindBarOpen) {
      closeFindBar(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelected]);

  useEffect(
    () => () => {
      const webview = webviewRef.current;
      try {
        webview?.stopFindInPage('clearSelection');
      } catch {
        // webview may not be attached; nothing to clear
      }
    },
    []
  );

  useEffect(() => {
    if (!isFindBarOpen) {
      return;
    }

    const webview = webviewRef.current;
    if (!webview) {
      return;
    }

    try {
      if (findQuery.length > 0) {
        webview.findInPage(findQuery, { findNext: true });
      } else {
        webview.stopFindInPage('clearSelection');
        setFindResult({ activeMatchOrdinal: 0, matches: 0 });
      }
    } catch {
      // webview may not be attached yet
    }
  }, [findQuery, isFindBarOpen]);

  useEffect(() => {
    if (!isFindBarOpen) {
      return;
    }

    const webview = webviewRef.current;
    if (!webview) {
      return;
    }

    const handleFoundInPage = (event: FoundInPageEvent): void => {
      setFindResult({
        activeMatchOrdinal: event.result.activeMatchOrdinal,
        matches: event.result.matches,
      });
    };

    webview.addEventListener('found-in-page', handleFoundInPage);

    return () => {
      webview.removeEventListener('found-in-page', handleFoundInPage);
    };
  }, [isFindBarOpen]);

  const handleFindNext = (): void => {
    const webview = webviewRef.current;
    if (!webview || findQuery.length === 0) {
      return;
    }
    try {
      webview.findInPage(findQuery, { forward: true, findNext: false });
    } catch {
      // webview may not be attached yet
    }
  };

  const handleFindPrevious = (): void => {
    const webview = webviewRef.current;
    if (!webview || findQuery.length === 0) {
      return;
    }
    try {
      webview.findInPage(findQuery, { forward: false, findNext: false });
    } catch {
      // webview may not be attached yet
    }
  };

  return (
    <Wrapper
      isVisible={isPaneVisible}
      {...(isTabPanel && {
        'id': getServerPanelId(serverUrl),
        'role': 'tabpanel',
        'aria-labelledby': getServerTabId(serverUrl),
        'hidden': !isSelected,
      })}
    >
      {/* One webview for each server. */}
      <StyledWebView
        ref={webviewRef}
        isFailed={isFailed}
        partition={`persist:${serverUrl}`}
        {...({ allowpopups: 'allowpopups' } as any)}
      />{' '}
      <UnsupportedServer
        isSupported={isSupported}
        fetchState={supportedVersionsFetchState}
        instanceDomain={new URL(serverUrl).hostname}
        serverUrl={serverUrl}
      />
      <ErrorView
        isFailed={isFailed}
        serverUrl={serverUrl}
        failure={failure}
        onReload={handleReload}
      />
      {isFindBarOpen && !isFailed && (
        <FindInPageBar
          query={findQuery}
          onQueryChange={setFindQuery}
          activeMatchOrdinal={findResult.activeMatchOrdinal}
          matches={findResult.matches}
          onNext={handleFindNext}
          onPrevious={handleFindPrevious}
          onClose={() => closeFindBar()}
          inputRef={findInputRef}
        />
      )}
    </Wrapper>
  );
};
