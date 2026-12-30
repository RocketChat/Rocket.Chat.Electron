import path from 'path';

// The build names the executable after productFilename, while app.name follows package.json, which can differ.
// On Linux, build/afterPack.js adds the .bin suffix.
export const getExecutableName = (): string =>
  path.win32.basename(process.execPath).replace(/\.(?:exe|bin)$/i, '');

// Must agree with getProgIdPrefix in build/windowsNames.js.
export const getWindowsProgId = (scheme: string): string =>
  `${getExecutableName().replace(/[. ]/g, '')}.${scheme}`;
