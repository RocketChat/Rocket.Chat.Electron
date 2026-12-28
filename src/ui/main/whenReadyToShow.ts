import type { BrowserWindow } from 'electron';

export const READY_TO_SHOW_FALLBACK_MS = 1000;

// Resolves when the window has painted its first frame, or shortly after its
// page loads when no paint comes. On KDE Plasma 6 Wayland a hidden window
// can load its page and never fire 'ready-to-show', and startup must not
// wait for it forever.
export const whenReadyToShow = (
  window: BrowserWindow,
  fallbackMs = READY_TO_SHOW_FALLBACK_MS
): Promise<void> =>
  new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;

    const settle = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };

    window.once('ready-to-show', settle);
    window.webContents.once('did-finish-load', () => {
      timer = setTimeout(settle, fallbackMs);
    });
  });
