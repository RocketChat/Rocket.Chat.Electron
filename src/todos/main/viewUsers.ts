import { session } from 'electron';

import { watch } from '../../store';

// The web client writes this cookie on each login, and the app deletes it on a logout. It is a
// session cookie, so a start of the app finds none from the last run.
const USER_COOKIE = 'rc_uid';

const users = new Map<string, string>();
const followed = new Set<string>();

const follow = (workspaceUrl: string, onChange: () => void) => {
  if (followed.has(workspaceUrl)) return;
  followed.add(workspaceUrl);
  const { hostname } = new URL(workspaceUrl);
  session
    .fromPartition(`persist:${workspaceUrl}`)
    .cookies.on(
      'changed',
      (_event, { name, domain, value }, cause, removed) => {
        // Another site, such as a login provider, can have a cookie with the same name.
        if (name !== USER_COOKIE || domain?.replace(/^\./, '') !== hostname)
          return;
        // The new value of the cookie comes right after this one.
        if (removed && cause === 'overwrite') return;
        if (removed || !value) users.delete(workspaceUrl);
        else users.set(workspaceUrl, value);
        onChange();
      }
    );
};

/** The user logged in to the workspace view; undefined while nobody is, or before the view logs in. */
export const viewUserOf = (workspaceUrl: string) => users.get(workspaceUrl);

/** Follows the login of every workspace, also of those added later. It has to start before the views load. */
export const watchViewUsers = (onChange: () => void) =>
  watch(
    ({ servers }) => servers,
    (servers) => {
      for (const { url } of servers) follow(url, onChange);
    }
  );
