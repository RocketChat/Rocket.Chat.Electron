import { shell } from 'electron';

import { DEEP_LINKS_SERVER_FOCUSED } from '../../deepLinks/actions';
import { dispatch, select } from '../../store';
import { getRootWindow } from '../../ui/main/rootWindow';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';

const OPENABLE = ['http:', 'https:', 'mailto:'];

/** The added workspace that a link points into, if any. */
export const findWorkspaceOf = (link: URL, workspaceUrls: string[]) =>
  workspaceUrls.find((workspaceUrl) => {
    const workspace = new URL(workspaceUrl);
    const base = workspace.pathname.endsWith('/')
      ? workspace.pathname
      : `${workspace.pathname}/`;
    return (
      link.origin === workspace.origin && `${link.pathname}/`.startsWith(base)
    );
  });

/**
 * Opens a link from an agent answer: a link into an added workspace shows that place
 * in the workspace view of the main window, and any other link opens the browser.
 */
export const openAgentLink = async (href: string) => {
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
  // shortcut: needs a web client router that follows popstate (8.x and 9.x do);
  // switch to the 'navigate-to-route' bridge when the web client handles it.
  if (new URL(webContents.getURL()).origin === link.origin) {
    const route = link.pathname + link.search + link.hash;
    await webContents.executeJavaScript(
      `history.pushState(null, '', ${JSON.stringify(route)}); dispatchEvent(new PopStateEvent('popstate'));`
    );
    return;
  }
  await webContents.loadURL(link.href);
};
