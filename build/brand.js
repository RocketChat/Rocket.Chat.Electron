const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const electronBuilderJson = require('../electron-builder.json');
const packageJson = require('../package.json');
const ourBrand = require('../src/brand.json');

const root = path.join(__dirname, '..');
const brandingDir = path.join(root, 'branding');

const FORMAT_VERSION = 1;
const OUR_NAME = 'Rocket.Chat';
const OUR_LINK_TYPE = 'rocketchat';
const SVG_FILES = ['icon.svg', 'tray.svg', 'logo.svg'];
const RESOURCE_FILES = ['servers.json', 'overridden-settings.json'];

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const toPosix = (file) => file.split(path.sep).join('/');

const matches = (pattern) => (value) =>
  typeof value === 'string' && pattern.test(value);
const text = { hint: 'a text', isValid: matches(/\S/) };
const url = {
  hint: 'an https:// address',
  isValid: (value) =>
    matches(/^https:\/\/[^\s/]+\S*$/)(value) && URL.canParse(value),
};

const REQUIRED = {
  // It names files on every platform, and a Linux install script quotes it.
  productName: {
    hint: 'a name without \\ / : * ? " \' < > | $ `, and without a dot or space at its end',
    isValid: matches(
      /^[^\\/:*?"'<>|$`\s]([^\\/:*?"'<>|$`\r\n\t]*[^\\/:*?"'<>|$`\s.])?$/
    ),
  },
  packageName: {
    hint: 'lowercase letters, digits and "-", for example "acme-chat"',
    isValid: matches(/^[a-z0-9][a-z0-9-]*$/),
  },
  appId: {
    hint: 'letters, digits, "-" and ".", for example "com.acme.chat"',
    isValid: matches(/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/),
  },
  // The Windows installer script quotes it.
  companyName: {
    hint: 'a name without " $ ` or a line break',
    isValid: matches(/^(?=.*\S)[^"$`\r\n]+$/),
  },
  companyEmail: {
    hint: 'an email address',
    isValid: matches(/^[^\s@<>]+@[^\s@<>]+$/),
  },
  websiteUrl: url,
  workspaceUrl: url,
};

const OPTIONS = {
  protocol: {
    fallback: (brand) => brand.packageName,
    hint: 'a link type that starts with a letter, with lowercase letters, digits, "+", "-" and ".", for example "acme-chat"',
    isValid: matches(/^(?!(https?|file|mailto|tel|callto)$)[a-z][a-z0-9+.-]*$/),
  },
  rocketchatLinks: {
    fallback: () => 'shared',
    hint: '"shared" or "always"',
    isValid: matches(/^(shared|always)$/),
  },
  documentationUrl: { ...url, fallback: () => ourBrand.documentationUrl },
  reportIssueUrl: { ...url, fallback: (brand) => brand.websiteUrl },
  updates: {
    fallback: () => null,
    hint: 'null or a publish entry of electron-builder, for example { "provider": "generic", "url": "https://updates.acme.example" }',
    isValid: (value) =>
      value === null || (isObject(value) && typeof value.provider === 'string'),
  },
  windowsPublisher: {
    fallback: () => null,
    hint: 'null or the subject name of your certificate',
    isValid: (value) => value === null || text.isValid(value),
  },
  appleTeamId: {
    fallback: () => null,
    hint: 'null or 10 letters and digits',
    isValid: (value) => value === null || matches(/^[A-Z0-9]{10}$/)(value),
  },
};

// These texts name the server or its web client, not this app.
const LOCALE_KEYS_WITH_OUR_NAME = [
  'settings.options.detailedEventsLogging.description',
  'settings.options.uiPreview.description',
  'unsupportedServer.title',
];

const mapStrings = (value, map, keyPath = '') => {
  if (typeof value === 'string') return map(value, keyPath);
  if (Array.isArray(value)) {
    return value.map((item) => mapStrings(item, map, keyPath));
  }
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      mapStrings(item, map, keyPath ? `${keyPath}.${key}` : key),
    ])
  );
};

// Arrays replace ours and `undefined` removes a key. The `extends` of
// electron-builder joins arrays, which would keep our update feed in a brand.
const mergeConfig = (base, overrides) => {
  const result = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) {
      delete result[key];
    } else {
      result[key] =
        isObject(value) && isObject(result[key])
          ? mergeConfig(result[key], value)
          : value;
    }
  }
  return result;
};

