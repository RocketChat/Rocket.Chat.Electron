import { EventEmitter } from 'events';

import type * as RocketchatLinks from '../rocketchatLinks';

const OTHER_APP = '/apps/Rocket.Chat';
const LOGIN_URL = new URL('https://chat.example.com/home?loginClient=desktop');

// The system gives a link type to one app: this one, another one or none.
let mockOwner: string | null;
const mockApp = Object.assign(new EventEmitter(), {
  isDefaultProtocolClient: () => mockOwner === 'us',
  setAsDefaultProtocolClient: jest.fn((_type: string, path = 'us') => {
    mockOwner = path;
    return true;
  }),
  getApplicationInfoForProtocol: async () => {
    if (!mockOwner) throw new Error('No app');
    return { path: mockOwner };
  },
});

const mockBuild = { protocol: 'acme-chat' };
const mockExistsSync = jest.fn();
const mockExecFile = jest.fn();
const mockExecFileSync = jest.fn();

jest.mock('electron', () => ({ app: mockApp }));
jest.mock('../../app/main/app', () => ({
  electronBuilderJsonInformation: mockBuild,
}));
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  existsSync: mockExistsSync,
}));
jest.mock('child_process', () => ({
  execFile: mockExecFile,
  execFileSync: mockExecFileSync,
}));
jest.mock('../../logging/scopes', () => ({
  loggers: { main: { warn: jest.fn() } },
}));

const originalPlatform = process.platform;

const load = (
  rocketchatLinks: 'shared' | 'always',
  platform: NodeJS.Platform = 'win32'
): typeof RocketchatLinks => {
  Object.defineProperty(process, 'platform', { value: platform });
  jest.doMock('../../brand.json', () => ({ rocketchatLinks }));
  return require('../rocketchatLinks');
};

beforeEach(() => {
  jest.resetModules();
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockApp.removeAllListeners();
  mockOwner = OTHER_APP;
  mockBuild.protocol = 'acme-chat';
  mockExistsSync.mockReturnValue(true);
  mockExecFile.mockImplementation((_file, _args, callback) =>
    callback(null, { stdout: `${mockOwner ?? ''}\n` })
  );
  mockExecFileSync.mockImplementation((file, args) => {
    mockOwner = file === 'osascript' ? args.at(-1) : args[1];
  });
});

afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(process, 'platform', { value: originalPlatform });
});

describe('at startup', () => {
  it.each(['darwin', 'win32', 'linux'] as const)(
    'leaves the links to another installed app on %s',
    async (platform) => {
      await load('shared', platform).takeFreeRocketchatLinks();
      expect(mockOwner).toBe(OTHER_APP);
    }
  );

  it.each(['darwin', 'win32', 'linux'] as const)(
    'takes the links when no app has them on %s',
    async (platform) => {
      mockOwner = null;
      await load('shared', platform).takeFreeRocketchatLinks();
      expect(mockOwner).toBe('us');
    }
  );

  it('takes the links of an app that was removed', async () => {
    mockExistsSync.mockReturnValue(false);
    await load('shared').takeFreeRocketchatLinks();
    expect(mockOwner).toBe('us');
  });

  it('takes the links from another app with "always"', async () => {
    await load('always').takeFreeRocketchatLinks();
    expect(mockOwner).toBe('us');
  });

  it('does not claim the own link type of the app again', async () => {
    mockBuild.protocol = 'rocketchat';
    await load('always').takeFreeRocketchatLinks();
    expect(mockApp.setAsDefaultProtocolClient).not.toHaveBeenCalled();
  });
});

describe('a login in the browser', () => {
  it.each(['darwin', 'win32', 'linux'] as const)(
    'comes back to this app, and then the other app has the links again on %s',
    async (platform) => {
      const links = load('shared', platform);

      await links.borrowRocketchatLinksForLogin(LOGIN_URL);
      expect(mockOwner).toBe('us');

      links.endBrowserLogin(LOGIN_URL.origin);
      expect(mockOwner).toBe(OTHER_APP);
    }
  );

  it('gives the links back when the user does not finish it', async () => {
    const links = load('shared');
    await links.borrowRocketchatLinksForLogin(LOGIN_URL);
    jest.advanceTimersByTime(9 * 60 * 1000);
    expect(mockOwner).toBe('us');

    // A second click starts the time again and keeps the first owner.
    await links.borrowRocketchatLinksForLogin(LOGIN_URL);
    jest.advanceTimersByTime(9 * 60 * 1000);
    expect(mockOwner).toBe('us');

    jest.advanceTimersByTime(60 * 1000);
    expect(mockOwner).toBe(OTHER_APP);
  });

  it('keeps the links until the logins of all workspaces are done', async () => {
    const links = load('shared');
    await links.borrowRocketchatLinksForLogin(LOGIN_URL);
    await links.borrowRocketchatLinksForLogin(
      new URL('https://other.example.com/home?loginClient=desktop')
    );

    links.endBrowserLogin('https://unknown.example.com');
    expect(mockOwner).toBe('us');

    links.endBrowserLogin('https://other.example.com');
    expect(mockOwner).toBe('us');

    links.endBrowserLogin(LOGIN_URL.origin);
    expect(mockOwner).toBe(OTHER_APP);
  });

  it('gives the links back when the workspace answers with another address', async () => {
    const links = load('shared');
    await links.borrowRocketchatLinksForLogin(LOGIN_URL);
    links.endBrowserLogin('https://alias.example.com');
    expect(mockOwner).toBe(OTHER_APP);
  });

  it('gives the links back when this app quits or restarts', async () => {
    await load('shared').borrowRocketchatLinksForLogin(LOGIN_URL);
    mockApp.emit('quit');
    expect(mockOwner).toBe(OTHER_APP);
    expect(mockApp.listenerCount('quit')).toBe(0);
  });

  it('leaves the links to an app that took them in the meantime', async () => {
    const links = load('shared');
    await links.borrowRocketchatLinksForLogin(LOGIN_URL);
    mockOwner = '/apps/Third';
    links.endBrowserLogin(LOGIN_URL.origin);
    expect(mockOwner).toBe('/apps/Third');
  });

  it.each([
    ['shared', null],
    ['always', OTHER_APP],
  ] as const)(
    'keeps the links with "%s" when the owner was %s',
    async (rocketchatLinks, owner) => {
      mockOwner = owner;
      const links = load(rocketchatLinks);
      await links.borrowRocketchatLinksForLogin(LOGIN_URL);
      links.endBrowserLogin(LOGIN_URL.origin);
      jest.runAllTimers();
      expect(mockOwner).toBe('us');
    }
  );

  it('changes nothing for another page', async () => {
    await load('shared').borrowRocketchatLinksForLogin(
      new URL('https://chat.example.com/home')
    );
    expect(mockOwner).toBe(OTHER_APP);
  });
});
