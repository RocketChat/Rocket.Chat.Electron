import { isProtocolAllowed } from '../../../navigation/main';
import { openExternal } from '../../../utils/browserLauncher';

// Set by the deep links: importing them here would create an import cycle.
let openInApp: (url: string) => boolean = () => false;

export const setAppLinkHandler = (handler: (url: string) => boolean): void => {
  openInApp = handler;
};

/** Opens a link in this app when it goes to one of its workspaces. */
export const openAppLink = (url: string): boolean => openInApp(url);

/** Opens a link that a user clicked in a workspace, in this app or outside it. */
export const openClickedLink = async (url: string): Promise<void> => {
  if (openAppLink(url)) {
    return;
  }
  if (await isProtocolAllowed(url)) {
    await openExternal(url);
  }
};
