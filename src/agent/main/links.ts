import {
  openWorkspaceLink,
  showRoute,
} from '../../servers/main/openWorkspaceLink';
import { findWorkspaceOf } from '../../servers/messageLinks';
import { select } from '../../store';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import type { DraftView } from './messages';

export { openWorkspaceLink as openAgentLink };

// The open composer saves the user's text when it closes; a slow save must not hold the draft back for long.
const COMPOSER_SAVE_TIMEOUT_MS = 3000;
const COMPOSER_SAVE_POLL_MS = 150;

/** The workspace view and the room path it shows, when it shows the room of one of the links. */
const viewShowing = (links: string[]) => {
  const target = new URL(links[0]);
  const workspaceUrl = findWorkspaceOf(
    target,
    select(({ servers }) => servers.map(({ url }) => url))
  );
  const view = workspaceUrl
    ? getWebContentsByServerUrl(workspaceUrl)
    : undefined;
  if (!view || view.isDestroyed() || !view.getURL()) return null;
  const current = new URL(view.getURL());
  if (current.origin !== target.origin) return null;
  // The room of a thread link; a thread shows over its room, with both composers.
  const room = links
    .map((link) => new URL(link).pathname.replace(/\/thread\/[^/]+$/, ''))
    .find(
      (path) =>
        current.pathname === path || current.pathname.startsWith(`${path}/`)
    );
  return room ? { view, room } : null;
};

/** The workspace view, as a saved draft needs it: a composer shows a draft only when it opens. */
export const draftView: DraftView = {
  shows: (links) => links.length > 0 && viewShowing(links) !== null,
  leaveRoom: async (links, storageKey) => {
    const showing = links.length > 0 ? viewShowing(links) : null;
    if (!showing) return false;
    const { view, room } = showing;
    const home = room.replace(
      /\/(?:channel|group|direct|live)\/[^/]+$/,
      '/home'
    );
    await showRoute(view, home);
    // The web client drops its unsaved text once the workspace has saved it as the draft.
    const deadline = Date.now() + COMPOSER_SAVE_TIMEOUT_MS;
    const saved = async (): Promise<void> => {
      const saving = await view
        .executeJavaScript(
          `localStorage.getItem(${JSON.stringify(storageKey)}) !== null`
        )
        .catch(() => false);
      if (!saving || Date.now() > deadline) return;
      await new Promise((resolve) =>
        setTimeout(resolve, COMPOSER_SAVE_POLL_MS)
      );
      return saved();
    };
    await saved();
    return true;
  },
  open: openWorkspaceLink,
};

// shortcut: a role or permission change shows on the cards after 5 minutes; listen to permission changes if that matters.
const CREATE_D_TTL_MS = 5 * 60_000;

/** Whether the view user may start a direct message, per workspace: the permission list is 373 KB on a large workspace. */
const createDirectMessages = new Map<
  string,
  { viewUserId: string; allowed: boolean; loadedAt: number }
>();

// A view that is stuck must not hold the card back.
const VIEW_ANSWER_TIMEOUT_MS = 3000;

/**
 * Whether the user logged in to the workspace view can open a direct message
 * with this person there: they have one already, or may start one (`create-d`),
 * as the workspace's own user card checks. The check runs in the view with its
 * own login, so its token never leaves the page.
 * Undefined when the view does not answer in time.
 */
export const canOpenDirectMessageInView = async (
  workspaceUrl: string,
  username: string
): Promise<boolean | undefined> => {
  const webContents = getWebContentsByServerUrl(workspaceUrl);
  if (!webContents || webContents.isDestroyed()) return false;
  const api = new URL('api/v1/', workspaceUrl.replace(/\/?$/, '/')).href;
  const cached = createDirectMessages.get(workspaceUrl);
  const known =
    cached && Date.now() - cached.loadedAt < CREATE_D_TTL_MS ? cached : null;
  try {
    // With the answer for this view user known, only the direct message is looked up.
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const pageAnswer = webContents.executeJavaScript(
      `(async (api, username, knownFor) => {
        const me = localStorage.getItem('Meteor.userId');
        const token = localStorage.getItem('Meteor.loginToken');
        if (!me || !token) return null;
        const get = (route) => fetch(api + route, { headers: { 'x-user-id': me, 'x-auth-token': token } })
          .then((response) => (response.ok ? response.json() : {}), () => ({}));
        const skip = me === knownFor;
        // A direct message carries the person's username as its name: its room ID is random on new workspaces.
        const [{ update: subscriptions = [] }, { roles = [] }, { update = [] }] = await Promise.all([
          get('subscriptions.get'),
          skip ? {} : get('me'),
          skip ? {} : get('permissions.listAll'),
        ]);
        const createD = update.find((permission) => permission._id === 'create-d');
        return {
          me,
          hasDirectMessage: subscriptions.some((s) => s.t === 'd' && s.name === username),
          mayCreate: skip ? null : !!createD?.roles?.some((role) => roles.includes(role)),
        };
      })(${JSON.stringify(api)}, ${JSON.stringify(username)}, ${JSON.stringify(known?.viewUserId ?? null)})`
    );
    const answer = (await Promise.race([
      pageAnswer,
      new Promise<'timeout'>((resolve) => {
        timeout = setTimeout(() => resolve('timeout'), VIEW_ANSWER_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timeout))) as
      | { me: string; hasDirectMessage: boolean; mayCreate: boolean | null }
      | null
      | 'timeout';
    if (answer === 'timeout') return undefined;
    if (!answer) return false;
    if (answer.mayCreate !== null) {
      createDirectMessages.set(workspaceUrl, {
        viewUserId: answer.me,
        allowed: answer.mayCreate,
        loadedAt: Date.now(),
      });
    }
    return (
      answer.hasDirectMessage === true ||
      (answer.mayCreate ?? known?.allowed) === true
    );
  } catch {
    // A view that is loading or logged out offers no direct message.
    return false;
  }
};
