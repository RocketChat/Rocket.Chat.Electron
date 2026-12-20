import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';

type WriteFileAtomicOptions = {
  // The file mode of a new file. The default keeps the file to the user.
  mode?: number;
  // Asked after the write and before the rename. False keeps `file` as it
  // was, for a caller whose answer came too late.
  shouldCommit?: () => boolean;
};

// Writes `file` so that a crash never leaves half of it: the data goes to a
// temp file next to it, which then replaces it. False when `shouldCommit`
// stopped the write. A failed write removes its temp file.
export const writeFileAtomic = async (
  file: string,
  data: string | Uint8Array,
  { mode = 0o600, shouldCommit }: WriteFileAtomicOptions = {}
): Promise<boolean> => {
  const temp = `${file}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(temp, data, { mode });
    if (shouldCommit && !shouldCommit()) {
      await rm(temp, { force: true });
      return false;
    }
    await rename(temp, file);
    return true;
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
};
