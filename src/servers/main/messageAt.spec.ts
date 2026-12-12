import type { WebContents } from 'electron';

import { findMessageIdAt } from './messageAt';

const fakeView = ({
  offset,
  zoom = 1,
}: {
  offset: { x: number; y: number } | null;
  zoom?: number;
}) => {
  const executeJavaScript = jest.fn(async (_code: string) => 'msg-1');
  const view = {
    id: 7,
    getZoomFactor: () => zoom,
    executeJavaScript,
    hostWebContents: offset
      ? { executeJavaScript: jest.fn(async () => offset) }
      : null,
  } as unknown as WebContents;
  return { view, executeJavaScript };
};

describe('findMessageIdAt', () => {
  it('turns the window point of a context menu into a point of the view', async () => {
    const { view, executeJavaScript } = fakeView({ offset: { x: 5, y: 41 } });

    await expect(findMessageIdAt(view, 568, 431)).resolves.toBe('msg-1');

    expect(executeJavaScript.mock.calls[0][0]).toContain(
      'document.elementFromPoint(563, 390)'
    );
  });

  it('divides by the zoom of the view after it removes the offset', async () => {
    const { view, executeJavaScript } = fakeView({
      offset: { x: 10, y: 20 },
      zoom: 2,
    });

    await findMessageIdAt(view, 110, 220);

    expect(executeJavaScript.mock.calls[0][0]).toContain(
      'document.elementFromPoint(50, 100)'
    );
  });

  it('uses the point as is when the view has no host window', async () => {
    const { view, executeJavaScript } = fakeView({ offset: null });

    await findMessageIdAt(view, 30, 40);

    expect(executeJavaScript.mock.calls[0][0]).toContain(
      'document.elementFromPoint(30, 40)'
    );
  });
});
