const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const electronBuilderJson = require('../electron-builder.json');
const packageJson = require('../package.json');
const { getProgIdPrefix } = require('./windowsNames');

const root = path.join(__dirname, '..');
const brandingDir = path.join(root, 'branding');

// The address of a GitHub repository holds the name too, and must keep it.
const OUR_NAME = /(?<!RocketChat\/)Rocket\.Chat/g;
const OUR_LINK_TYPE = 'rocketchat';
const SVG_FILES = ['icon.svg', 'tray.svg', 'logo.svg'];
const RESOURCE_FILES = ['servers.json', 'overridden-settings.json'];

// Entry N changes the values of a brand.json from format N + 1 to N + 2. Add an
// entry only when a key gets another name or goes away. A new key in OPTIONS
// has a default value, so it needs no entry.
const MIGRATIONS = [];
const FORMAT_VERSION = MIGRATIONS.length + 1;

const isObject = (value) =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();
const readJson = (file) => {
  const json = fs.readFileSync(file, 'utf8');
  if (json.startsWith('\uFEFF')) {
    throw new Error(
      'the file starts with a byte order mark, which editors do not show. Save it as "UTF-8" without "BOM".'
    );
  }
  return JSON.parse(json);
};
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
  documentationUrl: { ...url, fallback: (brand) => brand.websiteUrl },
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

const mapStrings = (value, map) => {
  if (typeof value === 'string') return map(value);
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, map));
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, mapStrings(item, map)])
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

const holdsLogin = (feed) => {
  if (
    /"(requestHeaders|[^"]*(token|password|secret)[^"]*)":/i.test(
      JSON.stringify(feed)
    )
  ) {
    return true;
  }
  if (!URL.canParse(feed.url)) return false;
  // The updater adds the query of the address to each request.
  const { username, password, search } = new URL(feed.url);
  return Boolean(username || password || search);
};

