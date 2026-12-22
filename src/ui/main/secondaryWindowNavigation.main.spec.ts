import type { BrowserWindow } from 'electron';

import { lockWindowNavigation } from './secondaryWindowNavigation';

const pageUrl = 'file:///app/app/document-viewer-window.html?url=a';

const isBlocked = (url: string): boolean => {
  const on = jest.fn();
  lockWindowNavigation({
    webContents: { on, getURL: () => pageUrl },
  } as unknown as BrowserWindow);

  const [eventName, listener] = on.mock.calls[0];
  expect(eventName).toBe('will-navigate');

  const preventDefault = jest.fn();
  listener({ preventDefault }, url);
  return preventDefault.mock.calls.length > 0;
};

describe('lockWindowNavigation', () => {
  it('lets the window reload its own page', () => {
    expect(isBlocked(pageUrl)).toBe(false);
  });

  it.each([
    ['another local file', 'file:///Users/someone/Downloads/page.html'],
    [
      'its own page with other parameters',
      'file:///app/app/document-viewer-window.html?url=b',
    ],
    ['a web page', 'https://example.com/'],
    ['a data URL', 'data:text/html,hello'],
  ])('blocks %s', (_name, url) => {
    expect(isBlocked(url)).toBe(true);
  });
});
