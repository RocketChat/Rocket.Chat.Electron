import { runInNewContext } from 'node:vm';

import type { WebContents } from 'electron';

import { readInView } from './view';

const WORKSPACE = 'https://chat.example.com/';
const READ = `async (get, me, route) => ({ me, ...(await get(route)) })`;

/** A view whose page is at `origin`, and runs the script `late` ms after the caller asked. */
const view = ({ origin = 'https://chat.example.com', late = 0 } = {}) => {
  const fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({ answer: 42 }),
  }));
  const contents = {
    executeJavaScript: jest.fn((script: string) =>
      runInNewContext(script, {
        location: { origin },
        localStorage: { getItem: (key: string) => `value of ${key}` },
        fetch,
        URL,
        Date: { now: () => Date.now() + late },
      })
    ),
  } as unknown as WebContents;
  return { contents, fetch };
};

describe('readInView', () => {
  it('reads a route with the login of the page, and follows no redirect', async () => {
    const { contents, fetch } = view();
    await expect(
      readInView(contents, WORKSPACE, READ, ['info'])
    ).resolves.toEqual({ me: 'value of Meteor.userId', answer: 42 });
    expect(fetch).toHaveBeenCalledWith(`${WORKSPACE}api/v1/info`, {
      redirect: 'error',
      headers: {
        'x-user-id': 'value of Meteor.userId',
        'x-auth-token': 'value of Meteor.loginToken',
      },
    });
  });

  it('asks nothing in a page of another site', async () => {
    const { contents, fetch } = view({ origin: 'https://login.example.org' });
    await expect(
      readInView(contents, WORKSPACE, READ, ['info'])
    ).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('asks nothing when the page runs the script after the caller stopped waiting', async () => {
    const { contents, fetch } = view({ late: 3001 });
    await expect(
      readInView(contents, WORKSPACE, READ, ['info'])
    ).resolves.toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('gives null for a workspace address that is not a URL', async () => {
    const { contents } = view();
    await expect(
      readInView(contents, 'not a url', READ, [])
    ).resolves.toBeNull();
    expect(contents.executeJavaScript).not.toHaveBeenCalled();
  });

  it('waits longer for the answer when the caller gives a longer limit', async () => {
    jest.useFakeTimers();
    try {
      const { contents, fetch } = view();
      fetch.mockImplementation(
        () =>
          new Promise((resolve) => {
            setTimeout(
              () => resolve({ ok: true, json: async () => ({ answer: 42 }) }),
              5000
            );
          })
      );
      const quick = readInView(contents, WORKSPACE, READ, ['info']);
      const patient = readInView(contents, WORKSPACE, READ, ['info'], 20_000);
      await jest.advanceTimersByTimeAsync(5000);
      await expect(quick).resolves.toBeNull();
      await expect(patient).resolves.toMatchObject({ answer: 42 });

      // The page also keeps to the longer limit before it asks.
      const slow = view({ late: 3001 });
      await expect(
        readInView(slow.contents, WORKSPACE, READ, ['info'], 20_000)
      ).resolves.toMatchObject({ answer: 42 });
    } finally {
      jest.useRealTimers();
    }
  });
});
