import { execFileSync } from 'child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { flipFuses } from '@electron/fuses';
import { notarize } from 'electron-notarize';

import {
  getProgIdPrefix,
  renderDefaultAppAssociations,
} from '../build/windowsNames';
import electronBuilderJson from '../electron-builder.json';

jest.mock('@electron/fuses', () => ({
  ...jest.requireActual('@electron/fuses'),
  flipFuses: jest.fn(),
}));

jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  execFileSync: jest.fn(),
}));

jest.mock('electron-notarize', () => ({
  notarize: jest.fn(),
}));

let mockBrand: object | undefined;

// A checkout with a branding folder must pass these specs too.
jest.mock('../build/brand', () => ({
  ...jest.requireActual('../build/brand'),
  loadBrand: () =>
    mockBrand ??
    jest
      .requireActual('../build/brand')
      .loadBrand(`${__dirname}/no-such-brand`),
}));

// The hooks are CommonJS files that electron-builder loads by path.
const { default: afterPack } = require('../build/afterPack');
const { default: afterSign } = require('../build/notarize');

const buildDir = path.join(__dirname, '..', 'build');
const wrapperSource = path.join(buildDir, 'linux', 'wrapper.sh');
const associationsSource = path.join(
  buildDir,
  'RocketChatDefaultAppAssociations.xml'
);

const tempDirs: string[] = [];

const makeAppOutDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'build-hooks-'));
  tempDirs.push(dir);
  return dir;
};

const packager = (
  productName: string,
  productFilename: string,
  executableName = productFilename
) => ({
  appInfo: { id: 'chat.rocket', productName, productFilename },
  executableName,
  config: { publish: electronBuilderJson.publish as unknown },
  getResourcesDir: (appOutDir: string) => path.join(appOutDir, 'resources'),
});

const hookContext = (
  electronPlatformName: string,
  appOutDir: string,
  pkg: ReturnType<typeof packager>
) => ({ electronPlatformName, appOutDir, packager: pkg });

const createResourcesDir = (appOutDir: string) =>
  mkdirSync(path.join(appOutDir, 'resources'));

const associationsIn = (appOutDir: string, prefix = 'RocketChat') =>
  readFileSync(
    path.join(appOutDir, 'resources', `${prefix}DefaultAppAssociations.xml`),
    'utf8'
  );

