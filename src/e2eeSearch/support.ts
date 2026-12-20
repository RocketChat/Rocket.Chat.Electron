type Target = Pick<NodeJS.Process, 'platform' | 'arch' | 'mas'>;

// Local search ships only for macOS on Apple silicon, Windows x64 and Linux
// x64, outside the Mac App Store. Other builds offer no local search, so the
// web client shows that encrypted content cannot be searched.
export const isE2EESearchSupported = ({
  platform,
  arch,
  mas,
}: Target = process): boolean =>
  !mas &&
  ((platform === 'darwin' && arch === 'arm64') ||
    (platform === 'win32' && arch === 'x64') ||
    (platform === 'linux' && arch === 'x64'));
