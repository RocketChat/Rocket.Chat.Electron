import { parseWorkspaceLink } from '../../../agent/common';
import {
  absoluteWorkspacePath,
  chipForWorkspaceLink,
  chipsForAnswerLinks,
} from './workspaceLinks';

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

describe('absoluteWorkspacePath', () => {
  it.each([
    [
      '/group/release-room',
      'https://chat.example.com/',
      'https://chat.example.com/group/release-room',
    ],
    [
      '/channel/general?msg=abc',
      'https://chat.example.com/',
      'https://chat.example.com/channel/general?msg=abc',
    ],
    [
      '/direct/bob',
      'https://chat.example.com/',
      'https://chat.example.com/direct/bob',
    ],
    [
      '/channel/general/thread/abc',
      'https://chat.example.com/',
      'https://chat.example.com/channel/general/thread/abc',
    ],
    [
      '/group/team%20a',
      'https://chat.example.com/',
      'https://chat.example.com/group/team%20a',
    ],
    // A workspace under a path resolves the path under that path, not under the origin.
    [
      '/group/team',
      'https://example.org/chat',
      'https://example.org/chat/group/team',
    ],
  ])('resolves %s in the workspace %s', (target, workspace, href) => {
    expect(absoluteWorkspacePath(target, workspace)).toBe(href);
  });

  it.each([
    ['/admin', 'not a room'],
    ['/api/v1/users.info', 'an API route'],
    ['/home', 'not a room'],
    ['//evil.example.com/group/x', 'a protocol-relative target'],
    ['/\\evil.example.com/group/x', 'a backslash'],
    ['/%5Cevil.example.com/group/x', 'an encoded backslash'],
    ['/%2F%2Fevil.example.com/group/x', 'an encoded protocol-relative target'],
    ['/group/x/../../admin', 'a .. segment that leaves the room path'],
    ['/group/x/%2e%2e/admin', 'an encoded .. segment'],
    ['/group/x%2F..%2F..%2Fadmin', 'an encoded slash that adds segments'],
    ['/group/%E0', 'a malformed encoding'],
    ['group/release-room', 'a path without a leading slash'],
    [
      'https://evil.example.com/group/x',
      'an absolute URL, which the link keeps as it is',
    ],
    ['javascript:alert(1)', 'a javascript: target'],
    ['data:text/html,x', 'a data: target'],
    ['file:///etc/passwd', 'a file: target'],
  ])('resolves no link for %s (%s)', (target) => {
    expect(
      absoluteWorkspacePath(target, 'https://chat.example.com/')
    ).toBeUndefined();
  });
});
