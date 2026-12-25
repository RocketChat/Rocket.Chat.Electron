import type { WebContents } from 'electron';

// A view that is stuck must not hold the caller back.
const VIEW_ANSWER_TIMEOUT_MS = 3000;

/**
 * Asks the workspace through its view, with the view's own login, so the token
 * never leaves the page. `read` is the source of a function that runs in the page:
 * it gets `get`, which reads an API route as JSON, then the user's ID, then `args`.
 * Null when the view cannot tell, such as a view that is loading or logged out, or
 * when it does not answer in `timeoutMs`.
 */
export const readInView = async <T>(
  webContents: WebContents,
  workspaceUrl: string,
  read: string,
  args: unknown[],
  timeoutMs = VIEW_ANSWER_TIMEOUT_MS
): Promise<T | null> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const api = new URL('api/v1/', workspaceUrl.replace(/\/?$/, '/')).href;
    return await Promise.race([
      webContents.executeJavaScript(
        `(async (api, args, askedAt) => {
          // The caller stopped waiting: a view that was stuck must not send its late requests at once.
          if (Date.now() - askedAt > ${timeoutMs}) return null;
          // A page of another site, such as a login provider, has another site's login.
          if (location.origin !== new URL(api).origin) return null;
          const me = localStorage.getItem('Meteor.userId');
          const token = localStorage.getItem('Meteor.loginToken');
          if (!me || !token) return null;
          // A redirect would carry the login to another address.
          const get = (route) => fetch(api + route, { redirect: 'error', headers: { 'x-user-id': me, 'x-auth-token': token } })
            .then((response) => (response.ok ? response.json() : {}), () => ({}));
          return (${read})(get, me, ...args);
        })(${JSON.stringify(api)}, ${JSON.stringify(args)}, ${Date.now()})`
      ) as Promise<T | null>,
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};
