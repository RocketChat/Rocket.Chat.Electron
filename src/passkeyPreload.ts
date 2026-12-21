import { contextBridge, ipcRenderer } from 'electron';

// Electron exposes account selection but does not report the page's abort.
// Only the requesting frame can dismiss its own picker.
if (location.protocol === 'https:' || location.protocol === 'http:') {
  contextBridge.executeInMainWorld({
    args: [() => ipcRenderer.send('webauthn/cancel-picker')],
    func: (cancelPicker: () => void) => {
      const { credentials } = navigator;
      if (!credentials?.get) return;

      credentials.get = new Proxy(credentials.get, {
        apply(get, receiver, args) {
          const result = Reflect.apply(get, receiver, args);
          const [options] = args;
          if (options?.publicKey) {
            const { signal } = options;
            if (signal instanceof AbortSignal && !signal.aborted) {
              result.catch(() => {
                if (signal.aborted) cancelPicker();
              });
            }
          }
          return result;
        },
      });
    },
  });
}
