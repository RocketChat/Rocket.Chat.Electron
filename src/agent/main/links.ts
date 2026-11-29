import { shell } from 'electron';

import { DEEP_LINKS_SERVER_FOCUSED } from '../../deepLinks/actions';
import { dispatch, select } from '../../store';
import { getRootWindow } from '../../ui/main/rootWindow';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { findWorkspaceOf } from '../common';

const OPENABLE = ['http:', 'https:', 'mailto:'];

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
  // The web client router reads the query (?msg=) only from the event state, so send
  // the same { path } state its own navigation sends.
  // shortcut: needs a web client router that follows popstate (8.x and 9.x do);
  // switch to the 'navigate-to-route' bridge when the web client handles it.
  if (new URL(webContents.getURL()).origin === link.origin) {
    const state = JSON.stringify({
      path: link.pathname + link.search + link.hash,
    });
    await webContents.executeJavaScript(
      `history.pushState(${state}, '', ${state}.path); dispatchEvent(new PopStateEvent('popstate', { state: ${state} }));`
    );
    return;
  }
  await webContents.loadURL(link.href);
};

/**
 * Whether the user logged in to the workspace view can open a direct message
 * with this person there: they have one already, or may start one (`create-d`),
 * as the workspace's own user card checks. The check runs in the view with its
 * own login, so its token never leaves the page.
 */
export const canOpenDirectMessageInView = async (
  workspaceUrl: string,
  userId: string
): Promise<boolean> => {
  const webContents = getWebContentsByServerUrl(workspaceUrl);
  if (!webContents || webContents.isDestroyed()) return false;
  const api = new URL('api/v1/', workspaceUrl.replace(/\/?$/, '/')).href;
  try {
    const allowed: unknown = await webContents.executeJavaScript(
      `(async (api, userId) => {
        const me = localStorage.getItem('Meteor.userId');
        const token = localStorage.getItem('Meteor.loginToken');
        if (!me || !token) return false;
        const get = (route) => fetch(api + route, { headers: { 'x-user-id': me, 'x-auth-token': token } })
          .then((response) => (response.ok ? response.json() : {}), () => ({}));
        const [{ subscription }, { roles = [] }, { update = [] }] = await Promise.all([
          get('subscriptions.getOne?roomId=' + encodeURIComponent([me, userId].sort().join(''))),
          get('me'),
          get('permissions.listAll'),
        ]);
        const createD = update.find((permission) => permission._id === 'create-d');
        return !!subscription || !!createD?.roles?.some((role) => roles.includes(role));
      })(${JSON.stringify(api)}, ${JSON.stringify(userId)})`
    );
    return allowed === true;
  } catch {
    // A view that is loading or logged out offers no direct message.
    return false;
  }
};
