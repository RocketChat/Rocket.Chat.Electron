import type { BrowserWindow } from 'electron';

/**
 * Keeps a window with Node.js access on the page it was opened with, so that
 * content shown inside it can never replace it with another local file. Only a
 * reload of the same URL passes.
 */
export const lockWindowNavigation = ({ webContents }: BrowserWindow): void => {
  webContents.on('will-navigate', (event, url) => {
    if (url !== webContents.getURL()) {
      event.preventDefault();
    }
  });
};
