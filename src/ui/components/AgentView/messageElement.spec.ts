import { MESSAGE_ELEMENT } from '../../../servers/messageLinks';

// The DOM shape of the web client 8.x: an image in a message carries the file ID.
const message = () => {
  const item = document.createElement('div');
  item.setAttribute('role', 'listitem');
  item.dataset.id = 'message-id';
  item.innerHTML =
    '<div class="body"><img class="gallery-item" data-id="file-id"></div>';
  document.body.append(item);
  return item;
};

describe('Send to agent', () => {
  afterEach(() => document.body.replaceChildren());

  it('names the message when the user right-clicks its image', () => {
    const image = message().querySelector('img') as Element;

    expect(image.closest(MESSAGE_ELEMENT)?.getAttribute('data-id')).toBe(
      'message-id'
    );
  });

  it('names the message when the user right-clicks its text', () => {
    const body = message().querySelector('.body') as Element;

    expect(body.closest(MESSAGE_ELEMENT)?.getAttribute('data-id')).toBe(
      'message-id'
    );
  });
});
