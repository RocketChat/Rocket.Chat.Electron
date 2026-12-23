import { MESSAGE_ELEMENT } from '../../../servers/messageLinks';

// The DOM shape of the web client 8.x and 9.x: a message row carries its ID in data-id and
// data-mid, an image in a message carries the file ID in its own data-id, and the date line
// before a day carries the timestamp in data-id only.
const message = () => {
  const item = document.createElement('div');
  item.setAttribute('role', 'listitem');
  item.dataset.id = 'message-id';
  item.dataset.mid = 'message-id';
  item.innerHTML =
    '<div class="body"><img class="gallery-item" data-id="file-id"></div>';
  document.body.append(item);
  return item;
};

const dateLine = () => {
  const item = document.createElement('div');
  item.setAttribute('role', 'listitem');
  item.dataset.id = '1766448000000';
  item.innerHTML = '<span class="bubble">Dec 23, 2026</span>';
  document.body.append(item);
  return item;
};

describe('Send to agent', () => {
  afterEach(() => document.body.replaceChildren());

  it('names the message when the user right-clicks its image', () => {
    const image = message().querySelector('img') as Element;

    expect(image.closest(MESSAGE_ELEMENT)?.getAttribute('data-mid')).toBe(
      'message-id'
    );
  });

  it('names the message when the user right-clicks its text', () => {
    const body = message().querySelector('.body') as Element;

    expect(body.closest(MESSAGE_ELEMENT)?.getAttribute('data-mid')).toBe(
      'message-id'
    );
  });

  it('names no message when the user right-clicks the date line', () => {
    const bubble = dateLine().querySelector('.bubble') as Element;

    expect(bubble.closest(MESSAGE_ELEMENT)).toBeNull();
  });
});
