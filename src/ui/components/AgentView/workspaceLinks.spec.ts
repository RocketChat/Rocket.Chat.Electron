import { parseWorkspaceLink } from '../../../agent/common';
import { chipForWorkspaceLink, chipsForAnswerLinks } from './workspaceLinks';

const WORKSPACES = ['https://chat.example.com/', 'https://example.org/chat'];

describe('chipForWorkspaceLink', () => {
  it.each([
    [
      'https://chat.example.com/channel/general',
      { kind: 'room', room: '#general' },
    ],
    [
      'https://chat.example.com/group/team%20a',
      { kind: 'room', room: '#team a' },
    ],
    [
      'https://chat.example.com/channel/general?msg=abc',
      { kind: 'message', room: '#general' },
    ],
    [
      'https://example.org/chat/channel/general/thread/abc',
      { kind: 'thread', room: '#general' },
    ],
    ['https://chat.example.com/direct/bob', { kind: 'room', room: '@bob' }],
    [
      `https://chat.example.com/direct/${'a'.repeat(17)}${'B'.repeat(17)}?msg=x`,
      { kind: 'message' },
    ],
    // A group direct message.
    [
      'https://chat.example.com/direct/69664bc87fbb8044a00d5b46?msg=x',
      { kind: 'message' },
    ],
  ])('%s', (href, chip) => {
    expect(chipForWorkspaceLink(href, WORKSPACES)).toEqual(chip);
  });

  it.each([
    [
      'https://chat.example.com/channel/general?msg=abc',
      ' Bob on the release ',
      { kind: 'message', room: '#general', label: 'Bob on the release' },
    ],
    [
      'https://chat.example.com/channel/general',
      'https://chat.example.com/channel/general',
      { kind: 'room', room: '#general' },
    ],
    ['https://chat.example.com/direct/bob', '', { kind: 'room', room: '@bob' }],
  ])('a link to %s with the text "%s" is a chip', (href, text, chip) => {
    expect(chipForWorkspaceLink(href, WORKSPACES, text)).toEqual(chip);
  });

  it.each([
    'https://example.com/channel/general',
    'https://chat.example.com/home',
    'https://chat.example.com/channel/%E0',
    'not a link',
  ])('shows no chip for %s', (href) => {
    expect(chipForWorkspaceLink(href, WORKSPACES)).toBeUndefined();
  });

  it('reads a sub-page of a room as the room, as the composer does', () => {
    expect(
      chipForWorkspaceLink(
        'https://chat.example.com/channel/general/files',
        WORKSPACES
      )
    ).toEqual({ kind: 'room', room: '#general' });
  });

  it('marks an omnichannel room link, which names no room, as the parser reads it', () => {
    const href = 'https://chat.example.com/live/abc123';
    expect(parseWorkspaceLink(href, WORKSPACES[0])).toMatchObject({
      roomType: 'live',
    });
    expect(chipForWorkspaceLink(href, WORKSPACES)).toEqual({
      kind: 'room',
      live: true,
    });
  });

  it('reads the room under the workspace with the longest path, whatever the order', () => {
    const href = 'https://example.org/chat/channel/general';
    const chip = { kind: 'room', room: '#general' };
    expect(
      chipForWorkspaceLink(href, [
        'https://example.org/',
        'https://example.org/chat',
      ])
    ).toEqual(chip);
    expect(
      chipForWorkspaceLink(href, [
        'https://example.org/chat',
        'https://example.org/',
      ])
    ).toEqual(chip);
  });

  it('gives a bare URL no chip when a named link in the answer has its target', () => {
    const general = 'https://chat.example.com/channel/general';
    expect(
      chipsForAnswerLinks(
        [
          { href: general, text: 'the general channel' },
          { href: general, text: general },
        ],
        WORKSPACES
      )
    ).toEqual([
      { kind: 'room', room: '#general', label: 'the general channel' },
      undefined,
    ]);
    expect(
      chipsForAnswerLinks(
        [
          { href: general, text: general },
          { href: general, text: 'the general channel' },
        ],
        WORKSPACES
      )
    ).toEqual([
      undefined,
      { kind: 'room', room: '#general', label: 'the general channel' },
    ]);
  });

  it('keeps the bare URL chip when no named link in the answer has its target', () => {
    const general = 'https://chat.example.com/channel/general';
    const random = 'https://chat.example.com/channel/random';
    expect(
      chipsForAnswerLinks(
        [
          { href: general, text: 'the general channel' },
          { href: random, text: random },
        ],
        WORKSPACES
      )
    ).toEqual([
      { kind: 'room', room: '#general', label: 'the general channel' },
      { kind: 'room', room: '#random' },
    ]);
  });
});
