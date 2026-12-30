import type { WebContents } from 'electron';

import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';

// Set by the deep links: importing them here would create an import cycle.
let openInWorkspace: (url: string, pageUrl: string) => boolean = () => false;

export const setWorkspaceLinkHandler = (
  handler: typeof openInWorkspace
): void => {
  openInWorkspace = handler;
};

/** Opens a link in the workspace that shows it, when it goes to that workspace. */
export const openWorkspaceLink = (url: string, page: WebContents): boolean =>
  openInWorkspace(url, page.getURL());

/** Opens a link that a user clicked in a workspace, there or outside the app. */
export const openClickedLink = async (
  url: string,
  page: WebContents
): Promise<void> => {
  if (openWorkspaceLink(url, page)) {
    return;
  }
  if (await isProtocolAllowed(url)) {
    await openExternal(url);
  }
};
