import type { WebContents } from 'electron';
import { app } from 'electron';

import {
  electronBuilderJsonInformation,
  packageJsonInformation,
} from '../app/main/app';
import { loggers } from '../logging/scopes';
import { getServerLoadUrl, ServerUrlResolutionStatus } from '../servers/common';
import { convertToURL, resolveServerUrl } from '../servers/main';
import { select, dispatch } from '../store';
import { openTelephonyDialpad } from '../telephony/dialpad';
import { parseTelephonyLink } from '../telephony/links';
import {
  askForDeepLinkSignIn,
  askForServerAddition,
  warnAboutInvalidServerUrl,
  warnAboutServerAdditionDisabled,
  warnAboutUnreachableServer,
} from '../ui/main/dialogs';
import { getRootWindow } from '../ui/main/rootWindow';
import { getWebContentsByServerUrl } from '../ui/main/serverView';
import {
  isConferenceCallPageUrl,
  requestConferenceWindow,
} from '../ui/main/serverView/conferenceWindow';
import { setWorkspaceLinkHandler } from '../ui/main/serverView/openClickedLink';
import type { UiPreviewSource } from '../ui/main/serverView/uiPreview';
import {
  isUiPreviewAllowed,
  parseUiPreviewFlag,
  requestUiPreviewWithDialog,
} from '../ui/main/serverView/uiPreview';
import { selectIsAddNewServersEnabled } from '../ui/selectors';
import * as urls from '../urls';
import { DEEP_LINKS_SERVER_FOCUSED, DEEP_LINKS_SERVER_ADDED } from './actions';
import { ROCKETCHAT_LINK_TYPE, endBrowserLogin } from './rocketchatLinks';

export type { TelephonyLink } from '../telephony/common';
export { openTelephonyDialpad as performTelephonyCall } from '../telephony/dialpad';
export { parseTelephonyLink } from '../telephony/links';

const pendingOpenUrls: string[] = [];
let isOpenUrlProcessingReady = false;

const isDefinedProtocol = (parsedUrl: URL): boolean =>
  [electronBuilderJsonInformation.protocol, ROCKETCHAT_LINK_TYPE].includes(
    parsedUrl.protocol.slice(0, -1)
  );

const isGoUrlShortener = (parsedUrl: URL): boolean =>
  parsedUrl.protocol === 'https:' &&
  parsedUrl.hostname === packageJsonInformation.goUrlShortener;

const parseDeepLink = (
  input: string
): { action: string; args: URLSearchParams } | null => {
  if (/^--/.test(input)) {
    // input is a CLI flag
    return null;
  }

  let url: URL;

  try {
    url = new URL(input);
  } catch (error) {
    return null;
  }

  if (!isDefinedProtocol(url) && !isGoUrlShortener(url)) {
    return null;
  }

  // The server puts the action after its `DeepLink_Url` setting, so the text
  // before it can be `acme-chat:`, `acme-chat://chat.acme.example` or a go link.
  const action =
    `${url.hostname}${url.pathname}`.split('/').filter(Boolean).pop() ?? '';
  return { action, args: url.searchParams };
};

export const getDeepLinkArgs = (argv: string[]): string[] =>
  argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((arg) => parseTelephonyLink(arg) || parseDeepLink(arg));

export let processDeepLinksInArgs = async (): Promise<void> => undefined;

const focusRootWindow = async (): Promise<void> => {
  const browserWindow = await getRootWindow();

  if (!browserWindow.isVisible()) {
    browserWindow.showInactive();
  }
  browserWindow.focus();
};

type AuthenticationParams = {
  host: string;
  token: string;
  userId: string;
};

type SamlAuthenticationParams = {
  host: string;
  credentialToken: string;
};

type OpenRoomParams = {
  host: string;
  path: string;
  token?: string;
  userId?: string;
};

type InviteParams = {
  host: string;
  path: string;
};

// The server names its host without the scheme, and marks an HTTP site.
const getLinkedHost = (args: URLSearchParams): string | undefined => {
  const host = args.get('host') ?? undefined;
  return host && args.get('secure') === 'no' && !/^https?:\/\//.test(host)
    ? `http://${host}`
    : host;
};

const parseServerUrl = (url: string): URL | undefined => {
  try {
    return convertToURL(url);
  } catch {
    return undefined;
  }
};

/**
 * Finds the address to use for a link to an added workspace, with the scheme of
 * the saved one. A link can name a rocket.chat workspace by its subdomain
 * alone. A link that asks for HTTPS never goes to a workspace saved with HTTP,
 * because it can carry credentials. A login names only the origin, also of a
 * workspace in a subfolder. In each other link, that names the root of the site.
 */
