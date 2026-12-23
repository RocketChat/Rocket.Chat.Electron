import { existsSync, statSync } from 'fs';
import os from 'os';
import path from 'path';

import { app, shell } from 'electron';
import electronDl from 'electron-dl';
import ElectronStore from 'electron-store';
import { t } from 'i18next';

import {
  ownerOnlyFileMode,
  tightenExistingFile,
} from '../../app/main/ownerOnlyFile';
import { openDownloadsWindow } from '../../downloadsWindow/ipc';
import { loggers } from '../../logging/scopes';
import { NOTIFICATIONS_NOTIFICATION_CLICKED } from '../../notifications/actions';
import { createNotification } from '../../notifications/preload';
import { listen } from '../../store';
import { handleWillDownloadEvent } from '../main';

type DownloadPrefs = {
  lastDownloadDirectory?: string;
};

// Lazy default download path resolution
let cachedDefaultDownloadPath: string | null = null;

function getDefaultDownloadPath(): string {
  if (cachedDefaultDownloadPath === null) {
    try {
      cachedDefaultDownloadPath = app.getPath('downloads');
    } catch {
      cachedDefaultDownloadPath = os.tmpdir();
    }
  }
  return cachedDefaultDownloadPath;
}

function isValidDirectory(dir: string): boolean {
  try {
    return !!dir && existsSync(dir) && statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

const downloadStore = new ElectronStore<DownloadPrefs>({
  name: 'download-preferences',
  schema: {
    lastDownloadDirectory: { type: 'string' },
  },
  configFileMode: ownerOnlyFileMode,
});
tightenExistingFile(downloadStore.path, loggers.main);

const MAX_FINISHED_FILE_PATHS = 200;

export const setupElectronDlWithTracking = () => {
  const finishedFilePaths = new Map<unknown, string>();

  listen(
    NOTIFICATIONS_NOTIFICATION_CLICKED,
    ({ payload: { id, category } }) => {
      if (category !== 'DOWNLOADS') {
        return;
      }

      const filePath = finishedFilePaths.get(id);
      if (filePath && existsSync(filePath)) {
        shell.showItemInFolder(filePath);
        return;
      }

      openDownloadsWindow();
    }
  );

  electronDl({
    saveAs: true,
    onStarted: (item) => {
      try {
        // Set the save dialog options with both directory and filename
        const configuredDir = downloadStore.get(
          'lastDownloadDirectory',
          getDefaultDownloadPath()
        );
        const lastDownloadDir =
          configuredDir && isValidDirectory(configuredDir)
            ? configuredDir
            : getDefaultDownloadPath();
        const fullPath = path.join(lastDownloadDir, item.getFilename());

        item.setSaveDialogOptions({
          defaultPath: fullPath,
        });
      } catch {
        // Silently handle any other errors in onStarted
      }
    },
    onCompleted: (file) => {
      try {
        // Remember the directory where the file was saved
        if (file.path) {
          const downloadDirectory = path.dirname(file.path);
          downloadStore.set('lastDownloadDirectory', downloadDirectory);
        }

        createNotification({
          title: t('downloads.title', { defaultValue: 'Downloads' }),
          body: file.filename || 'Unknown file',
          subtitle: t('downloads.notifications.downloadFinished'),
          category: 'DOWNLOADS',
        })
          .then((id) => {
            finishedFilePaths.set(id, file.path);
            if (finishedFilePaths.size > MAX_FINISHED_FILE_PATHS) {
              finishedFilePaths.delete(finishedFilePaths.keys().next().value);
            }
          })
          .catch((error) => loggers.main.error(error));
      } catch {
        // Silently handle any errors in onCompleted
      }
    },
  });

  app.on('session-created', (session) => {
    session.on('will-download', (event, item, sourceWebContents) => {
      handleWillDownloadEvent(event, item, sourceWebContents).catch(() => {
        // Silently handle tracking errors
      });
    });
  });
};

// Export the store for testing purposes
export { downloadStore };
