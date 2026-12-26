const fs = require('fs');
const path = require('path');

const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

const { loadBrand } = require('./brand');
const { findOurName } = require('./findOurName');
const {
  getAssociationsFileName,
  renderDefaultAppAssociations,
} = require('./windowsNames');

async function setupLinuxWrapper(context) {
  const { appOutDir } = context;

  const binaryPath = path.join(appOutDir, context.packager.executableName);
  const binaryBinPath = `${binaryPath}.bin`;
  const wrapperSrc = path.join(__dirname, 'linux', 'wrapper.sh');
  const wrapperDest = binaryPath;

  if (fs.existsSync(binaryBinPath)) {
    console.log('Wrapper already installed, skipping');
    return;
  }

  console.log('Setting up Linux display server wrapper...');

  fs.renameSync(binaryPath, binaryBinPath);
  console.log(`  Renamed binary to ${path.basename(binaryBinPath)}`);

  fs.copyFileSync(wrapperSrc, wrapperDest);
  fs.chmodSync(wrapperDest, 0o755);
  console.log(`  Installed wrapper script as ${path.basename(wrapperDest)}`);

  console.log('Linux wrapper setup complete');
}

function renderWindowsAssociations(context) {
  const { appInfo } = context.packager;
  const resourcesDir = context.packager.getResourcesDir(context.appOutDir);
  const template = path.join(
    resourcesDir,
    'RocketChatDefaultAppAssociations.xml'
  );
  const xml = fs.readFileSync(template, 'utf8');
  fs.rmSync(template);
  fs.writeFileSync(
    path.join(resourcesDir, getAssociationsFileName(appInfo.productFilename)),
    renderDefaultAppAssociations(xml, {
      productName: appInfo.productName,
      productFilename: appInfo.productFilename,
    })
  );
}

exports.default = async function afterPack(context) {
  console.log(
    'AfterPack: Platform =',
    context.electronPlatformName,
    'OutDir =',
    context.appOutDir
  );

  // The app ID cannot tell, because a brand can keep ours.
  const { isWhiteLabel, electronBuilder } = loadBrand();
  if (
    isWhiteLabel &&
    JSON.stringify(context.packager.config.publish) !==
      JSON.stringify(electronBuilder.publish)
  ) {
    throw new Error(
      'branding/ exists, but this package does not use it. Add --config build/electron-builder.config.js to the electron-builder command.'
    );
  }

  const { appInfo } = context.packager;
  let appPath;
  switch (context.electronPlatformName) {
    case 'darwin':
    case 'mas':
      appPath = path.join(context.appOutDir, `${appInfo.productFilename}.app`);
      break;
    case 'win32':
      appPath = path.join(context.appOutDir, `${appInfo.productFilename}.exe`);
      break;
    default:
      appPath = path.join(context.appOutDir, context.packager.executableName);
      break;
  }

  // Fuses MUST be applied BEFORE signing. Per Electron docs:
  // "Because they are flipped at package time before you code sign your app,
  // the OS becomes responsible for ensuring those bits aren't flipped back
  // via OS-level code signing validation"
  // See: https://www.electronjs.org/docs/latest/tutorial/fuses
  console.log('Applying electron fuses for enhanced security to:', appPath);

  await flipFuses(appPath, {
    version: FuseVersion.V1,
    // The fuses break the signature, and an Apple silicon Mac does not start such an app when nothing signs it later.
    // The two halves of a universal app stay unsigned, because they must hold the same files.
    resetAdHocDarwinSignature:
      context.electronPlatformName === 'darwin' &&
      !context.appOutDir.endsWith('-temp'),
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.LoadBrowserProcessSpecificV8Snapshot]: false,
    [FuseV1Options.GrantFileProtocolExtraPrivileges]: true,
  });

  console.log('Electron fuses applied successfully');

  if (context.electronPlatformName === 'linux') {
    await setupLinuxWrapper(context);
  }

  if (context.electronPlatformName === 'win32') {
    renderWindowsAssociations(context);
  }

  // A brand can hold our name on purpose, for example "Acme Rocket.Chat".
  if (isWhiteLabel && !appInfo.productName.includes('Rocket.Chat')) {
    const found = findOurName(context.appOutDir);
    if (found.length > 0) {
      throw new Error(
        `Your users could see the name "Rocket.Chat" in these files. If app/ holds files of an old build, run yarn clean and build again.\n- ${found.join('\n- ')}`
      );
    }
  }
};