const findAddedServerAddress = (
  link: string,
  isLogin = false
): string | undefined => {
  const addedUrls = select(({ servers }) => servers).map((server) =>
    parseServerUrl(server.url)
  );
  const addresses = /^[\w-]+$/.test(link)
    ? [link, urls.rocketchat.subdomain(link)]
    : [link];

  for (const address of addresses) {
    const url = parseServerUrl(address);
    const added =
      url &&
      (addedUrls.find((saved) => saved?.origin === url.origin) ??
        addedUrls.find((saved) => saved?.host === url.host));
    const isDowngrade =
      link.startsWith('https://') && added?.protocol === 'http:';
    if (added && !isDowngrade) {
      url.protocol = added.protocol;
      const isOnlyOne =
        addedUrls.filter((saved) => saved?.origin === added.origin).length ===
        1;
      return isLogin && url.pathname === '/' && isOnlyOne
        ? added.href
        : url.href;
    }
  }

  return undefined;
};

const confirmServerAddition = async (serverUrl: string): Promise<boolean> => {
  if (select(selectIsAddNewServersEnabled) === false) {
    await warnAboutServerAdditionDisabled();
    return false;
  }

  return askForServerAddition(serverUrl);
};

/**
 * Runs a deep link action on the workspace the link names. A link can come from
 * anywhere, so no request goes to a host that is not an added workspace until
 * the user agrees to add it.
 */
const performOnServer = async (
  url: string,
  action: (serverUrl: string) => Promise<void>,
  isLogin = false
): Promise<void> => {
  const addedAddress = findAddedServerAddress(url, isLogin);
  // A link without a valid host goes on, to get the invalid address message.
  const newServerUrl = addedAddress ? undefined : parseServerUrl(url);

  if (newServerUrl && !(await confirmServerAddition(newServerUrl.href))) {
    return;
  }

  const [serverUrl, status, error] = await resolveServerUrl(
    addedAddress ?? url
  );

  const isServerAdded = select(({ servers }) =>
    servers.some((server) => server.url === serverUrl)
  );

  if (status !== ServerUrlResolutionStatus.OK) {
    const warn = isServerAdded
      ? warnAboutUnreachableServer
      : warnAboutInvalidServerUrl;
    await warn(serverUrl, error?.message ?? '');
    return;
  }

  if (isServerAdded) {
    dispatch({ type: DEEP_LINKS_SERVER_FOCUSED, payload: serverUrl });
    await action(serverUrl);
    return;
  }

  // The answer covers only the origin the user saw: not another host, and not
  // plain HTTP in place of HTTPS.
  const hasConsent =
    newServerUrl !== undefined &&
    parseServerUrl(serverUrl)?.origin === newServerUrl.origin;

  if (!hasConsent && !(await confirmServerAddition(serverUrl))) {
    return;
  }

  dispatch({
    type: DEEP_LINKS_SERVER_ADDED,
    payload: serverUrl,
  });
  await action(serverUrl);
};

// A workspace URL can hold user:pass credentials for the HTTP login handler,
// but its pages must load without them (see getServerLoadUrl).
const getServerPageUrl = (path: string, serverUrl: string): URL =>
  new URL(path, getServerLoadUrl(serverUrl));

// A server in a subfolder puts the folder in the host and also in the path.
const withoutSubfolder = (path: string, serverUrl: string): string => {
  const { pathname: folder } = getServerPageUrl('', serverUrl);
  const page = path.startsWith('/') ? path : `/${path}`;
  return page.slice(page.startsWith(folder) ? folder.length : 1);
};

function getWebContents(serverUrl: string): Promise<WebContents>;
function getWebContents(
  serverUrl: string,
  timeoutMs: number
): Promise<WebContents | null>;
function getWebContents(
  serverUrl: string,
  timeoutMs?: number
): Promise<WebContents | null> {
  return new Promise((resolve) => {
    const deadline =
      timeoutMs !== undefined ? Date.now() + timeoutMs : undefined;

    const poll = (): void => {
      const webContents = getWebContentsByServerUrl(serverUrl);
      if (webContents) {
        resolve(webContents);
        return;
      }

      if (deadline !== undefined && Date.now() >= deadline) {
        resolve(null);
        return;
      }

      setTimeout(poll, 100);
    };

    poll();
  });
}

// The URL can carry a `resumeToken` or a SAML `credentialToken`, so a failed
// navigation logs only the origin and the error code.
const navigateServerView = (webContents: WebContents, url: string): void => {
  webContents.loadURL(url).catch((error: { code?: string }) => {
    loggers.main.warn('Deep link navigation failed', {
      origin: new URL(url).origin,
      code: error?.code,
    });
  });
};