afterEach(() => {
  mockBrand = undefined;
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('afterPack', () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it.each([
    ['darwin', 'Rocket.Chat.app'],
    ['mas', 'Rocket.Chat.app'],
    ['win32', 'Rocket.Chat.exe'],
  ])('flips fuses on %s at %s', async (platform, fileName) => {
    const appOutDir = makeAppOutDir();
    if (platform === 'win32') createResourcesDir(appOutDir);

    await afterPack(
      hookContext(platform, appOutDir, packager('Rocket.Chat', 'Rocket.Chat'))
    );

    expect(flipFuses).toHaveBeenCalledWith(
      path.join(appOutDir, fileName),
      expect.any(Object)
    );
  });

  // An Apple silicon Mac does not start an app with a broken signature, and the
  // two halves of a universal app must hold the same files.
  it.each([
    ['darwin', 'mac-arm64', true],
    ['darwin', 'mac-universal', true],
    ['darwin', 'mac-universal-x64-temp', false],
    ['darwin', 'mac-universal-arm64-temp', false],
    ['linux', 'linux-unpacked', false],
  ])(
    'on %s in %s, signs the app again after the fuses: %s',
    async (platform, folder, signs) => {
      // The checkout can be in a folder with ".app" in its name.
      const appOutDir = path.join(makeAppOutDir(), 'acme.app-brand', folder);
      mkdirSync(appOutDir, { recursive: true });
      if (platform === 'linux') {
        writeFileSync(path.join(appOutDir, 'rocketchat-desktop'), '');
      }

      await afterPack(
        hookContext(
          platform,
          appOutDir,
          packager('Rocket.Chat', 'Rocket.Chat', 'rocketchat-desktop')
        )
      );

      expect(
        (execFileSync as jest.Mock).mock.calls.map(([file, args]) => [
          file,
          args.at(-1),
        ])
      ).toEqual(
        signs ? [['codesign', path.join(appOutDir, 'Rocket.Chat.app')]] : []
      );
    }
  );

  it.each([
    ['darwin', 'Acme Chat.app'],
    ['win32', 'Acme Chat.exe'],
  ])(
    'names the %s binary after productFilename: %s',
    async (platform, fileName) => {
      const appOutDir = makeAppOutDir();
      if (platform === 'win32') createResourcesDir(appOutDir);

      await afterPack(
        hookContext(platform, appOutDir, packager('Acme Chat', 'Acme Chat'))
      );

      expect(flipFuses).toHaveBeenCalledWith(
        path.join(appOutDir, fileName),
        expect.any(Object)
      );
    }
  );

  it.each(['rocketchat-desktop', 'acme-chat'])(
    'wraps the Linux binary %s with the display server wrapper',
    async (executableName) => {
      const appOutDir = makeAppOutDir();
      const binary = path.join(appOutDir, executableName);
      writeFileSync(binary, 'ELF stub');

      await afterPack(
        hookContext(
          'linux',
          appOutDir,
          packager(executableName, executableName, executableName)
        )
      );

      expect(flipFuses).toHaveBeenCalledWith(binary, expect.any(Object));
      expect(readFileSync(`${binary}.bin`, 'utf8')).toBe('ELF stub');
      expect(readFileSync(binary, 'utf8')).toBe(
        readFileSync(wrapperSource, 'utf8')
      );
    }
  );

  it('renders the Windows associations for a renamed product', async () => {
    const appOutDir = makeAppOutDir();
    createResourcesDir(appOutDir);

    await afterPack(
      hookContext('win32', appOutDir, packager('Acme Chat', 'Acme Chat'))
    );

    const template = readFileSync(associationsSource, 'utf8');
    const rendered = associationsIn(appOutDir, 'AcmeChat');
    expect(rendered).toBe(
      renderDefaultAppAssociations(template, {
        productName: 'Acme Chat',
        productFilename: 'Acme Chat',
      })
    );
    expect(rendered).toContain('ProgId="AcmeChat.tel"');
    expect(rendered).toContain('ApplicationName="Acme Chat"');
    expect(readdirSync(path.join(appOutDir, 'resources'))).toEqual([
      'AcmeChatDefaultAppAssociations.xml',
    ]);
  });

  it('refuses a product name that gives an empty ProgID prefix', () => {
    expect(() => getProgIdPrefix('. .')).toThrow('empty ProgID prefix');
  });

  it('keeps the committed Windows associations for Rocket.Chat', async () => {
    const appOutDir = makeAppOutDir();
    createResourcesDir(appOutDir);

    await afterPack(
      hookContext('win32', appOutDir, packager('Rocket.Chat', 'Rocket.Chat'))
    );

    expect(associationsIn(appOutDir)).toBe(
      readFileSync(associationsSource, 'utf8')
    );
  });
});

describe('afterPack with a branding folder', () => {
  const feed = [{ provider: 'generic', url: 'https://updates.acme.example' }];

  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it.each([
    ['a feed', feed],
    ['no feed', null],
  ])('refuses our update feed for a brand with %s', async (_, publish) => {
    mockBrand = { isWhiteLabel: true, electronBuilder: { publish } };

    await expect(
      afterPack(
        hookContext('darwin', makeAppOutDir(), packager('Acme', 'Acme'))
      )
    ).rejects.toThrow('Add --config build/electron-builder.config.js');
    expect(flipFuses).not.toHaveBeenCalled();
  });

  it('packs a brand with its own feed', async () => {
    mockBrand = { isWhiteLabel: true, electronBuilder: { publish: feed } };
    const pkg = { ...packager('Acme', 'Acme'), config: { publish: feed } };

    await afterPack(hookContext('darwin', makeAppOutDir(), pkg));

    expect(flipFuses).toHaveBeenCalled();
  });

  describe('our name in the packed app', () => {
    const { noAsar } = process;

    // electron-builder runs in Node.js, which reads an archive as a file.
    beforeEach(() => {
      process.noAsar = true;
      mockBrand = { isWhiteLabel: true, electronBuilder: { publish: feed } };
    });

    afterEach(() => {
      process.noAsar = noAsar;
    });

    const pack = async (
      files: Record<string, string | Buffer>,
      productName = 'Acme'
    ) => {
      const appOutDir = makeAppOutDir();
      for (const [name, content] of Object.entries(files)) {
        const file = path.join(appOutDir, name);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      const pkg = {
        ...packager(productName, productName),
        config: { publish: feed },
      };
      await afterPack(hookContext('darwin', appOutDir, pkg));
    };

    const archive = (content: string) => {
      const files = {
        app: { files: { 'main.js': { size: content.length, offset: '4' } } },
      };
      const index = JSON.stringify({ files });
      const head = Buffer.alloc(16);
      head.writeUInt32LE(4, 0);
      head.writeUInt32LE(index.length + 8, 4);
      head.writeUInt32LE(index.length + 4, 8);
      head.writeUInt32LE(index.length, 12);
      return Buffer.concat([head, Buffer.from(`${index}skip${content}`)]);
    };

    it.each<[string, Record<string, string | Buffer>, string]>([
      ['text', { 'a.xml': 'for Rocket.Chat Desktop' }, 'a.xml: for Rocket'],
      [
        'the text of a Windows program',
        { 'a.exe': Buffer.from('Rocket.Chat', 'utf16le') },
        'a.exe: Rocket.Chat',
      ],
      ['a file name', { 'RocketChatFile.xml': '' }, 'RocketChatFile.xml (file'],
      [
        'the archive',
        { 'app.asar': archive('log("Rocket.Chat")') },
        'app.asar/app/main.js: ',
      ],
    ])('stops when %s shows it', async (_, files, message) => {
      await expect(pack(files)).rejects.toThrow(message);
    });

    it('accepts our own launch script on Linux', async () => {
      const appOutDir = makeAppOutDir();
      writeFileSync(path.join(appOutDir, 'acme-chat'), 'binary');
      const pkg = {
        ...packager('Acme Chat', 'Acme Chat', 'acme-chat'),
        config: { publish: feed },
      };

      await afterPack(hookContext('linux', appOutDir, pkg));

      expect(readFileSync(path.join(appOutDir, 'acme-chat'), 'utf8')).toBe(
        readFileSync(wrapperSource, 'utf8')
      );
    });

    it('accepts dependencies, repository addresses and a brand that holds our name', async () => {
      await pack({
        'node_modules/@rocket.chat/icons/LICENSE': 'Rocket.Chat',
        'a.js': 'github.com/RocketChat/Rocket.Chat',
        'app.asar': archive('Acme'),
      });
      await pack({ 'a.js': 'Acme Rocket.Chat' }, 'Acme Rocket.Chat');
      await pack({ 'Acme RocketChat.app/a.js': '' }, 'Acme RocketChat');
    });
  });
});

describe('afterSign', () => {
  let stdoutSpy: jest.SpyInstance;
  const originalForce = process.env.FORCE_NOTARIZE;
  const originalTeamId = process.env.APPLE_TEAM_ID;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(notarize).mockResolvedValue(undefined);
    stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    process.env.FORCE_NOTARIZE = 'true';
    delete process.env.APPLE_TEAM_ID;
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
    if (originalForce === undefined) delete process.env.FORCE_NOTARIZE;
    else process.env.FORCE_NOTARIZE = originalForce;
    if (originalTeamId === undefined) delete process.env.APPLE_TEAM_ID;
    else process.env.APPLE_TEAM_ID = originalTeamId;
  });

  it('notarizes the app with its appId and always with our team ID', async () => {
    process.env.APPLE_TEAM_ID = 'OTHERTEAM1';
    const appOutDir = makeAppOutDir();

    await afterSign(
      hookContext('darwin', appOutDir, packager('Rocket.Chat', 'Rocket.Chat'))
    );

    expect(notarize).toHaveBeenCalledWith(
      expect.objectContaining({
        appBundleId: 'chat.rocket',
        appPath: path.join(appOutDir, 'Rocket.Chat.app'),
        teamId: 'S6UPZG7ZR3',
        ascProvider: 'S6UPZG7ZR3',
      })
    );
  });

  it('takes the bundle ID and the app path from a renamed product', async () => {
    const appOutDir = makeAppOutDir();
    const pkg = {
      ...packager('Acme Chat', 'Acme Chat'),
      appInfo: {
        id: 'acme.chat',
        productName: 'Acme Chat',
        productFilename: 'Acme Chat',
      },
    };

    await afterSign(hookContext('darwin', appOutDir, pkg));

    expect(notarize).toHaveBeenCalledWith(
      expect.objectContaining({
        appBundleId: 'acme.chat',
        appPath: path.join(appOutDir, 'Acme Chat.app'),
      })
    );
  });

  it.each([
    ['the brand', undefined, 'ACMETEAM01'],
    ['APPLE_TEAM_ID', 'ACMETEAM02', 'ACMETEAM02'],
  ])('takes the team ID of a brand from %s', async (_, env, teamId) => {
    mockBrand = { isWhiteLabel: true, appleTeamId: 'ACMETEAM01' };
    if (env) process.env.APPLE_TEAM_ID = env;

    await afterSign(
      hookContext('darwin', makeAppOutDir(), packager('Acme', 'Acme'))
    );

    expect(notarize).toHaveBeenCalledWith(
      expect.objectContaining({ teamId, ascProvider: teamId })
    );
  });

  it('refuses a brand without a team ID', async () => {
    mockBrand = { isWhiteLabel: true, appleTeamId: null };

    await expect(
      afterSign(
        hookContext('darwin', makeAppOutDir(), packager('Acme', 'Acme'))
      )
    ).rejects.toThrow('Set APPLE_TEAM_ID');
    expect(notarize).not.toHaveBeenCalled();
  });
});
