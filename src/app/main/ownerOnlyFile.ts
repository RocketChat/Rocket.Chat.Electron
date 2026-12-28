import { chmodSync } from 'fs';

import type { IScopedLogger } from '../../logging/scopes';

// POSIX mode bits for app state. Windows ignores them.
export const ownerOnlyFileMode = 0o600;
export const ownerOnlyDirMode = 0o700;

// Restricts a file that an older build created with a looser mode. A missing
// file is not an error: it has not been created yet.
export const tightenExistingFile = (
  file: string,
  logger: IScopedLogger
): void => {
  if (process.platform === 'win32') {
    return;
  }

  try {
    chmodSync(file, ownerOnlyFileMode);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.warn(`Could not restrict ${file} to its owner`, error);
    }
  }
};
