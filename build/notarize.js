const path = require('path');

const { notarize } = require('electron-notarize');

const { loadBrand } = require('./brand');

exports.default = async function afterSign(context) {
  const { electronPlatformName, appOutDir } = context;

  if (electronPlatformName === 'win32') {
    console.log('AfterSign: Windows - fuses already applied in afterPack');
    return;
  }

  if (
    electronPlatformName !== 'darwin' ||
    process.env.FORCE_NOTARIZE !== 'true'
  ) {
    return;
  }

  const { appInfo } = context.packager;
  const { isWhiteLabel, appleTeamId } = loadBrand();
  const teamId = (isWhiteLabel && process.env.APPLE_TEAM_ID) || appleTeamId;
  if (!teamId) {
    throw new Error(
      'Set APPLE_TEAM_ID or "appleTeamId" in branding/brand.json.'
    );
  }

  process.stdout.write('Notarizing...');
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      process.stdout.write('.');
    }, 15000);

    notarize({
      tool: 'notarytool',
      appBundleId: appInfo.id,
      appPath: path.join(appOutDir, `${appInfo.productFilename}.app`),
      appleId: process.env.APPLEID,
      appleIdPassword: process.env.APPLEIDPASS,
      ascProvider: teamId,
      teamId,
    })
      .then(() => {
        clearInterval(timer);
        console.log();
        resolve();
      })
      .catch((error) => {
        clearInterval(timer);
        console.log();
        reject(error);
      });
  });
};
