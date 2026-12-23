/**
 * @jest-environment jsdom
 */
import type { WebContents } from 'electron';

import { findMessageIdAt } from '../main/messageAt';

// Markup in the shape that the web client of 8.5.7 and 9.1.2 renders. The date line is
// MessageListItem (Box, role listitem, data-id = ts), the thread date line is ThreadMessageItem
// (ListRow, role listitem, data-id = ts), a message is RoomMessage and ThreadMessage (role
// listitem, data-id and data-mid = message _id), a system message is SystemMessage (role listitem,
// no ID), and an image in a message carries the file ID in its own data-id.
const markup = `
<div role="list">
  <div role="listitem" data-id="1766448000000" data-time="20261223">
    <div class="message-divider"><span class="bubble" data-qa="date">Dec 23, 2026</span></div>
  </div>
  <div role="listitem" data-id="1766448000000">
    <div class="message-divider"><span class="unread">unread messages</span></div>
  </div>
  <div role="listitem" id="msg-1" data-id="msg-1" data-mid="msg-1" data-unread="false">
    <div class="body"><p class="text">Hello</p>
      <blockquote><span>quoted text</span></blockquote>
      <img class="gallery-item" data-id="file-id">
    </div>
  </div>
  <div role="listitem">
    <div role="link" data-mid="msg-2"><span class="preview">thread preview</span></div>
  </div>
  <div role="listitem" data-system-message-type="uj" tabindex="0"><span class="system">joined</span></div>
  <div role="listitem" data-id="1766448000000" data-time="20261223" class="thread-date">
    <div class="message-divider"><span class="bubble">Dec 23, 2026</span></div>
  </div>
  <div role="listitem" id="t-1" data-id="t-1" data-mid="t-1"><p class="thread-text">In a thread</p></div>
</div>`;

const render = () => {
  document.body.innerHTML = markup;
};

const webContentsOf = () =>
  ({
    id: 7,
    getZoomFactor: () => 1,
    // The page runs the injected code, so the test runs it in the same jsdom window.
    // eslint-disable-next-line no-eval
    executeJavaScript: async (code: string) => eval(code),
  }) as unknown as WebContents;

// The injected code asks the page which element is at the point, so the test puts the target there.
const idOfClickOn = (selector: string) => {
  const target = document.querySelector(selector) as Element;
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => target,
  });
  return findMessageIdAt(webContentsOf(), 0, 0);
};

describe('findMessageIdAt on the markup of the web client', () => {
  beforeEach(render);

  it('names no message for the date line of a day', async () => {
    await expect(idOfClickOn('.bubble')).resolves.toBeNull();
  });

  it('names no message for the unread line', async () => {
    await expect(idOfClickOn('.unread')).resolves.toBeNull();
  });

  it('names no message for the date line in a thread', async () => {
    await expect(idOfClickOn('.thread-date .bubble')).resolves.toBeNull();
  });

  it('names no message for a thread preview in the room', async () => {
    await expect(idOfClickOn('.preview')).resolves.toBeNull();
  });

  it('names no message for a system message', async () => {
    await expect(idOfClickOn('.system')).resolves.toBeNull();
  });

  it('names the message for its text', async () => {
    await expect(idOfClickOn('.text')).resolves.toBe('msg-1');
  });

  it('names the message for its quote', async () => {
    await expect(idOfClickOn('blockquote span')).resolves.toBe('msg-1');
  });

  it('names the message for its image, not the file', async () => {
    await expect(idOfClickOn('img')).resolves.toBe('msg-1');
  });

  it('names the message in a thread', async () => {
    await expect(idOfClickOn('.thread-text')).resolves.toBe('t-1');
  });
});
