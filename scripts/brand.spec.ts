import fs, {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import {
  checkBrand,
  loadBrand,
  migrateBrand,
  writeImagesHash,
} from '../build/brand';
import electronBuilderJson from '../electron-builder.json';

const root = path.join(__dirname, '..');
const tempDirs: string[] = [];

type Changes = {
  brand?: Record<string, unknown>;
  electronBuilder?: unknown;
};

const createBrand = ({ brand, electronBuilder }: Changes = {}): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'brand-'));
  tempDirs.push(dir);
  cpSync(path.join(__dirname, 'brand-template'), dir, { recursive: true });

  const brandFile = path.join(dir, 'brand.json');
  const example = JSON.parse(readFileSync(brandFile, 'utf8'));
  writeFileSync(brandFile, JSON.stringify({ ...example, ...brand }));
  if (electronBuilder !== undefined) {
    writeFileSync(
      path.join(dir, 'electron-builder.json'),
      JSON.stringify(electronBuilder)
    );
  }

  const images = [
    'build/icon.icns',
    'build/icon.ico',
    'src/public/images/icon.ico',
  ];
  for (const image of images) {
    const file = path.join(dir, 'generated', image);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'image');
  }
  writeImagesHash(dir);
  return dir;
};

const loadConfig = (changes?: Changes) =>
  loadBrand(createBrand(changes)).electronBuilder;

const loadModule = (dir: string, file: string) =>
  JSON.parse(loadBrand(dir).loadSource(path.join(root, file)) as string);

