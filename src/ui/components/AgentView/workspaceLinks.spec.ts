import { chipForWorkspaceLink } from './workspaceLinks';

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
    'https://chat.example.com/channel/general/files',
    'https://chat.example.com/live/abc',
    'https://chat.example.com/channel/%E0',
    'not a link',
  ])('shows no chip for %s', (href) => {
    expect(chipForWorkspaceLink(href, WORKSPACES)).toBeUndefined();
  });
});
