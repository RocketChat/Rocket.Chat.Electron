import type { WebContents } from 'electron';

import { MESSAGE_ELEMENT } from '../messageLinks';

/** The ID of the message under the cursor of a workspace view, or null. */
export const findMessageIdAt = (
  webContents: WebContents,
  x: number,
  y: number
): Promise<string | null> => {
  const zoom = webContents.getZoomFactor() || 1;
  return webContents
    .executeJavaScript(
      `document.elementFromPoint(${x / zoom}, ${y / zoom})?.closest(${JSON.stringify(MESSAGE_ELEMENT)})?.getAttribute('data-id') ?? null`
    )
    .catch(() => null);
};