const isWithoutHttps = (feed) =>
  feed.protocol === 'http' ||
  (feed.provider === 'generic' && !url.isValid(feed.url)) ||
  [feed.url, feed.endpoint].some(
    (address) => address != null && !url.isValid(address)
  );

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
    if (holdsLogin(feed)) {
      errors.push(
        'The update feed holds a token, a password or "requestHeaders", or its address has a "?" part. The build writes this entry into the app, so each user could read it. Remove it, and use a feed that needs no login.'
      );
    }
    if (feed.private) {
      errors.push(
        'The update feed is a private repository. The app of a user has no login for it, so your users would get no updates. Use a feed that needs no login.'
      );
    }
    if (isWithoutHttps(feed)) {
      errors.push(
        `The address of the update feed is not ${url.hint}. On another connection, anyone in the network could send a false update.`
      );
    }
    if (feed.channel !== undefined && feed.channel !== 'latest') {
      errors.push(
        `The update feed has the channel ${JSON.stringify(feed.channel)}, but the app reads the "latest" files. Your users would get no updates. Remove "channel".`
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

/** Our images in the overrides, which would replace the ones of the brand. */
const findOurImages = (dir) => {
  const file = path.join(dir, 'electron-builder.json');
  const images = [];
  JSON.stringify(isFile(file) ? readJson(file) : {}, (key, value) => {
    if (
      key !== 'to' &&
      typeof value === 'string' &&
      isFile(path.join(dir, 'generated', value))
    ) {
      images.push(value);
    }
    return value;
  });
  return images;
};

// The browser draws an SVG file alone, and leaves out each file that it names.
const LINKED_FILE =
  /<(?!(?:\w+:)?a\b)[^>]*\bhref\s*=\s*["'](?!\s*(?:data:|#|["']))|\burl\((?!\s*["']?\s*(?:data:|#))|@import\s*["'](?!\s*data:)/i;

/** Without the comments, and with the quotes that an SVG editor escapes. */
const readSvg = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/&(?:quot|apos|#34|#39);/g, "'");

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
    const advice =
      source?.formatVersion >= 1 && source.formatVersion < FORMAT_VERSION
        ? 'Run yarn brand:check. It changes the file.'
        : 'Merge the release that belongs to this folder.';
    return {
      errors: [
        `"formatVersion" in branding/brand.json is ${JSON.stringify(source?.formatVersion)}, but this version of the app reads format ${FORMAT_VERSION}. ${advice}`,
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
    } else if (LINKED_FILE.test(readSvg(path.join(dir, name)))) {
      errors.push(
        `branding/${name} names another file, which would be missing in the image. Embed that file in the SVG file.`
      );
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
  if (
    extraMetadata?.version !== undefined &&
    !matches(/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/)(extraMetadata.version)
  ) {
    errors.push(
      '"extraMetadata.version" in branding/electron-builder.json is not valid. Use three numbers, for example "4.20.1". With another form, the app cannot update.'
    );
  }
  for (const image of findOurImages(dir)) {
    errors.push(
      `branding/electron-builder.json names "${image}", which is an image of Rocket.Chat. Remove it, because the build uses the image of your brand. If you need the path, write "branding/generated/${image}".`
    );
  }
  errors.push(...checkFeeds(electronBuilder));
  if (!areImagesCurrent(dir)) {
    errors.push(
      'The images in branding/generated are missing or old. Run yarn brand:images.'
    );
  }

  const warnings = Object.keys({ ...REQUIRED, ...OPTIONS })
    .filter(
      (key) => /Url$/.test(key) && /rocket\.?chat/i.test(String(brand[key]))
    )
    .map((key) => `"${key}" shows the name of Rocket.Chat to your users.`);
  if (brand.appId === electronBuilderJson.appId) {
    warnings.push(
      `"appId" is the ID of the Rocket.Chat app. Keep it only if your users already have your app with this ID.`
    );
  }
  if (/^RocketChat$/i.test(getProgIdPrefix(brand.productName))) {
    warnings.push(
      '"productName" gives the names of the Rocket.Chat app in the Windows registry. If a computer has both apps, the removal of one breaks the tel: links of the other.'
    );
  }
  const defaults = Object.fromEntries(
    Object.keys(OPTIONS)
      .filter((key) => !(key in values))
      .map((key) => [key, brand[key]])
  );
  return { errors, warnings, defaults, brand, electronBuilder };
};

/** Changes a brand.json of an earlier format to the current one. */
const migrateBrand = (dir, migrations = MIGRATIONS) => {
  const file = path.join(dir, 'brand.json');
  let source;
  try {
    source = readJson(file);
  } catch {
    // checkBrand reports a missing file and an invalid file.
    return false;
  }
  if (!isObject(source)) return false;
  const { formatVersion, ...values } = source;
  if (!(formatVersion >= 1 && formatVersion <= migrations.length)) return false;
  const migrated = {
    formatVersion: migrations.length + 1,
    ...migrations
      .slice(formatVersion - 1)
      .reduce((result, migrate) => migrate(result), values),
  };
  fs.writeFileSync(file, `${JSON.stringify(migrated, null, 2)}\n`);
  return true;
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
      .replace(OUR_NAME, () => brand.productName)
      .replaceAll(
        electronBuilderJson.linux.executableName,
        electronBuilder.linux.executableName
      );
  const sources = {
    'package.json': () =>
      JSON.stringify({ ...packageJson, ...electronBuilder.extraMetadata }),
    // Each user can read the app, and the other keys can hold a password.
    'electron-builder.json': () => {
      const { appId, protocols, publish } = electronBuilder;
      return JSON.stringify({ appId, protocols, publish });
    },
    'src/brand.json': () =>
      JSON.stringify({
        isWhiteLabel: true,
        websiteUrl: brand.websiteUrl,
        workspaceUrl: brand.workspaceUrl,
        documentationUrl: brand.documentationUrl,
        reportIssueUrl: brand.reportIssueUrl,
        // Our page about the supported versions shows our name.
        supportedVersionsUrl: brand.documentationUrl,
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
      if (Object.hasOwn(sources, name)) return sources[name]();
      return /^src\/.*\.(json|tsx?)$/.test(name)
        ? applyName(fs.readFileSync(file, 'utf8'))
        : null;
    },
  };
};

module.exports = {
  OUR_NAME,
  brandingDir,
  checkBrand,
  loadBrand,
  migrateBrand,
  writeImagesHash,
};
