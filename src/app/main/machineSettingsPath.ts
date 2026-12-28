import fs from 'fs';

import packageJson from '../../../package.json';

// On macOS, a machine-wide overridden-settings.json replaces the one in the
// app bundle, as servers.json does. Null when no such file exists.
export const getMachineOverriddenSettingsPath = (): string | null => {
  if (process.platform !== 'darwin') {
    return null;
  }

  const filePath = `/Library/Preferences/${packageJson.productName}/overridden-settings.json`;

  return fs.existsSync(filePath) ? filePath : null;
};
