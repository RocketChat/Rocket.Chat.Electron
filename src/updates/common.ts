import type { UiPreviewPullRequest } from '../ui/common';

export type UpdateConfiguration = {
  doCheckForUpdatesOnStartup: boolean;
  isEachUpdatesSettingConfigurable: boolean;
  isUpdatingAllowed: boolean;
  isUpdatingEnabled: boolean;
  skippedUpdateVersion: string | null;
  isReportEnabled: boolean;
  isHardwareAccelerationEnabled: boolean;
  isFlashFrameEnabled: boolean;
  isInternalVideoChatWindowEnabled: boolean;
  isVideoCallScreenCaptureFallbackEnabled: boolean;
  updateChannel: string;
  updateStore: UpdateStore;
};

/**
 * Which store-flavored update flow the current build uses, if any — routes
 * update checks through the store's own lookup/page instead of
 * electron-updater. `'mas'` (Mac App Store), `'windows'` (Microsoft Store),
 * `'snap'` (Snap Store), `'flatpak'` (Flathub).
 */
export type UpdateStore = 'mas' | 'windows' | 'snap' | 'flatpak' | null;

export type AppLevelUpdateConfiguration = {
  forced?: boolean;
  canUpdate?: boolean;
  autoUpdate?: boolean;
  skip?: string | null;
  channel?: string;
};

export type UserLevelUpdateConfiguration = {
  autoUpdate?: boolean;
  skip?: string | null;
  channel?: string;
};

export const UPDATE_CHANNELS = ['latest', 'beta', 'alpha'] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

export const isPullRequestNumber = (pr: unknown): pr is number =>
  typeof pr === 'number' && Number.isSafeInteger(pr) && pr > 0;

/** The update channel of a pull request's builds, stored like `latest` or `alpha`. */
export const pullRequestChannel = (pr: number): string => `pr-${pr}`;

/** The PR number of a pull request channel, or null for a release channel. */
export const parsePullRequestChannel = (channel: string): number | null => {
  const match = /^pr-([1-9]\d{0,8})$/.exec(channel);
  return match ? Number(match[1]) : null;
};

/**
 * The channel a version was built for: a PR build (`<version>-pr.<N>.<run>`)
 * belongs to `pr-<N>`, a prerelease to its id (`alpha`, `beta`), a release to
 * `latest`.
 */
export const getBuildChannel = (version: string): string => {
  const pr = /[-.]pr\.([1-9]\d{0,8})\.\d+$/.exec(version);
  if (pr) {
    return pullRequestChannel(Number(pr[1]));
  }

  return /^\d+\.\d+\.\d+-([0-9A-Za-z]+)/.exec(version)?.[1] ?? 'latest';
};

/** The newest build in a pull request's update feed for this platform. */
export type PullRequestBuild = {
  version: string;
  releaseDate?: string;
};

/** A pull request listed in Settings, whose builds the app can update from. */
export type TrackedPullRequest = {
  number: number;
  // The PR as GitHub last described it.
  pullRequest?: UiPreviewPullRequest;
  // `null` when the feed has no build for this platform yet.
  build?: PullRequestBuild | null;
};

/**
 * Download phase of an available update, driving the titlebar update label:
 * `idle` (available, not downloading yet) → `downloading` → `downloaded`.
 */
export type UpdateDownloadStatus = 'idle' | 'downloading' | 'downloaded';

/**
 * Outcome of a user-initiated update check, driving the transient titlebar
 * feedback label: `idle` (nothing to show) → `checking` → `upToDate` |
 * `failed`. Startup auto-checks never dispatch the requested action, so they
 * stay at `idle` and produce no titlebar feedback.
 */
export type UpdateCheckStatus = 'idle' | 'checking' | 'upToDate' | 'failed';
