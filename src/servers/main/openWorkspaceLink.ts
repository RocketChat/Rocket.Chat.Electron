import type { WebContents } from 'electron';
import { shell } from 'electron';

import { DEEP_LINKS_SERVER_FOCUSED } from '../../deepLinks/actions';
import { dispatch, select } from '../../store';
import { getRootWindow } from '../../ui/main/rootWindow';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { findWorkspaceOf } from '../messageLinks';

const OPENABLE = ['http:', 'https:', 'mailto:'];

// The web client pages that the panel links to. Any other path of the workspace can be
// an API route or a page that acts on load with the login, such as /invite.
const VIEW_ROUTE =
  /^\/?$|^\/(?:channel|group|direct|live)\/[^/]|^\/home$|^\/account\//;

const isViewRoute = (link: URL, workspaceUrl: string) =>
  VIEW_ROUTE.test(
    link.pathname.slice(
      new URL(workspaceUrl).pathname.replace(/\/$/, '').length
    )
  );

/**
 * Shows a path of the workspace in its view, as the web client's own navigation does.
 * The web client router reads the query (?msg=) only from the event state, so it sends
 * the same { path } state.
 * shortcut: needs a web client router that follows popstate (8.x and 9.x do);
 * switch to the 'navigate-to-route' bridge when the web client handles it.
 */
export const showRoute = (webContents: WebContents, path: string) => {
  const state = JSON.stringify({ path });
  return webContents.executeJavaScript(
    `history.pushState(${state}, '', ${state}.path); dispatchEvent(new PopStateEvent('popstate', { state: ${state} }));`
  );
};

/**
 * Opens a link: a link into an added workspace shows that place in the workspace view
 * of the main window, and any other link opens the browser. A workspace link that is
 * not a place to show does not open.
 */
export const openWorkspaceLink = async (href: string) => {
  let link: URL;
  try {
    link = new URL(href);
  } catch {
    return;
  }
  if (!OPENABLE.includes(link.protocol)) return;

  const workspaceUrl = findWorkspaceOf(
    link,
    select(({ servers }) => servers.map(({ url }) => url))
  );
  const webContents = workspaceUrl
    ? getWebContentsByServerUrl(workspaceUrl)
    : undefined;
  if (workspaceUrl && !isViewRoute(link, workspaceUrl)) return;
  if (!workspaceUrl || !webContents || webContents.isDestroyed()) {
    await shell.openExternal(link.href);
    return;
  }

  dispatch({ type: DEEP_LINKS_SERVER_FOCUSED, payload: workspaceUrl });
  const rootWindow = await getRootWindow();
  if (rootWindow.isMinimized()) rootWindow.restore();
  rootWindow.show();
  rootWindow.focus();

  // A route change in the web client keeps its state; a load would start it again.
  // A view that has not loaded a page yet has an empty URL.
  const viewUrl = webContents.getURL();
  if (viewUrl && new URL(viewUrl).origin === link.origin) {
    await showRoute(webContents, link.pathname + link.search + link.hash);
    return;
  }
  await webContents.loadURL(link.href);
};
