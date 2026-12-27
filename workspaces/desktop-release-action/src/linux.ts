import * as core from '@actions/core';
import type { SemVer } from 'semver';

import { run, runElectronBuilder } from './shell';

export const setupSnapcraft = (): Promise<void> =>
  core.group('Setup Snapcraft', async () => {
    await run(`sudo snap install snapcraft --classic --channel stable`);
  });

export const packOnLinux = (
  targets = 'tar.gz deb rpm snap AppImage'
): Promise<void> => runElectronBuilder(`--linux ${targets}`);

const snapChannels = ['edge', 'beta', 'candidate', 'stable'] as const;

type SnapChannel = (typeof snapChannels)[number];

export const getSnapLevel = ({
  prerelease,
}: Pick<SemVer, 'prerelease'>): SnapChannel => {
  if (prerelease.length === 0) return 'stable';
  return snapChannels.find((channel) => channel === prerelease[0]) ?? 'edge';
};

// One upload for all channels, because each upload creates a new revision.
export const uploadSnap = async (
  snapFilePath: string,
  level: SnapChannel
): Promise<void> => {
  const channels = snapChannels
    .slice(0, snapChannels.indexOf(level) + 1)
    .join(',');

  await core.group(
    `uploading ${snapFilePath} to Snapcraft in channels ${channels}`,
    () => run(`snapcraft upload --release=${channels} "${snapFilePath}"`)
  );
};