afterEach(() => {
  jest.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('without a branding folder', () => {
  it('changes nothing in the Rocket.Chat build', () => {
    const brand = loadBrand(path.join(tmpdir(), 'no-such-brand'));
    const packageFile = path.join(root, 'package.json');

    expect(brand.isWhiteLabel).toBe(false);
    expect(brand.electronBuilder).toBe(electronBuilderJson);
    expect(brand.applyName('Rocket.Chat')).toBe('Rocket.Chat');
    expect(brand.resolveImage(packageFile)).toBe(packageFile);
    expect(brand.loadSource(packageFile)).toBeNull();
  });
});

describe('electron-builder config of a brand', () => {
  it('holds the values of the brand and none of ours', () => {
    const config = loadConfig();

    expect(config.appId).toBe('com.acme.chat');
    expect(config.publish).toEqual([
      { provider: 'generic', url: 'https://updates.acme.example/desktop' },
    ]);
    expect(config.protocols).toEqual([
      { name: 'Acme Chat', schemes: ['acme-chat'] },
      { name: 'Acme Chat Telephony', schemes: ['callto', 'tel'] },
    ]);
    expect(config.extraMetadata).toMatchObject({
      name: 'acme-chat',
      productName: 'Acme Chat',
      author: { name: 'Acme Inc.', email: 'support@acme.example' },
    });
    expect(config.linux.executableName).toBe('acme-chat');
    expect(config).not.toHaveProperty('appx');
    expect(config).not.toHaveProperty('mas');
    expect(config.mac.target).not.toContain('mas');
    expect(config.mac).not.toHaveProperty('helperBundleId');
    expect(config.mac).not.toHaveProperty('provisioningProfile');
    expect(config.win.signtoolOptions).not.toHaveProperty('sign');
    expect(config.win.signtoolOptions).not.toHaveProperty('publisherName');
    expect(JSON.stringify(config)).not.toContain('Rocket.Chat');
  });

  it.each([
    [{}, ['acme-chat'], ['rocketchat'], 'shared'],
    [{ protocol: 'acme' }, ['acme'], ['rocketchat'], 'shared'],
    [
      { rocketchatLinks: 'always' },
      ['acme-chat', 'rocketchat'],
      undefined,
      'always',
    ],
    [{ protocol: 'rocketchat' }, ['rocketchat'], undefined, 'always'],
  ])(
    'with %j, every package names %j, and a Mac app and a Snap also %j',
    (brand, schemes, macSchemes, rocketchatLinks) => {
      const dir = createBrand({ brand });
      const { protocols, mac, linux, snap } = loadBrand(dir).electronBuilder;

      expect(protocols[0].schemes).toEqual(schemes);
      expect(mac.protocols?.[0].schemes).toEqual(macSchemes);
      expect(linux.desktop.entry).not.toHaveProperty('MimeType');
      expect(snap.mimeTypes).toEqual(
        macSchemes?.map((scheme) => `x-scheme-handler/${scheme}`)
      );
      expect(loadModule(dir, 'src/brand.json')).toMatchObject({
        rocketchatLinks,
      });
    }
  );

  it.each([
    [{}, 'acme-chat.desktop'],
    [{ linux: { executableName: 'old-name' } }, 'old-name.desktop'],
  ])('with %j, the app knows its Linux file %s', (electronBuilder, name) => {
    expect(loadConfig({ electronBuilder }).extraMetadata.desktopName).toBe(
      name
    );
  });

  it('takes the generated images and the resource files of the brand', () => {
    const config = loadConfig();

    expect(config.mac.icon).toMatch(/\/generated\/build\/icon\.icns$/);
    expect(config.win.legalTrademarks).toBe('');
    expect(JSON.stringify(config)).not.toContain('/generated/"');
    expect(config.extraResources).toEqual([
      {
        from: expect.stringMatching(/\/generated\/build\/icon\.ico$/),
        to: 'build/icon.ico',
      },
      { from: expect.stringMatching(/\/servers\.json$/), to: 'servers.json' },
      {
        from: expect.stringMatching(/\/overridden-settings\.json$/),
        to: 'overridden-settings.json',
      },
    ]);
    expect(config.win.extraResources).toEqual(
      electronBuilderJson.win.extraResources
    );
  });

  it('has no update feed without "updates"', () => {
    expect(loadConfig({ brand: { updates: null } }).publish).toBeNull();
  });

  it('merges objects and replaces arrays of branding/electron-builder.json', () => {
    const config = loadConfig({
      electronBuilder: {
        linux: { executableName: 'old-name', target: ['deb'] },
        nsis: { license: null },
      },
    });

    expect(config.linux).toMatchObject({
      executableName: 'old-name',
      target: ['deb'],
      category: electronBuilderJson.linux.category,
    });
    expect(config.nsis.license).toBeNull();
  });
});

describe('update feed check', () => {
  const ours = electronBuilderJson.publish[0];

  it.each<[string, Changes, string]>([
    ['our repository', { brand: { updates: ours } }, 'feed of Rocket.Chat'],
    [
      'our website',
      {
        brand: {
          updates: { provider: 'generic', url: 'https://releases.rocket.chat' },
        },
      },
      'feed of Rocket.Chat',
    ],
    [
      'the releases page of our repository',
      {
        brand: {
          updates: {
            provider: 'generic',
            url: 'https://github.com/RocketChat/Rocket.Chat.Electron/releases',
          },
        },
      },
      'feed of Rocket.Chat',
    ],
    [
      'our pull request builds',
      {
        brand: {
          updates: {
            provider: 'generic',
            url: 'https://s3.us-east-1.wasabisys.com/builds.cloud.rocket.chat/',
          },
        },
      },
      'feed of Rocket.Chat',
    ],
    [
      'our repository in branding/electron-builder.json',
      { electronBuilder: { publish: [ours] } },
      'feed of Rocket.Chat',
    ],
    [
      'a github feed without a repository',
      { brand: { updates: { provider: 'github' } } },
      'needs "owner" and "repo"',
    ],
    [
      'a token, which each user could read',
      {
        brand: {
          updates: {
            provider: 'github',
            owner: 'acme',
            repo: 'chat',
            token: 'example',
          },
        },
      },
      'holds a token, a password or "requestHeaders"',
    ],
    [
      'a token in the address',
      {
        brand: {
          updates: {
            provider: 'generic',
            url: 'https://updates.acme.example/?key=example',
          },
        },
      },
      'its address has a "?" part',
    ],
    [
      'a login in the address',
      {
        brand: {
          updates: {
            provider: 'generic',
            url: 'https://user:example@updates.acme.example',
          },
        },
      },
      'holds a token, a password or "requestHeaders"',
    ],
    [
      'a channel that the app does not read',
      {
        brand: {
          updates: {
            provider: 'generic',
            url: 'https://updates.acme.example',
            channel: 'stable',
          },
        },
      },
      'the app reads the "latest" files',
    ],
    [
      'an address without encryption',
      {
        brand: {
          updates: { provider: 'generic', url: 'http://updates.acme.example' },
        },
      },
      'is not an https:// address',
    ],
    [
      'an address that is not a URL',
      {
        brand: {
          updates: { provider: 'generic', url: 'updates.acme.example' },
        },
      },
      'is not an https:// address',
    ],
    [
      'a generic feed without an address',
      { brand: { updates: { provider: 'generic' } } },
      'is not an https:// address',
    ],
    [
      'a storage server without encryption',
      {
        brand: {
          updates: {
            provider: 's3',
            bucket: 'chat',
            endpoint: 'http://storage.acme.example',
          },
        },
      },
      'is not an https:// address',
    ],
    [
      'a private repository',
      {
        brand: {
          updates: {
            provider: 'github',
            owner: 'acme',
            repo: 'chat',
            private: true,
          },
        },
      },
      'is a private repository',
    ],
    [
      'a header with a login',
      {
        brand: {
          updates: {
            provider: 'generic',
            url: 'https://updates.acme.example',
            requestHeaders: { 'X-Api-Key': 'example' },
          },
        },
      },
      'holds a token, a password or "requestHeaders"',
    ],
    [
      'a feed that is not in a list',
      { electronBuilder: { publish: ours } },
      'must be an array of publish entries',
    ],
    [
      'a feed that is only a name',
      { electronBuilder: { publish: ['github'] } },
      'must be an array of publish entries',
    ],
    [
      'a feed of one platform',
      { electronBuilder: { win: { publish: [ours] } } },
      '"win.publish" in branding/electron-builder.json is not allowed',
    ],
    [
      'a feed of one target',
      { electronBuilder: { nsis: { publish: null } } },
      '"nsis.publish" in branding/electron-builder.json is not allowed',
    ],
  ])('stops the build for %s', (_, changes, message) => {
    expect(() => loadConfig(changes)).toThrow(message);
  });

  it('accepts a fork that keeps the name of our repository', () => {
    const updates = { ...ours, owner: 'acme' };
    expect(loadConfig({ brand: { updates } }).publish).toEqual([updates]);
  });

  it.each([
    'https://rocket.chat.acme.example/desktop',
    'https://updates.acme.example/rocket.chat/',
  ])('accepts the customer feed %s', (url) => {
    const updates = { provider: 'generic', url };
    expect(loadConfig({ brand: { updates } }).publish).toEqual([updates]);
  });
});

describe('brand check', () => {
  it.each<[string, unknown, string]>([
    ['appId', undefined, '"appId" is missing.'],
    ['appID', 'com.acme.chat', '"appID" is not a known key.'],
    ['productName', 'Acme Chat.', '"productName" is not valid.'],
    ['productName', 'Acme $HOME', '"productName" is not valid.'],
    ['productName', 'Acme `id`', '"productName" is not valid.'],
    ['productName', "Kid's Chat", '"productName" is not valid.'],
    ['companyName', 'Acme "Labs"', '"companyName" is not valid.'],
    ['companyName', 'Acme\nLabs', '"companyName" is not valid.'],
    ['websiteUrl', 'http://acme.example', '"websiteUrl" is not valid.'],
    [
      'workspaceUrl',
      'https://chat.acme.example:port',
      '"workspaceUrl" is not valid.',
    ],
    ['protocol', 'https', '"protocol" is not valid.'],
    ['packageName', '3d-chat', '"protocol" is missing.'],
    ['packageName', 'rocketchat', '"protocol" is missing.'],
    ['rocketchatLinks', true, '"rocketchatLinks" is not valid.'],
    ['formatVersion', 2, 'reads format 1. Merge the release'],
    ['formatVersion', 0, 'reads format 1. Merge the release'],
  ])('stops the build when %s is %p', (key, value, message) => {
    expect(() => loadConfig({ brand: { [key]: value } })).toThrow(message);
  });

  it.each([
    { productName: 'Other' },
    { extraMetadata: { productName: 'Other' } },
    { extraMetadata: { name: 'other' } },
    { extraMetadata: null },
  ])(
    'stops the build when electron-builder.json holds %j',
    (electronBuilder) => {
      expect(() => loadConfig({ electronBuilder })).toThrow(
        'Set "productName" and "packageName" in branding/brand.json.'
      );
    }
  );

  it.each(['4.20', '4.20.1.2', '4.20.1-acme.1', '4.020.1', 4])(
    'stops the build for the version %p, which cannot update',
    (version) => {
      expect(() =>
        loadConfig({ electronBuilder: { extraMetadata: { version } } })
      ).toThrow('Use three numbers');
    }
  );

  it('stops the build when electron-builder.json names an image of ours', () => {
    expect(() =>
      loadConfig({ electronBuilder: { mac: { icon: 'build/icon.icns' } } })
    ).toThrow('write "branding/generated/build/icon.icns"');

    const extraResources = [
      { from: 'branding/generated/build/icon.ico', to: 'build/icon.ico' },
    ];
    expect(loadConfig({ electronBuilder: { extraResources } })).toMatchObject({
      extraResources,
    });
  });

  it('names an invisible byte order mark', () => {
    const dir = createBrand();
    const file = path.join(dir, 'servers.json');
    writeFileSync(file, `\uFEFF${readFileSync(file, 'utf8')}`);
    expect(() => loadBrand(dir)).toThrow('Save it as "UTF-8" without "BOM"');
  });

  it.each([
    ['<image href="icon.png"/>', 1],
    ['<image x="1" xlink:href=\'icon.png\'/>', 1],
    ['<rect fill="url(art.svg#sky)"/>', 1],
    ['<image href="data:image/png;base64,AAAA"/>', 0],
    ['<a href="https://acme.example"><use href="#logo"/></a>', 0],
    ['<rect fill="url(#sky)"/><rect fill="url(\'#sky\')"/>', 0],
    ['<rect style="fill:url(&quot;#sky&quot;)"/>', 0],
    ['<rect style="fill:url(&quot;art.svg#sky&quot;)"/>', 1],
    ['<use xlink:href=""/>', 0],
    ['<svg:a xlink:href="https://acme.example"/>', 0],
    ['<style>@import "art.css";</style>', 1],
  ])('finds the linked file of an SVG file with %s', (content, count) => {
    const dir = createBrand();
    writeFileSync(path.join(dir, 'icon.svg'), `<svg>${content}</svg>`);
    writeImagesHash(dir);
    expect(checkBrand(dir).errors).toHaveLength(count);
  });

  it('names a missing SVG file', () => {
    const dir = createBrand();
    rmSync(path.join(dir, 'tray.svg'));
    expect(() => loadBrand(dir)).toThrow('branding/tray.svg does not exist.');
  });

  it('stops the build when an SVG file changed after the images were drawn', () => {
    const dir = createBrand();
    writeFileSync(path.join(dir, 'icon.svg'), '<svg />');
    expect(() => loadBrand(dir)).toThrow('Run yarn brand:images.');
  });

  it.each([
    'src/buildAssets.ts',
    'src/ui/assets/DmgBackground.tsx',
    'src/ui/icons/MacOSAppIcon.tsx',
  ])('stops the build when a release changes %s', (name) => {
    const dir = createBrand();
    const changed = path.join(root, name);
    const read = fs.readFileSync;
    jest
      .spyOn(fs, 'readFileSync')
      .mockImplementation((file, options) =>
        file === changed ? 'changed' : read(file, options)
      );
    expect(() => loadBrand(dir)).toThrow('Run yarn brand:images.');
  });

  it('stops the build when a generated image is missing', () => {
    const dir = createBrand();
    rmSync(path.join(dir, 'generated', 'build', 'icon.icns'));
    expect(() => loadBrand(dir)).toThrow('Run yarn brand:images.');
  });
});

describe('yarn brand:check', () => {
  // The next release that renames a key adds functions like these.
  const migrations = [
    ({ website, ...values }: any) => ({ ...values, websiteUrl: website }),
    ({ team, ...values }: any) => ({ ...values, appleTeamId: team ?? null }),
  ];
  const readBrand = (dir: string) =>
    JSON.parse(readFileSync(path.join(dir, 'brand.json'), 'utf8'));

  it.each([
    [1, { website: 'https://old.example', team: 'ABCDE12345' }],
    [2, { websiteUrl: 'https://old.example', team: 'ABCDE12345' }],
  ])('changes a brand.json of format %i', (formatVersion, old) => {
    const dir = createBrand();
    writeFileSync(
      path.join(dir, 'brand.json'),
      JSON.stringify({ formatVersion, productName: 'Acme Chat', ...old })
    );

    expect(migrateBrand(dir, migrations)).toBe(true);
    expect(readBrand(dir)).toEqual({
      formatVersion: 3,
      productName: 'Acme Chat',
      websiteUrl: 'https://old.example',
      appleTeamId: 'ABCDE12345',
    });
    expect(migrateBrand(dir, migrations)).toBe(false);
  });

  it('leaves the current format and the format of a newer release alone', () => {
    const dir = createBrand({ brand: { formatVersion: 4 } });
    const before = readBrand(dir);

    expect(migrateBrand(dir, migrations)).toBe(false);
    expect(migrateBrand(createBrand())).toBe(false);
    expect(readBrand(dir)).toEqual(before);
  });

  it.each(['null', '{'])('leaves a file that holds %s to the check', (text) => {
    const dir = createBrand();
    writeFileSync(path.join(dir, 'brand.json'), text);

    expect(migrateBrand(dir, migrations)).toBe(false);
    expect(checkBrand(dir).errors).toHaveLength(1);
  });

  it('lists the options that use their default', () => {
    const { defaults } = checkBrand(
      createBrand({ brand: { windowsPublisher: 'Acme' } })
    );

    expect(defaults).toMatchObject({
      protocol: 'acme-chat',
      documentationUrl: 'https://acme.example',
    });
    expect(defaults).not.toHaveProperty('updates');
    expect(defaults).not.toHaveProperty('windowsPublisher');
  });

  it('warns about our app ID and our addresses, and does not stop', () => {
    expect(checkBrand(createBrand()).warnings).toEqual([]);

    const { errors, warnings } = checkBrand(
      createBrand({
        brand: {
          appId: 'chat.rocket',
          workspaceUrl: 'https://acme.rocket.chat',
          reportIssueUrl: 'https://github.com/RocketChat/Rocket.Chat/issues',
        },
      })
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([
      expect.stringContaining('"workspaceUrl" shows'),
      expect.stringContaining('"reportIssueUrl" shows'),
      expect.stringContaining('"appId" is the ID of the Rocket.Chat app'),
    ]);
  });

  it.each(['RocketChat', 'Rocket Chat'])(
    'warns that %s has the registry names of our app',
    (productName) => {
      expect(checkBrand(createBrand({ brand: { productName } }))).toMatchObject(
        {
          errors: [],
          warnings: [expect.stringContaining('in the Windows registry')],
        }
      );
    }
  );
});

describe('modules of a brand bundle', () => {
  it('keeps a password of branding/electron-builder.json out of the app', () => {
    const dir = createBrand({
      electronBuilder: {
        win: { signtoolOptions: { certificatePassword: 'example' } },
      },
    });

    const config = loadModule(dir, 'electron-builder.json');
    expect(Object.keys(config)).toEqual(['appId', 'protocols', 'publish']);
    expect(config).toMatchObject({
      appId: 'com.acme.chat',
      protocols: [{ schemes: ['acme-chat'] }, {}],
    });
  });

  it('replaces our name in every text of the app', () => {
    const texts = loadModule(createBrand(), 'src/i18n/en.i18n.json');

    expect(texts.settings.options.report.title).toBe(
      'Report errors to Acme Chat'
    );
    expect(texts.unsupportedServer.title).toContain('version of Acme Chat');
    expect(JSON.stringify(texts)).not.toContain('Rocket.Chat');
    expect(JSON.stringify(texts)).toContain('snap connect acme-chat:');
  });

  it('replaces our name in the code, but not in the address of a repository', () => {
    const { loadSource } = loadBrand(createBrand());
    const load = (file: string) => loadSource(path.join(root, file)) as string;

    const outlook = load('src/outlookCalendar/errorClassification.ts');
    expect(outlook).toContain('Authentication with Acme Chat server failed.');
    expect(outlook).not.toContain('Rocket.Chat');
    expect(load('src/ui/main/serverView/uiPreviewPackage.ts')).toContain(
      "'RocketChat/Rocket.Chat'"
    );
  });

  it('keeps the pattern that finds our name in a text from the network', () => {
    const { loadSource } = loadBrand(createBrand());

    expect(loadSource(path.join(root, 'src/utils/brandName.ts'))).toContain(
      'replace(/Rocket\\.Chat/g, () => productName)'
    );
  });

  it('leaves files outside src alone', () => {
    const { loadSource } = loadBrand(createBrand());

    expect(
      loadSource(path.join(root, 'node_modules/@rocket.chat/icons/index.ts'))
    ).toBeNull();
  });

  it('uses the extra metadata of branding/electron-builder.json', () => {
    const dir = createBrand({
      electronBuilder: { extraMetadata: { version: '4.20.1' } },
    });

    expect(loadModule(dir, 'package.json')).toMatchObject({
      productName: 'Acme Chat',
      version: '4.20.1',
      copyright: '© Acme Inc.',
    });
  });

  it('gives the links and the logo of the brand', () => {
    const dir = createBrand();
    const logo = path.join(root, 'src/ui/components/RocketChatLogo.tsx');

    expect(loadModule(dir, 'src/brand.json')).toEqual({
      isWhiteLabel: true,
      websiteUrl: 'https://acme.example',
      workspaceUrl: 'https://chat.acme.example',
      documentationUrl: 'https://acme.example',
      reportIssueUrl: 'https://acme.example',
      supportedVersionsUrl: 'https://acme.example',
      rocketchatLinks: 'shared',
    });
    expect(loadBrand(dir).loadSource(logo)).toContain('alt={"Acme Chat"}');
  });

  it('takes a public image from the brand when it has one', () => {
    const dir = createBrand();
    const images = path.join(root, 'src', 'public', 'images');
    const { resolveImage } = loadBrand(dir);

    expect(resolveImage(path.join(images, 'icon.ico'))).toBe(
      path.join(dir, 'generated', 'src', 'public', 'images', 'icon.ico')
    );
    expect(resolveImage(path.join(images, 'other.png'))).toBe(
      path.join(images, 'other.png')
    );
  });
});
