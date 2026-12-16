import { net } from 'electron';

import { dispatch, listen, select } from '../store';
import { readUiPreviewPullRequest } from '../ui/main/serverView/uiPreviewPackage';
import {
  UPDATES_PULL_REQUEST_READ,
  UPDATES_PULL_REQUEST_TRACKED,
  UPDATES_PULL_REQUESTS_REFRESH_REQUESTED,
} from './actions';
import type { PullRequestBuild } from './common';
import { isPullRequestNumber } from './common';

// Only the pull request build workflow writes under this path, so it is what a
// pull request channel trusts in place of a release's signature checks.
const feedBase = 'https://s3.us-east-1.wasabisys.com/builds.cloud.rocket.chat/';

// The folders and channel files the pull request build workflow uploads.
const feeds = {
  darwin: { runner: 'macos-latest', channelFile: 'latest-mac.yml' },
  win32: { runner: 'windows-latest', channelFile: 'latest.yml' },
  linux: { runner: 'ubuntu-latest', channelFile: 'latest-linux.yml' },
} as const;

const feedOf = (platform: NodeJS.Platform) =>
  platform === 'darwin' || platform === 'win32' ? feeds[platform] : feeds.linux;

/** The folder a pull request's builds for this platform update from. */
export const getPullRequestFeedUrl = (
  pr: number,
  platform: NodeJS.Platform = process.platform
): string => `${feedBase}pr-${pr}/${feedOf(platform).runner}/`;

const feedTimeoutMs = 5000;

/**
 * The newest build in the feed, or null when the feed has none for this
 * platform: the bucket answers 403 for a missing file.
 */
export const readPullRequestBuild = async (
  pr: number
): Promise<PullRequestBuild | null> => {
  const response = await net.fetch(
    `${getPullRequestFeedUrl(pr)}${feedOf(process.platform).channelFile}`,
    { signal: AbortSignal.timeout(feedTimeoutMs) }
  );
  if (response.status === 403 || response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`pull request ${pr} feed responded ${response.status}`);
  }

  return parseChannelFile(await response.text());
};

/** Reads the two top-level fields Settings shows from an update channel file. */
export const parseChannelFile = (text: string): PullRequestBuild | null => {
  const field = (name: string) =>
    new RegExp(`^${name}:\\s*['"]?([^'"\\r\\n]+?)['"]?\\s*$`, 'm').exec(
      text
    )?.[1];

  const version = field('version');
  if (!version) {
    return null;
  }

  const releaseDate = field('releaseDate');
  return releaseDate ? { version, releaseDate } : { version };
};

const valueOf = <T>(result: PromiseSettledResult<T>): T | undefined => {
  if (result.status === 'fulfilled') {
    return result.value;
  }

  console.warn(
    'Could not read a tracked pull request:',
    result.reason instanceof Error ? result.reason.message : result.reason
  );
  return undefined;
};

// A failed read leaves the entry as it was, so GitHub's rate limit of 60
// requests an hour only makes titles stale.
const latestReads = new Map<number, symbol>();

// Settings reads the list each time it opens. GitHub is asked again only after
// this long, so 20 tracked pull requests stay under its limit of 60 an hour.
const gitHubReadIntervalMs = 30 * 60 * 1000;
const gitHubReadAt = new Map<number, number>();

const isGitHubReadRecent = (pr: number): boolean =>
  Date.now() - (gitHubReadAt.get(pr) ?? -Infinity) < gitHubReadIntervalMs;

const readTrackedPullRequest = async (
  pr: number,
  { canSkipGitHub = false } = {}
): Promise<void> => {
  const read = Symbol(pr);
  latestReads.set(pr, read);
  const [pullRequest, build] = await Promise.allSettled([
    canSkipGitHub && isGitHubReadRecent(pr)
      ? undefined
      : readUiPreviewPullRequest(String(pr), 'RocketChat/Rocket.Chat.Electron'),
    readPullRequestBuild(pr),
  ]);

  // An older read must not replace what a newer one stored.
  if (latestReads.get(pr) !== read) {
    return;
  }
  latestReads.delete(pr);
  if (pullRequest.status === 'fulfilled' && pullRequest.value) {
    gitHubReadAt.set(pr, Date.now());
  }

  dispatch({
    type: UPDATES_PULL_REQUEST_READ,
    payload: {
      number: pr,
      pullRequest: valueOf(pullRequest),
      build: valueOf(build),
    },
  });
};

/** Keeps the pull requests listed in Settings described from GitHub and their feeds. */
export const setupPullRequestTracking = (): void => {
  listen(UPDATES_PULL_REQUEST_TRACKED, (action) => {
    if (isPullRequestNumber(action.payload)) {
      void readTrackedPullRequest(action.payload);
    }
  });

  listen(UPDATES_PULL_REQUESTS_REFRESH_REQUESTED, () => {
    for (const { number, pullRequest } of select(
      ({ trackedPullRequests }) => trackedPullRequests
    )) {
      // An entry with no title yet always asks GitHub.
      void readTrackedPullRequest(number, {
        canSkipGitHub: pullRequest !== undefined,
      });
    }
  });
};