// Only a plain room, invite or conference page opens without a question. The
// web client signs in from several paths and parameters, and a link can put any
// of them in its `path`.
const canSignIn = (url: URL, serverUrl: string): boolean => {
  const { pathname: basePath } = getServerPageUrl('', serverUrl);
  const page = url.pathname.startsWith(basePath)
    ? url.pathname.slice(basePath.length)
    : url.pathname;

  return (
    !/^(direct|group|channel|live|livechat|invite|conference)\//.test(page) ||
    [...url.searchParams.keys()].some((key) =>
      /token|credential|^login/i.test(key)
    )
  );
};

/**
 * Asks before a page from a deep link can sign the user in, also on an added
 * workspace: the link can come from anyone.
 */
const confirmSignIn = async (url: URL, serverUrl: string): Promise<boolean> =>
  !canSignIn(url, serverUrl) || askForDeepLinkSignIn(serverUrl);

const openServerPage = async (url: URL, serverUrl: string): Promise<void> => {
  if (!(await confirmSignIn(url, serverUrl))) {
    return;
  }
  const webContents = await getWebContents(serverUrl);
  navigateServerView(webContents, url.href);
};

const performAuthentication = async ({
  host,
  token,
  userId,
}: AuthenticationParams): Promise<void> =>
  performOnServer(
    host,
    async (serverUrl) => {
      const url = getServerPageUrl('home', serverUrl);
      url.searchParams.append('resumeToken', token);
      url.searchParams.append('userId', userId);

      await openServerPage(url, serverUrl);
    },
    true
  );

const performSamlAuthentication = async ({
  host,
  credentialToken,
}: SamlAuthenticationParams): Promise<void> => {
  return performOnServer(
    host,
    async (serverUrl) => {
      const url = getServerPageUrl(
        `saml/${encodeURIComponent(credentialToken)}`,
        serverUrl
      );

      await openServerPage(url, serverUrl);
    },
    true
  );
};

