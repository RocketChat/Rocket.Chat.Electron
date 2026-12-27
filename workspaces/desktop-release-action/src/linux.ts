import * as core from '@actions/core';
import type { SemVer } from 'semver';
import { gt, gte } from 'semver';

import { run, runAndBuffer, runElectronBuilder } from './shell';

export const setupSnapcraft = (): Promise<void> =>
  core.group('Setup Snapcraft', async () => {
    await run(`sudo snap install snapcraft --classic --channel stable`);
  });

export const packOnLinux = (
  targets = 'tar.gz deb rpm snap AppImage'
): Promise<void> => runElectronBuilder(`--linux ${targets}`);

const STORE_URL =
  'https://api.snapcraft.io/v2/snaps/info/rocketchat-desktop?fields=version';

type StoreInfo = {
  'channel-map': { channel: { name: string }; version: string }[];
};

const snapChannels = ['edge', 'beta', 'candidate', 'stable'];

const getTargetChannels = ([suffix]: SemVer['prerelease']): string[] => {
  switch (suffix) {
    case undefined:
      return snapChannels;
    case 'candidate':
    case 'rc':
      return ['edge', 'beta', 'candidate'];
    case 'beta':
      return ['edge', 'beta'];
    default:
      return ['edge'];
  }
};

// An empty channel serves the next more stable one.
const getServedVersion = (
  released: StoreInfo['channel-map'],
  name: string
): string | undefined =>
  snapChannels
    .slice(snapChannels.indexOf(name))
    .map(
      (fallback) =>
        released.find(({ channel }) => channel.name === fallback)?.version
    )
    .find(Boolean);

/**
 * The channels that the version moves forward. Snap clients follow a channel
 * even when its version goes back, and a snap is live while its GitHub release
 * is still a draft, so the store decides.
 */
export const getSnapChannels = async (
  version: SemVer,
  { replaceSameVersion }: { replaceSameVersion: boolean }
): Promise<string[]> => {
  const { 'channel-map': released }: StoreInfo = JSON.parse(
    await runAndBuffer(
      `curl -sSf --retry 3 -H "Snap-Device-Series: 16" "${STORE_URL}"`
    )
  );
  const isAllowedOver = replaceSameVersion ? gte : gt;

  return getTargetChannels(version.prerelease).filter((name) => {
    const served = getServedVersion(released, name);
    return served === undefined || isAllowedOver(version, served);
  });
};

// One upload for all channels, because each upload creates a new revision.
export const uploadSnap = async (
  snapFilePath: string,
  channels: string[]
): Promise<void> => {
  if (channels.length === 0) {
    core.warning(
      `skipping the Snapcraft upload of ${snapFilePath}: its channels already have this version or a newer one`
    );
    return;
  }

  const list = channels.join(',');

  await core.group(
    `uploading ${snapFilePath} to Snapcraft in channels ${list}`,
    () => run(`snapcraft upload --release=${list} "${snapFilePath}"`)
  );
};
