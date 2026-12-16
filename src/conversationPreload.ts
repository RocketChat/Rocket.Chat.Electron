import { contextBridge, ipcRenderer } from 'electron';

// Use the client's native call path without exposing the workspace preload.
contextBridge.exposeInMainWorld('RocketChatDesktop', {
  openInternalVideoChatWindow: (url: string): void => {
    if (typeof url === 'string') {
      ipcRenderer.send('conversation/open-call', url);
    }
  },
});
