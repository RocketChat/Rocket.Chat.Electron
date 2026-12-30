import { contextBridge, ipcRenderer } from 'electron';

// Electron identifies the frame but not the credentials.get() call. Only bind
// a picker when the frame has exactly one outstanding public-key request.
if (location.protocol === 'https:' || location.protocol === 'http:') {
  const pending = new Set<{ pickerId?: string; aborted?: boolean }>();
  let canMatchNewPicker = true;
  const cancelPicker = (pickerId: string) =>
    ipcRenderer.send('webauthn/cancel-picker', pickerId);

  ipcRenderer.on('webauthn/picker-opened', (_event, pickerId: string) => {
    if (!canMatchNewPicker || pending.size !== 1) return;
    const [request] = pending;
    if (request.pickerId) return;
    if (request.aborted) {
      pending.delete(request);
      cancelPicker(pickerId);
    } else {
      request.pickerId = pickerId;
    }
  });

  const losePickerAssociation = () => {
    canMatchNewPicker = false;
    for (const request of pending) {
      if (!request.pickerId) pending.delete(request);
    }
  };

  const beginRequest = () => {
    // A notification could belong to either request, even if one settles
    // before it arrives. Existing bindings can still be used safely.
    if ([...pending].some((request) => !request.pickerId)) {
      losePickerAssociation();
    }
    const request: { pickerId?: string; aborted?: boolean } = {};
    if (canMatchNewPicker) pending.add(request);
    return (aborted: boolean) => {
      if (!pending.has(request)) return;
      if (aborted && !request.pickerId) {
        request.aborted = true;
        return;
      }
      pending.delete(request);
      if (aborted && request.pickerId) cancelPicker(request.pickerId);
    };
  };

  contextBridge.executeInMainWorld({
    args: [beginRequest, losePickerAssociation],
    func: (
      begin: () => (aborted: boolean) => void,
      disassociate: () => void
    ) => {
      const { credentials } = navigator;
      if (!credentials?.get) return;

      credentials.get = new Proxy(credentials.get, {
        apply(get, receiver, args) {
          const result = Reflect.apply(get, receiver, args);
          try {
            const [options] = args;
            if (options?.publicKey) {
              const { signal } = options;
              if (signal?.aborted) return result;
              const finish = begin();
              void result
                .then(
                  () => finish(false),
                  (error: unknown) => {
                    let aborted = false;
                    try {
                      aborted =
                        signal?.aborted === true &&
                        Object.is(error, signal.reason);
                    } finally {
                      finish(aborted);
                    }
                  }
                )
                .catch(() => disassociate());
            }
          } catch {
            // The browser has already read the options. Preserve its result
            // if a page accessor throws when the observer reads them again.
            disassociate();
          }
          return result;
        },
      });
    },
  });
}
