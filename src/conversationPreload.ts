import { contextBridge, ipcRenderer } from 'electron';

// Use the client's native call path without exposing the workspace preload.
contextBridge.exposeInMainWorld('RocketChatDesktop', {
  // The web client calls these at startup. Workspace state belongs to the main window.
  setUrlResolver: () => undefined,
  setFavicon: () => undefined,
  setTitle: () => undefined,
  setUserPresenceDetection: () => undefined,
  openInternalVideoChatWindow: (url: string): void => {
    if (typeof url === 'string') {
      ipcRenderer.send('conversation/open-call', url);
    }
  },
});
