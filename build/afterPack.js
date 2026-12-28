const fs = require('fs');
const path = require('path');

const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');
const { Arch } = require('electron-builder');

async function setupLinuxWrapper(context) {
  const { appOutDir } = context;

  const binaryPath = path.join(appOutDir, 'rocketchat-desktop');
  const binaryBinPath = path.join(appOutDir, 'rocketchat-desktop.bin');
  const wrapperSrc = path.join(__dirname, 'linux', 'wrapper.sh');
  const wrapperDest = path.join(appOutDir, 'rocketchat-desktop');

  if (fs.existsSync(binaryBinPath)) {
    console.log('Wrapper already installed, skipping');
    return;
  }

  console.log('Setting up Linux display server wrapper...');

  fs.renameSync(binaryPath, binaryBinPath);
  console.log('  Renamed binary to rocketchat-desktop.bin');

  fs.copyFileSync(wrapperSrc, wrapperDest);
  fs.chmodSync(wrapperDest, 0o755);
  console.log('  Installed wrapper script as rocketchat-desktop');

  console.log('Linux wrapper setup complete');
}

// Dictation runs only on macOS (every slice stays identical for the universal merge)
// and Windows x64. The other packages would carry an engine they never load.
function removeUnusedDictationEngine(context) {
  const { electronPlatformName, appOutDir } = context;
  const arch = Arch[context.arch];
  if (electronPlatformName === 'darwin' || electronPlatformName === 'mas')
    return;
  if (electronPlatformName === 'win32' && arch === 'x64') return;

  const unpacked = path.join(
    appOutDir,
    'resources',
    'app.asar.unpacked',
    'node_modules'
  );
  for (const dir of ['@transcribe-cpp', '@koromix']) {
    fs.rmSync(path.join(unpacked, dir), { recursive: true, force: true });
  }
  console.log(
    `Removed the dictation engine from the ${electronPlatformName} ${arch} package`
  );
}

exports.default = async function afterPack(context) {
  console.log(
    'AfterPack: Platform =',
    context.electronPlatformName,
    'OutDir =',
    context.appOutDir
  );

  let appPath;
  switch (context.electronPlatformName) {
    case 'darwin':
    case 'mas':
      appPath = `${context.appOutDir}/Rocket.Chat.app`;
      break;
    case 'win32':
      appPath = `${context.appOutDir}/Rocket.Chat.exe`;
      break;
    default:
      appPath = `${context.appOutDir}/rocketchat-desktop`;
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

  removeUnusedDictationEngine(context);

  if (context.electronPlatformName === 'linux') {
    await setupLinuxWrapper(context);
  }
};
