import { linkForContextMenu } from '../common';

describe('linkForContextMenu', () => {
  const pageUrl = 'https://chat.example.com/channel/general/thread/T1?jump=x';

  it('links the message under the cursor, keeping the thread path', () => {
    expect(linkForContextMenu({ pageUrl, messageId: 'M1' })).toBe(
      'https://chat.example.com/channel/general/thread/T1?msg=M1'
    );
  });

  it('uses a workspace link under the cursor when no message is there', () => {
    expect(
      linkForContextMenu({
        pageUrl,
        linkUrl: 'https://chat.example.com/group/team',
      })
    ).toBe('https://chat.example.com/group/team');
  });

  it('falls back to the open room for links to other sites', () => {
    expect(
      linkForContextMenu({
        pageUrl,
        linkUrl: 'https://evil.example.com/channel/x',
      })
    ).toBe('https://chat.example.com/channel/general/thread/T1');
  });
});
