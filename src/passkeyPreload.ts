import { contextBridge, ipcRenderer } from 'electron';

// Electron identifies the frame but not the credentials.get() call. Only bind
// a picker when the frame has exactly one outstanding public-key request.
if (location.protocol === 'https:' || location.protocol === 'http:') {
  const pending = new Set<{ pickerId?: string }>();
  ipcRenderer.on('webauthn/picker-opened', (_event, pickerId: string) => {
    if (pending.size !== 1) return;
    const [request] = pending;
    request.pickerId ??= pickerId;
  });

  const beginRequest = () => {
    const request: { pickerId?: string } = {};
    pending.add(request);
    return (aborted: boolean) => {
      if (pending.delete(request) && aborted && request.pickerId) {
        ipcRenderer.send('webauthn/cancel-picker', request.pickerId);
      }
    };
  };

  contextBridge.executeInMainWorld({
    args: [beginRequest],
    func: (begin: () => (aborted: boolean) => void) => {
      const { credentials } = navigator;
      if (!credentials?.get) return;

      credentials.get = new Proxy(credentials.get, {
        apply(get, receiver, args) {
          const result = Reflect.apply(get, receiver, args);
          const [options] = args;
          if (options?.publicKey && !options.signal?.aborted) {
            const { signal } = options;
            const finish = begin();
            result.then(
              () => finish(false),
              (error: unknown) =>
                finish(
                  signal?.aborted === true && Object.is(error, signal.reason)
                )
            );
          }
          return result;
        },
      });
    },
  });
}
