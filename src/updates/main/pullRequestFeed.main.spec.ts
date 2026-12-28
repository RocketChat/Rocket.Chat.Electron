import { net } from 'electron';

import { dispatch, listen, select } from '../../store';
import { readUiPreviewPullRequest } from '../../ui/main/serverView/uiPreviewPackage';
import {
  UPDATES_PULL_REQUEST_READ,
  UPDATES_PULL_REQUEST_TRACKED,
  UPDATES_PULL_REQUESTS_REFRESH_REQUESTED,
} from '../actions';
import {
  getPullRequestFeedUrl,
  readPullRequestBuild,
  setupPullRequestTracking,
} from '../pullRequestFeed';

jest.mock('electron', () => ({
  net: { fetch: jest.fn() },
}));

jest.mock('../../store', () => ({
  dispatch: jest.fn(),
  listen: jest.fn(),
  select: jest.fn(),
}));

jest.mock('../../ui/main/serverView/uiPreviewPackage', () => ({
  readUiPreviewPullRequest: jest.fn(),
}));

const respond = (status: number, body = '') =>
  jest
    .mocked(net.fetch)
    .mockResolvedValue(new Response(status === 204 ? null : body, { status }));

describe('updates/pullRequestFeed', () => {
  it.each([
    ['darwin', 'macos-latest'],
    ['win32', 'windows-latest'],
    ['linux', 'ubuntu-latest'],
  ] as const)('reads %s builds from the %s folder', (platform, runner) => {
    expect(getPullRequestFeedUrl(3700, platform)).toBe(
      `https://s3.us-east-1.wasabisys.com/builds.cloud.rocket.chat/pr-3700/${runner}/`
    );
  });

  it('reads the version and date of the newest build', async () => {
    respond(
      200,
      [
        'version: 4.19.0-pr.3700.2190',
        'files:',
        '  - url: rocketchat-4.19.0-pr.3700.2190-mac.zip',
        "releaseDate: '2026-12-04T19:03:21.123Z'",
      ].join('\n')
    );
    await expect(readPullRequestBuild(3700)).resolves.toEqual({
      version: '4.19.0-pr.3700.2190',
      releaseDate: '2026-12-04T19:03:21.123Z',
    });
  });

  it.each([403, 404])(
    'reads a %s as no build for this platform',
    async (status) => {
      respond(status);
      await expect(readPullRequestBuild(3700)).resolves.toBeNull();
    }
  );

  it('fails on any other error, so the entry keeps what it showed', async () => {
    respond(500);
    await expect(readPullRequestBuild(3700)).rejects.toThrow('500');
  });

  it('drops an older read that ends after a newer one', async () => {
    const listeners = new Map<string, () => void>();
    jest.mocked(listen).mockImplementation((type: any, handler: any) => {
      listeners.set(type, handler);
      return () => undefined;
    });
    jest.mocked(select).mockReturnValue([{ number: 3700 }]);
    let finishOlderRead: (value: undefined) => void = () => undefined;
    jest
      .mocked(readUiPreviewPullRequest)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          finishOlderRead = resolve;
        })
      )
      .mockResolvedValue(undefined);
    respond(200, 'version: 4.19.0-pr.3700.2202\n');
    setupPullRequestTracking();
    const refresh = listeners.get(UPDATES_PULL_REQUESTS_REFRESH_REQUESTED);

    refresh?.();
    refresh?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    finishOlderRead(undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const reads = jest
      .mocked(dispatch)
      .mock.calls.filter(
        ([action]) => action.type === UPDATES_PULL_REQUEST_READ
      );
    expect(reads).toHaveLength(1);
  });

  it('asks GitHub again on a Settings refresh only after 30 min, and reads the feed each time', async () => {
    const listeners = new Map<string, (action?: unknown) => void>();
    jest.mocked(listen).mockImplementation((type: any, handler: any) => {
      listeners.set(type, handler);
      return () => undefined;
    });
    jest
      .mocked(select)
      .mockReturnValue([
        { number: 3720, pullRequest: { title: 'Saved', state: 'open' } },
      ]);
    jest
      .mocked(readUiPreviewPullRequest)
      .mockReset()
      .mockResolvedValue({
        title: 'Update from pull request builds',
        state: 'open',
      } as any);
    jest.mocked(net.fetch).mockReset();
    respond(200, 'version: 4.20.0-pr.3720.1\n');
    const now = jest.spyOn(Date, 'now').mockReturnValue(0);
    setupPullRequestTracking();
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const refresh = async (at: number) => {
      now.mockReturnValue(at);
      listeners.get(UPDATES_PULL_REQUESTS_REFRESH_REQUESTED)?.();
      await settle();
    };

    await refresh(0);
    await refresh(29 * 60 * 1000);
    expect(readUiPreviewPullRequest).toHaveBeenCalledTimes(1);
    expect(net.fetch).toHaveBeenCalledTimes(2);

    await refresh(31 * 60 * 1000);
    expect(readUiPreviewPullRequest).toHaveBeenCalledTimes(2);

    // Adding a pull request to the list always asks GitHub.
    listeners.get(UPDATES_PULL_REQUEST_TRACKED)?.({
      type: UPDATES_PULL_REQUEST_TRACKED,
      payload: 3720,
    });
    await settle();
    expect(readUiPreviewPullRequest).toHaveBeenCalledTimes(3);
    now.mockRestore();
  });

  it('asks GitHub on a Settings refresh for an entry that has no title, even after a recent read', async () => {
    const listeners = new Map<string, (action?: unknown) => void>();
    jest.mocked(listen).mockImplementation((type: any, handler: any) => {
      listeners.set(type, handler);
      return () => undefined;
    });
    jest
      .mocked(readUiPreviewPullRequest)
      .mockReset()
      .mockResolvedValue({ title: 'Saved', state: 'open' } as any);
    respond(200, 'version: 4.20.0-pr.3730.1\n');
    setupPullRequestTracking();
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

    // A read that succeeds, then the entry is removed and added again.
    listeners.get(UPDATES_PULL_REQUEST_TRACKED)?.({
      type: UPDATES_PULL_REQUEST_TRACKED,
      payload: 3730,
    });
    await settle();
    // The entry added again has no title, because its first read failed.
    jest.mocked(select).mockReturnValue([{ number: 3730 }]);
    listeners.get(UPDATES_PULL_REQUESTS_REFRESH_REQUESTED)?.();
    await settle();

    expect(readUiPreviewPullRequest).toHaveBeenCalledTimes(2);
  });
});
