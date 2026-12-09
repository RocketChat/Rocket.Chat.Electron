import { net } from 'electron';

import {
  getPullRequestFeedUrl,
  readPullRequestBuild,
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
});
