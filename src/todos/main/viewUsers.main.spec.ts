import type { Cookie, Cookies } from 'electron';

import { viewUserOf, watchViewUsers } from './viewUsers';

const WORKSPACE = 'https://chat.example.com/';

type Listener = Parameters<Cookies['on']>[1];
const mockListeners: Record<string, Listener> = {};
jest.mock('electron', () => ({
  session: {
    fromPartition: (partition: string) => ({
      cookies: {
        on: (_event: string, listener: Listener) => {
          mockListeners[partition] = listener;
        },
      },
    }),
  },
}));
jest.mock('../../store', () => ({
  watch: (_selector: unknown, watcher: (servers: { url: string }[]) => void) =>
    watcher([{ url: 'https://chat.example.com/' }]),
}));

describe('viewUserOf', () => {
  it('follows the login and logout of the workspace view, and no cookie of another site', () => {
    const onChange = jest.fn();
    watchViewUsers(onChange);
    const change = (
      cookie: Partial<Cookie>,
      cause: Parameters<Listener>[2],
      removed: boolean
    ) =>
      mockListeners[`persist:${WORKSPACE}`](
        {} as never,
        {
          name: 'rc_uid',
          domain: 'chat.example.com',
          value: 'u1',
          ...cookie,
        } as Cookie,
        cause,
        removed
      );
    expect(viewUserOf(WORKSPACE)).toBeUndefined();

    change({ domain: 'login.example.org', value: 'evil' }, 'inserted', false);
    change({ name: 'rc_token' }, 'inserted', false);
    expect(viewUserOf(WORKSPACE)).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();

    change({}, 'inserted', false);
    expect(viewUserOf(WORKSPACE)).toBe('u1');
    // A new login writes over the cookie: the old value goes, the new one comes.
    change({}, 'overwrite', true);
    expect(viewUserOf(WORKSPACE)).toBe('u1');
    change({ value: 'u2' }, 'inserted', false);
    expect(viewUserOf(WORKSPACE)).toBe('u2');

    change({ value: 'u2' }, 'explicit', true);
    expect(viewUserOf(WORKSPACE)).toBeUndefined();
    expect(onChange).toHaveBeenCalledTimes(3);
  });
});