// https://docs.rocket.chat/docs/deep-linking#room-links
const performOpenRoom = async ({
  host,
  path,
  token,
  userId,
}: OpenRoomParams): Promise<void> =>
  performOnServer(host, async (serverUrl) => {
    const page = withoutSubfolder(path, serverUrl);
    if (!/^(direct|group|channel|live|livechat)\/[^/?#]/.test(page)) {
      return;
    }
    const url = getServerPageUrl(page, serverUrl);
    if (token && userId) {
      url.searchParams.append('resumeToken', token);
      url.searchParams.append('userId', userId);
    }

    await openServerPage(url, serverUrl);
  });

const performInvite = async ({ host, path }: InviteParams): Promise<void> =>
  performOnServer(host, async (serverUrl) => {
    const page = withoutSubfolder(path, serverUrl);
    if (!/^invite\//.test(page)) {
      return;
    }
    await openServerPage(getServerPageUrl(page, serverUrl), serverUrl);
  });

const performConference = async ({ host, path }: InviteParams): Promise<void> =>
  performOnServer(host, async (serverUrl) => {
    const page = withoutSubfolder(path, serverUrl);
    if (!/^conference\//.test(page)) {
      return;
    }
    const url = getServerPageUrl(page, serverUrl);
    if (!(await confirmSignIn(url, serverUrl))) {
      return;
    }
    const { href } = url;
    const webContents = await getWebContents(serverUrl);

    if (isConferenceCallPageUrl(href, serverUrl)) {
      requestConferenceWindow(serverUrl, webContents, href);
      return;
    }

    navigateServerView(webContents, href);
  });

const performAuthDeepLink = async (args: URLSearchParams): Promise<void> => {
  const host = getLinkedHost(args);

  if (args.get('type') === 'saml') {
    const credentialToken = args.get('credentialToken') ?? undefined;
    if (host && credentialToken) {
      await performSamlAuthentication({ host, credentialToken });
    }
    return;
  }

  const token = args.get('token') ?? undefined;
  const userId = args.get('userId') ?? undefined;
  if (host && token && userId) {
    await performAuthentication({ host, token, userId });
    return;
  }
  // https://docs.rocket.chat/docs/deep-linking: only a host adds the workspace.
  if (host && !token && !userId) {
    await performOnServer(host, async () => undefined);
  }
};

const performUiPreview = async ({
  host,
  ...source
}: UiPreviewSource & { host?: string }): Promise<void> => {
  if (!(await isUiPreviewAllowed())) {
    return;
  }

  if (host) {
    await performOnServer(host, async (serverUrl) => {
      await requestUiPreviewWithDialog(serverUrl, source);
    });
    return;
  }

  const focusedServerUrl = select(({ currentView }) =>
    typeof currentView === 'object' ? currentView.url : undefined
  );
  if (focusedServerUrl) {
    await requestUiPreviewWithDialog(focusedServerUrl, source);
  }
};

const processDeepLink = async (deepLink: string): Promise<void> => {
  const telephonyLink = parseTelephonyLink(deepLink);
  if (telephonyLink) {
    const isTelephonyEnabled = select(
      ({ isTelephonyEnabled }) => isTelephonyEnabled
    );
    if (!isTelephonyEnabled) {
      return;
    }
    await openTelephonyDialpad(telephonyLink);
    return;
  }

  const parsedDeepLink = parseDeepLink(deepLink);

  if (!parsedDeepLink) {
    return;
  }

  const { action, args } = parsedDeepLink;

  switch (action) {
    case 'auth': {
      // A link without a login can come from any page while a login is open.
      if (args.has('token') || args.has('credentialToken')) {
        endBrowserLogin(args.get('host') ?? '');
      }
      await performAuthDeepLink(args);
      break;
    }

    case 'room': {
      const host = getLinkedHost(args);
      const path = args.get('path') ?? undefined;
      const token = args.get('token') ?? undefined;
      const userId = args.get('userId') ?? undefined;
      if (host && path) {
        await performOpenRoom({ host, path, token, userId });
      }
      break;
    }

    case 'invite': {
      const host = getLinkedHost(args);
      const path = args.get('path') ?? undefined;
      if (host && path) {
        await performInvite({ host, path });
      }
      break;
    }

    case 'ui-preview': {
      await performUiPreview({
        host: getLinkedHost(args),
        bundle: args.get('bundle') ?? undefined,
        develop: parseUiPreviewFlag(args.get('develop')),
        pr: args.get('pr') ?? undefined,
        sha: args.get('sha') ?? undefined,
      });
      break;
    }

    case 'conference': {
      const host = getLinkedHost(args);
      const path = args.get('path') ?? undefined;
      if (host && path) {
        await performConference({ host, path });
      }
      break;
    }
  }
};

/**
 * Opens a room or an invite of the workspace that shows the link. The system can
 * give a rocketchat:// link to another app. Embedded content can open links
 * without a click, so all other links keep the question about external apps.
 */
const openInWorkspace = (link: string, pageUrl: string): boolean => {
  const deepLink = parseDeepLink(link);
  const host = deepLink && getLinkedHost(deepLink.args);
  const address = host && findAddedServerAddress(host);

  if (
    !address ||
    !/^(room|invite)$/.test(deepLink.action) ||
    !deepLink.args.get('path') ||
    parseServerUrl(pageUrl)?.origin !== new URL(address).origin
  ) {
    return false;
  }

  void processDeepLink(link);
  return true;
};

export const setupDeepLinks = (): void => {
  pendingOpenUrls.length = 0;
  isOpenUrlProcessingReady = false;

  setWorkspaceLinkHandler(openInWorkspace);

  app.addListener('open-url', async (event, url): Promise<void> => {
    event.preventDefault();

    if (!isOpenUrlProcessingReady) {
      pendingOpenUrls.push(url);
      return;
    }

    await focusRootWindow();
    await processDeepLink(url);
  });

  const processQueuedOpenUrls = async (): Promise<void> => {
    const urls = pendingOpenUrls.splice(0);

    for (const url of urls) {
      // eslint-disable-next-line no-await-in-loop
      await focusRootWindow();
      // eslint-disable-next-line no-await-in-loop
      await processDeepLink(url);
    }
  };

  app.addListener('second-instance', async (event, argv): Promise<void> => {
    event.preventDefault();

    const browserWindow = await getRootWindow();

    loggers.ui.info(
      'Second instance launched; revealing the running root window',
      JSON.stringify({
        isVisible: browserWindow?.isVisible(),
        isMinimized: browserWindow?.isMinimized(),
      })
    );

    if (browserWindow && !browserWindow.isVisible()) {
      browserWindow.showInactive();
    }
    if (browserWindow) browserWindow.focus();

    const args = getDeepLinkArgs(argv);

    for (const arg of args) {
      // eslint-disable-next-line no-await-in-loop
      await processDeepLink(arg);
    }
  });

  processDeepLinksInArgs = async (): Promise<void> => {
    isOpenUrlProcessingReady = true;

    await processQueuedOpenUrls();

    const args = getDeepLinkArgs(process.argv);

    for (const arg of args) {
      // --start-hidden leaves the window in the tray.
      // eslint-disable-next-line no-await-in-loop
      await focusRootWindow();
      // eslint-disable-next-line no-await-in-loop
      await processDeepLink(arg);
    }
  };
};
