import {
  linkForContextMenu,
  parseWorkspaceLink,
  plainLine,
  viewLinkOf,
} from '../common';

const WORKSPACE = 'https://chat.example.com';

describe('plainLine', () => {
  it('drops the breaks and the marks that could imitate the text of the app', () => {
    expect(plainLine(' Hi\r\n\tall\u2028now\u0000\u001b ')).toBe('Hi all now');
    expect(plainLine('\u202eevil\u202c \u2066a\u2069\u200b')).toBe('evil a');
  });

  it('keeps joined emoji and other scripts', () => {
    expect(plainLine('👩\u200d💻 שלום')).toBe('👩\u200d💻 שלום');
  });
});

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

describe('parseWorkspaceLink', () => {
  it('reads a DM link and a workspace under a sub-path', () => {
    expect(
      parseWorkspaceLink(
        'https://host.example.com/chat/direct/ABC?msg=M9',
        'https://host.example.com/chat/'
      )
    ).toEqual({
      roomType: 'direct',
      room: 'ABC',
      messageId: 'M9',
      threadId: undefined,
    });
  });

  it('rejects a path that is not a room', () => {
    expect(
      parseWorkspaceLink(`${WORKSPACE}/admin/users`, WORKSPACE)
    ).toHaveProperty('error');
  });

  it('refuses a link outside the path of a workspace under a sub-path', () => {
    expect(
      parseWorkspaceLink(
        'https://host.example.com/channel/general?msg=M9',
        'https://host.example.com/chat/'
      )
    ).toHaveProperty('error');
    expect(
      parseWorkspaceLink(
        'https://host.example.com/chatroom/channel/general',
        'https://host.example.com/chat'
      )
    ).toHaveProperty('error');
  });

  it('reads an omnichannel room link as a live room', () => {
    expect(parseWorkspaceLink(`${WORKSPACE}/live/abc123`, WORKSPACE)).toEqual({
      roomType: 'live',
      room: 'abc123',
      messageId: undefined,
      threadId: undefined,
    });
  });

  it.each(['100%zz', '100%'])(
    'rejects the room name %s with a lone percent sign instead of throwing',
    (room) => {
      expect(
        parseWorkspaceLink(`${WORKSPACE}/channel/${room}`, WORKSPACE)
      ).toEqual({ error: 'This is not a valid link.' });
    }
  );
});

describe('viewLinkOf', () => {
  it.each([
    [
      'keeps the thread and drops the message and the side panel',
      `${WORKSPACE}/channel/general/thread/T1?msg=M1`,
      `${WORKSPACE}/channel/general/thread/T1`,
    ],
    [
      'keeps the room of a side panel',
      `${WORKSPACE}/group/team/members-list`,
      `${WORKSPACE}/group/team`,
    ],
    ['ignores a page that is not a room', `${WORKSPACE}/home`, undefined],
    [
      'ignores another workspace',
      'https://other.example.com/channel/general',
      undefined,
    ],
    ['ignores a view with no page yet', undefined, undefined],
  ])('%s', (_, pageUrl, expected) => {
    expect(viewLinkOf(pageUrl, WORKSPACE)).toBe(expected);
  });

  it('keeps the sub-path of the workspace', () => {
    expect(
      viewLinkOf(
        'https://host.example.com/chat/direct/ABC',
        'https://host.example.com/chat/'
      )
    ).toBe('https://host.example.com/chat/direct/ABC');
  });
});
