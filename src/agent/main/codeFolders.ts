import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

import type { AgentCodeFolder } from '../common';

/** A path as the user typed it, with a leading ~ for their home folder. */
export const expandHome = (value: string) =>
  value.trim().replace(/^~(?=$|[\\/])/, homedir());

/** A code folder on this computer, with the repository that its `origin` remote names. */
export type CodeFolder = AgentCodeFolder & { repository?: string };

/** The host and path of a git remote, such as github.com/RocketChat/Rocket.Chat; never its credentials. */
export const repositoryOf = (url: string): string | undefined => {
  const scp = /^[\w.-]+@([\w.-]+):(.+)$/.exec(url.trim());
  let host: string;
  let pathname: string;
  if (scp) {
    [, host, pathname] = scp;
  } else {
    try {
      ({ hostname: host, pathname } = new URL(url.trim()));
    } catch {
      return undefined;
    }
  }
  const name = pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '');
  return host && name ? `${host}/${name}` : undefined;
};

/** The URL of the `origin` remote in a git config file. */
export const originUrlOf = (config: string) => {
  const section = /^\s*\[remote "origin"\]\s*$([^[]*)/m.exec(config)?.[1];
  return section && /^\s*url\s*=\s*(.+?)\s*$/m.exec(section)?.[1];
};

// A worktree or a submodule has a `.git` file that names its git folder; a worktree shares
// the config of its main checkout.
const gitConfigOf = async (folder: string) => {
  let gitFolder = path.join(folder, '.git');
  if ((await stat(gitFolder)).isFile()) {
    const pointer = /^gitdir:\s*(.+?)\s*$/m.exec(
      await readFile(gitFolder, 'utf8')
    )?.[1];
    if (!pointer) return undefined;
    gitFolder = path.resolve(folder, pointer);
    const common = await readFile(
      path.join(gitFolder, 'commondir'),
      'utf8'
    ).catch(() => null);
    if (common) gitFolder = path.resolve(gitFolder, common.trim());
  }
  return readFile(path.join(gitFolder, 'config'), 'utf8');
};

const repositoryIn = async (folder: string) => {
  try {
    const url = originUrlOf((await gitConfigOf(folder)) ?? '');
    return url ? repositoryOf(url) : undefined;
  } catch {
    return undefined;
  }
};

/** The code folders of the settings that exist on this computer, each one once. */
export const resolveCodeFolders = async (
  folders: readonly AgentCodeFolder[] | undefined
): Promise<CodeFolder[]> => {
  const found = await Promise.all(
    (Array.isArray(folders) ? folders : []).map(async (folder) => {
      if (typeof folder?.path !== 'string') return null;
      const folderPath = expandHome(folder.path).replace(/[\\/]+$/, '');
      if (
        !path.isAbsolute(folderPath) ||
        !(await stat(folderPath).catch(() => null))?.isDirectory()
      ) {
        return null;
      }
      const repository = await repositoryIn(folderPath);
      return {
        path: folderPath,
        about: typeof folder.about === 'string' ? folder.about.trim() : '',
        ...(repository && { repository }),
      };
    })
  );
  return found.filter(
    (folder, index): folder is CodeFolder =>
      folder !== null &&
      found.findIndex((other) => other?.path === folder.path) === index
  );
};
