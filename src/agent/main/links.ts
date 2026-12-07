import { getWebContentsByServerUrl } from '../../ui/main/serverView';

export { openWorkspaceLink as openAgentLink } from '../../servers/main/openWorkspaceLink';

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
  userId: string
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
      `(async (api, userId, knownFor) => {
        const me = localStorage.getItem('Meteor.userId');
        const token = localStorage.getItem('Meteor.loginToken');
        if (!me || !token) return null;
        const get = (route) => fetch(api + route, { headers: { 'x-user-id': me, 'x-auth-token': token } })
          .then((response) => (response.ok ? response.json() : {}), () => ({}));
        const skip = me === knownFor;
        const [{ subscription }, { roles = [] }, { update = [] }] = await Promise.all([
          get('subscriptions.getOne?roomId=' + encodeURIComponent([me, userId].sort().join(''))),
          skip ? {} : get('me'),
          skip ? {} : get('permissions.listAll'),
        ]);
        const createD = update.find((permission) => permission._id === 'create-d');
        return {
          me,
          hasDirectMessage: !!subscription,
          mayCreate: skip ? null : !!createD?.roles?.some((role) => roles.includes(role)),
        };
      })(${JSON.stringify(api)}, ${JSON.stringify(userId)}, ${JSON.stringify(known?.viewUserId ?? null)})`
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