const getArtworkFiles = (dir) =>
  fs
    .readdirSync(dir)
    .filter((name) => /^[^.]+\.tsx?$/.test(name))
    .sort()
    .map((name) => path.join(dir, name));

const getImagesHash = (dir) => {
  const hash = crypto.createHash('sha256');
  for (const file of [
    ...SVG_FILES.map((name) => path.join(dir, name)),
    path.join(root, 'src', 'buildAssets.ts'),
    ...getArtworkFiles(path.join(root, 'src', 'ui', 'assets')),
    ...getArtworkFiles(path.join(root, 'src', 'ui', 'icons')),
  ]) {
    // Git can change the line ends on Windows.
    hash.update(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
  }
  return hash.digest('hex');
};

const getImagesHashFile = (dir) =>
  path.join(dir, 'generated', 'source-hash.txt');

/** Records which sources the generated images come from, and their names. */
const writeImagesHash = (dir) => {
  const generatedDir = path.join(dir, 'generated');
  const files = fs
    .readdirSync(generatedDir, { recursive: true })
    .filter((name) => isFile(path.join(generatedDir, name)))
    .map(toPosix)
    .sort();
  fs.writeFileSync(
    getImagesHashFile(dir),
    `${[getImagesHash(dir), ...files].join('\n')}\n`
  );
};

const areImagesCurrent = (dir) => {
  if (!isFile(getImagesHashFile(dir))) return false;
  const [hash, ...files] = fs
    .readFileSync(getImagesHashFile(dir), 'utf8')
    .trim()
    .split(/\r?\n/);
  return (
    hash === getImagesHash(dir) &&
    files.every((name) => isFile(path.join(dir, 'generated', name)))
  );
};

const createElectronBuilderConfig = (brand, dir) => {
  const relativeDir = toPosix(path.relative(root, dir));
  // The Store sections hold identities that belong to Rocket.Chat.
  const { appx, mas, ...ours } = electronBuilderJson;
  // An installed Linux package can take a link type from another app. So an app
  // that shares our links takes them when it runs, and not in its package.
  const isSharing =
    brand.protocol !== OUR_LINK_TYPE && brand.rocketchatLinks === 'shared';
  const linkTypes = isSharing
    ? [brand.protocol]
    : [...new Set([brand.protocol, OUR_LINK_TYPE])];
  // These packages cannot take a link type when the app runs.
  const fixedLinks = isSharing
    ? { mimeTypes: [`x-scheme-handler/${OUR_LINK_TYPE}`] }
    : {};
  const getImage = (value) =>
    isFile(path.join(dir, 'generated', value))
      ? `${relativeDir}/generated/${value}`
      : value;
  const overridesFile = path.join(dir, 'electron-builder.json');
  const overrides = isFile(overridesFile) ? readJson(overridesFile) : {};
  const executableName = overrides.linux?.executableName ?? brand.packageName;

  return [
    {
      appId: brand.appId,
      extraMetadata: {
        name: brand.packageName,
        productName: brand.productName,
        // Electron needs this name to register link types on Linux.
        desktopName: `${executableName}.desktop`,
        description: brand.productName,
        author: { name: brand.companyName, email: brand.companyEmail },
        copyright: `© ${brand.companyName}`,
        homepage: brand.websiteUrl,
        repository: null,
        bugs: null,
      },
      extraResources: [
        ...ours.extraResources
          .filter((resource) => resource !== 'servers.json')
          .map((resource) => ({ from: getImage(resource), to: resource })),
        ...RESOURCE_FILES.filter((name) => isFile(path.join(dir, name))).map(
          (name) => ({ from: `${relativeDir}/${name}`, to: name })
        ),
      ],
      protocols: [
        { name: brand.productName, schemes: linkTypes },
        { ...ours.protocols[1], name: `${brand.productName} Telephony` },
      ],
      mac: {
        // A Mac app must name each link type that it can open.
        protocols: isSharing
          ? [{ name: brand.productName, schemes: [OUR_LINK_TYPE] }]
          : undefined,
        target: ours.mac.target.filter((target) => target !== 'mas'),
        helperBundleId: undefined,
        provisioningProfile: undefined,
      },
      win: {
        signtoolOptions: {
          // Our hook signs only with our key service.
          sign: undefined,
          // Without a name, electron-builder reads it from the certificate.
          publisherName: brand.windowsPublisher
            ? [brand.windowsPublisher]
            : undefined,
        },
      },
      linux: {
        executableName,
        desktop: {
          entry: {
            Name: brand.productName,
            Comment: brand.productName,
            GenericName: brand.productName,
            // electron-builder writes it from "protocols".
            MimeType: undefined,
          },
        },
      },
      appImage: fixedLinks,
      flatpak: fixedLinks,
      snap: fixedLinks,
      publish: brand.updates && [brand.updates],
    },
    overrides,
  ].reduce(mergeConfig, mapStrings(ours, getImage));
};

const isOurFeed = ({ owner, url: address }) => {
  if (/^rocketchat$/i.test(owner)) return true;
  if (!URL.canParse(address)) return false;
  const { hostname, pathname } = new URL(address);
  return (
    /(^|\.)rocket\.chat$/.test(hostname) ||
    (hostname === 'github.com' && /^\/rocketchat\//i.test(pathname)) ||
    // The storage of our pull request builds, as a host or as a path.
    address.includes('builds.cloud.rocket.chat')
  );
};

const checkFeeds = (electronBuilder) => {
  const errors = Object.entries(electronBuilder)
    .filter(([, value]) => isObject(value) && 'publish' in value)
    .map(
      ([key]) =>
        `"${key}.publish" in branding/electron-builder.json is not allowed, because the app reads only one update feed. Set "updates" in branding/brand.json.`
    );

  const { publish } = electronBuilder;
  if (publish === null) return errors;
  if (!Array.isArray(publish) || !publish.every(OPTIONS.updates.isValid)) {
    return [
      ...errors,
      '"publish" in branding/electron-builder.json must be an array of publish entries.',
    ];
  }
  for (const feed of publish) {
    if (
      feed.provider === 'github' &&
      !(text.isValid(feed.owner) && text.isValid(feed.repo))
    ) {
      errors.push(
        'A "github" update feed needs "owner" and "repo". Without them, electron-builder uses the repository of your Git remote.'
      );
    }
    if (isOurFeed(feed)) {
      errors.push(
        'The update feed is the feed of Rocket.Chat. Your users would get the Rocket.Chat app as an update. Set "updates" to your own feed, or remove it.'
      );
    }
  }
  return errors;
};

const checkBrand = (dir) => {
  const file = path.join(dir, 'brand.json');
  if (!isFile(file)) {
    return {
      errors: ['branding/brand.json does not exist. Run yarn brand:init.'],
    };
  }
  let source;
  try {
    source = readJson(file);
  } catch (error) {
    return {
      errors: [`branding/brand.json is not valid JSON: ${error.message}`],
    };
  }
  if (source?.formatVersion !== FORMAT_VERSION) {
    return {
      errors: [
        `"formatVersion" in branding/brand.json is ${JSON.stringify(source?.formatVersion)}, but this version of the app reads format ${FORMAT_VERSION}. Merge the release that belongs to this folder.`,
      ],
    };
  }

  const { formatVersion: _, ...values } = source;
  const errors = [];
  for (const [key, { isValid, hint }] of Object.entries({
    ...REQUIRED,
    ...OPTIONS,
  })) {
    if (!(key in values)) {
      if (key in REQUIRED) errors.push(`"${key}" is missing. Use ${hint}.`);
    } else if (!isValid(values[key])) {
      errors.push(`"${key}" is not valid. Use ${hint}.`);
    }
  }
  for (const key of Object.keys(values)) {
    if (!(key in REQUIRED) && !(key in OPTIONS)) {
      errors.push(`"${key}" is not a known key.`);
    }
  }
  for (const name of SVG_FILES) {
    if (!isFile(path.join(dir, name))) {
      errors.push(`branding/${name} does not exist.`);
    }
  }
  for (const name of [...RESOURCE_FILES, 'electron-builder.json']) {
    try {
      if (
        fs.existsSync(path.join(dir, name)) &&
        !isObject(readJson(path.join(dir, name)))
      ) {
        errors.push(`branding/${name} must hold a JSON object.`);
      }
    } catch (error) {
      errors.push(`branding/${name} is not valid JSON: ${error.message}`);
    }
  }
  if (errors.length > 0) return { errors };

  const brand = {
    ...Object.fromEntries(
      Object.entries(OPTIONS).map(([key, { fallback }]) => [
        key,
        fallback(values),
      ])
    ),
    ...values,
  };
  // The default comes from packageName, which can start with a digit. In an old
  // fork it can also be our link type, and the app would take all of our links.
  if (
    !('protocol' in values) &&
    (brand.protocol === OUR_LINK_TYPE ||
      !OPTIONS.protocol.isValid(brand.protocol))
  ) {
    return {
      errors: [`"protocol" is missing. Use ${OPTIONS.protocol.hint}.`],
    };
  }
  const electronBuilder = createElectronBuilderConfig(brand, dir);
  const { productName, extraMetadata } = electronBuilder;
  if (
    productName !== undefined ||
    extraMetadata?.productName !== brand.productName ||
    extraMetadata.name !== brand.packageName
  ) {
    errors.push(
      'branding/electron-builder.json changes the name of the app. Set "productName" and "packageName" in branding/brand.json.'
    );
  }
  errors.push(...checkFeeds(electronBuilder));
  if (!areImagesCurrent(dir)) {
    errors.push(
      'The images in branding/generated are missing or old. Run yarn brand:images.'
    );
  }
  return { errors, brand, electronBuilder };
};

/** The brand of this build. Without a branding folder, it changes nothing. */
const loadBrand = (dir = brandingDir) => {
  if (!fs.existsSync(dir)) {
    return {
      isWhiteLabel: false,
      electronBuilder: electronBuilderJson,
      appleTeamId: 'S6UPZG7ZR3',
      applyName: (value) => value,
      resolveImage: (file) => file,
      loadSource: () => null,
    };
  }

  const { errors, brand, electronBuilder } = checkBrand(dir);
  if (errors.length > 0) {
    throw new Error(
      `The brand in ${dir} cannot be used:\n- ${errors.join('\n- ')}`
    );
  }

  const applyName = (value) =>
    value
      .replaceAll(OUR_NAME, brand.productName)
      .replaceAll(
        electronBuilderJson.linux.executableName,
        electronBuilder.linux.executableName
      );
  const sources = {
    'package.json': () =>
      JSON.stringify({ ...packageJson, ...electronBuilder.extraMetadata }),
    'electron-builder.json': () => JSON.stringify(electronBuilder),
    'src/brand.json': () =>
      JSON.stringify({
        isWhiteLabel: true,
        websiteUrl: brand.websiteUrl,
        workspaceUrl: brand.workspaceUrl,
        documentationUrl: brand.documentationUrl,
        reportIssueUrl: brand.reportIssueUrl,
        rocketchatLinks:
          brand.protocol === OUR_LINK_TYPE ? 'always' : brand.rocketchatLinks,
      }),
    'src/ui/components/RocketChatLogo.tsx': () => {
      const logo = fs.readFileSync(path.join(dir, 'logo.svg'), 'base64');
      return `export const RocketChatLogo = () => (
        <img
          src='data:image/svg+xml;base64,${logo}'
          alt={${JSON.stringify(brand.productName)}}
          style={{ display: 'block', width: '100%', maxHeight: 128, objectFit: 'contain' }}
        />
      );`;
    },
  };

  return {
    isWhiteLabel: true,
    electronBuilder,
    appleTeamId: brand.appleTeamId,
    applyName,
    resolveImage: (file) => {
      const generated = path.join(dir, 'generated', path.relative(root, file));
      return isFile(generated) ? generated : file;
    },
    loadSource: (file) => {
      const name = toPosix(path.relative(root, file));
      if (/^src\/i18n\/[^/]+\.i18n\.json$/.test(name)) {
        return JSON.stringify(
          mapStrings(readJson(file), (value, keyPath) =>
            LOCALE_KEYS_WITH_OUR_NAME.includes(keyPath)
              ? value
              : applyName(value)
          )
        );
      }
      return Object.hasOwn(sources, name) ? sources[name]() : null;
    },
  };
};

module.exports = { brandingDir, checkBrand, loadBrand, writeImagesHash };
