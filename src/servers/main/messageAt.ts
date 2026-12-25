import type { WebContents } from 'electron';

import { MESSAGE_ELEMENT } from '../messageLinks';

/** Where the webview of a workspace view sits in the window that holds it. */
const findViewOffset = (
  webContents: WebContents
): Promise<{ x: number; y: number }> =>
  (
    webContents.hostWebContents?.executeJavaScript(
      `(() => { const v = [...document.querySelectorAll('webview')].find((v) => { try { return v.getWebContentsId() === ${webContents.id}; } catch { return false; } }); const r = v?.getBoundingClientRect(); return { x: r?.x ?? 0, y: r?.y ?? 0 }; })()`
    ) ?? Promise.resolve({ x: 0, y: 0 })
  ).catch(() => ({ x: 0, y: 0 }));

/**
 * The ID of the message under the cursor of a workspace view, or null. `x` and `y`
 * come from a `context-menu` event, which gives them in the coordinates of the window.
 */
export const findMessageIdAt = async (
  webContents: WebContents,
  x: number,
  y: number
): Promise<string | null> => {
  const offset = await findViewOffset(webContents);
  const zoom = webContents.getZoomFactor() || 1;
  return webContents
    .executeJavaScript(
      `document.elementFromPoint(${(x - offset.x) / zoom}, ${(y - offset.y) / zoom})?.closest(${JSON.stringify(MESSAGE_ELEMENT)})?.getAttribute('data-mid') ?? null`
    )
    .catch(() => null);
};
