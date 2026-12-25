const path = require('path');

const { notarize } = require('electron-notarize');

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
      ascProvider: 'S6UPZG7ZR3',
      teamId: 'S6UPZG7ZR3',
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
