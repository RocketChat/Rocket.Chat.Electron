import fs from 'fs';
import path from 'path';

import { app } from 'electron';

import { ownerOnlyDirMode } from './ownerOnlyFile';

export const setUserDataDirectory = (): void => {
  if (process.env.NODE_ENV !== 'development' || process.mas) {
    return;
  }

  const folder = path.join(app.getPath('appData'), `${app.name} (development)`);
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true, mode: ownerOnlyDirMode });
  }

  console.log(`Setting user data directory to ${folder}`);
  app.setPath('userData', folder);
};
