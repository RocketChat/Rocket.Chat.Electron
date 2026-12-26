import { execFile as execFileCallback, execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { promisify } from 'util';

import { app } from 'electron';

import { electronBuilderJsonInformation } from '../app/main/app';
import brand from '../brand.json';
import { loggers } from '../logging/scopes';

const execFile = promisify(execFileCallback);

/**
 * Servers and other products, such as meeting invitations, always make links of
 * this type. The Rocket.Chat app and each white-label app can open them, but the
 * system gives them to only one app.
 */
export const ROCKETCHAT_LINK_TYPE = 'rocketchat';
const XDG_TYPE = `x-scheme-handler/${ROCKETCHAT_LINK_TYPE}`;

// Long enough for a second factor. A closed browser tab gives no signal.
const BROWSER_LOGIN_TIMEOUT_MS = 10 * 60 * 1000;

// Electron can only give the links to any other app, not to a named one.
const MAC_SET_OWNER_SCRIPT = `
ObjC.import('AppKit');
ObjC.bindFunction('LSSetDefaultHandlerForURLScheme', ['int', ['id', 'id']]);
function run([type, path]) {
  const { bundleIdentifier } = $.NSBundle.bundleWithPath(path);
  if ($.LSSetDefaultHandlerForURLScheme($(type), bundleIdentifier) !== 0) {
    throw new Error('Not changed');
  }
}`;

const isAlwaysOurs = brand.rocketchatLinks === 'always';

// shortcut: a crash or a log-off during a login keeps the links with this app.
// Save the lender to disk when users report that.
let lender: string | null = null;
let returnTimer: ReturnType<typeof setTimeout> | undefined;
const openLogins = new Set<string>();

/** The path, or on Linux the desktop file, of another app that opens these links. */
const findOtherOwner = async (): Promise<string | null> => {
  if (app.isDefaultProtocolClient(ROCKETCHAT_LINK_TYPE)) {
    return null;
  }
  try {
    if (process.platform === 'linux') {
      const { stdout } = await execFile('xdg-mime', [
        'query',
        'default',
        XDG_TYPE,
      ]);
      return stdout.trim() || null;
    }
    const { path } = await app.getApplicationInfoForProtocol(
      `${ROCKETCHAT_LINK_TYPE}://`
    );
    // Windows keeps the entry of an app that was removed.
    return existsSync(path) ? path : null;
  } catch {
    // No app opens these links.
    return null;
  }
};

/**
 * Opens rocketchat:// links from now on, unless another installed app does. The
 * app always claims its own link type, so this is only for an app with another one.
 */
export const takeFreeRocketchatLinks = async (): Promise<void> => {
  if (electronBuilderJsonInformation.protocol === ROCKETCHAT_LINK_TYPE) {
    return;
  }
  if (isAlwaysOurs || !(await findOtherOwner())) {
    app.setAsDefaultProtocolClient(ROCKETCHAT_LINK_TYPE);
  }
};

/** Gives the links back to the app that had them before a browser login. */
const returnRocketchatLinks = (): void => {
  if (!lender) {
    return;
  }
  const owner = lender;
  lender = null;
  openLogins.clear();
  clearTimeout(returnTimer);
  app.removeListener('quit', returnRocketchatLinks);

  // Another app can take the links while the login is open.
  if (!app.isDefaultProtocolClient(ROCKETCHAT_LINK_TYPE)) {
    return;
  }

  try {
    if (process.platform === 'darwin') {
      execFileSync('osascript', [
        '-l',
        'JavaScript',
        '-e',
        MAC_SET_OWNER_SCRIPT,
        ROCKETCHAT_LINK_TYPE,
        owner,
      ]);
    } else if (process.platform === 'win32') {
      app.setAsDefaultProtocolClient(ROCKETCHAT_LINK_TYPE, owner);
    } else {
      execFileSync('xdg-mime', ['default', owner, XDG_TYPE]);
    }
  } catch (error) {
    loggers.main.warn('Could not give the rocketchat:// links back', error);
  }
};

/** Gives the links back, unless the login of another workspace is still open. */
export const endBrowserLogin = (workspaceOrigin: string): void => {
  // A workspace can answer with another address. Only a single open login tells which one it is.
  const isKnown = openLogins.delete(workspaceOrigin);
  if (openLogins.size > (isKnown ? 0 : 1)) {
    return;
  }
  returnRocketchatLinks();
};

/**
 * Makes sure that a login in the browser comes back to this app. The server ends
 * it with a rocketchat:// link that carries the login, so without this, another
 * installed app can get it.
 */
export const borrowRocketchatLinksForLogin = async (
  url: URL
): Promise<void> => {
  if (url.searchParams.get('loginClient') !== 'desktop') {
    return;
  }

  const owner = isAlwaysOurs ? null : await findOtherOwner();
  app.setAsDefaultProtocolClient(ROCKETCHAT_LINK_TYPE);
  if (owner) {
    lender = owner;
  }
  if (!lender) {
    return;
  }

  openLogins.add(url.origin);
  clearTimeout(returnTimer);
  returnTimer = setTimeout(returnRocketchatLinks, BROWSER_LOGIN_TIMEOUT_MS);
  app.removeListener('quit', returnRocketchatLinks);
  // app.exit(), for example for a restart, skips 'will-quit'.
  app.addListener('quit', returnRocketchatLinks);
};
