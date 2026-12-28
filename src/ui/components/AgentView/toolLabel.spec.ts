import { formatToolDuration, toolGroupKey, toolLabel } from './toolLabel';

const workspaces = ['https://chat.example.com/'];

describe('toolLabel', () => {
  it.each([
    [
      'rocketchat: recent_messages',
      { roomId: 'GENERAL', count: 10 },
      { key: 'readMessages' },
    ],
    [
      'rocketchat: open_url',
      { url: 'https://chat.example.com/channel/general?msg=abc' },
      { key: 'open_message', values: { room: '#general' } },
    ],
    [
      'rocketchat: open_url',
      { url: 'https://chat.example.com/group/dev/thread/t1' },
      { key: 'open_thread', values: { room: '#dev' } },
    ],
    [
      'rocketchat: open_url',
      { url: 'https://elsewhere.example.com/channel/general' },
      { key: 'openLink' },
    ],
    [
      'rocketchat: get_chat_search',
      { roomId: 'r1', searchText: 'release' },
      { key: 'searchFor', values: { query: 'release' } },
    ],
    [
      'mcp__rocketchat__get_rooms_info',
      { roomName: 'general' },
      { key: 'readRoomOf', values: { room: '#general' } },
    ],
    [
      'rocketchat: get_spotlight',
      { query: 'diego' },
      { key: 'lookUp', values: { query: 'diego' } },
    ],
    [
      'rocketchat: get_chat_getThreadMessages',
      { tmid: 't1' },
      { key: 'readThread' },
    ],
    [
      'rocketchat: read_image',
      { url: 'https://chat.example.com/file-upload/F1/shot.png' },
      { key: 'readImage' },
    ],
    ['mcp__rocketchat__send_message', { text: 'Hi' }, { key: 'sendMessage' }],
    ['rocketchat_desktop__send_message', {}, { key: 'sendMessage' }],
    ['rocketchat_desktop: send_message', {}, { key: 'sendMessage' }],
    ['mcp__rocketchat_desktop__send_message', {}, { key: 'sendMessage' }],
    ['rocketchat: save_draft', { text: 'Hi' }, { key: 'saveDraft' }],
    [
      'mcp__rocketchat__propose_message',
      { text: 'Hi' },
      { key: 'proposeMessage' },
    ],
    [
      'rocketchat: get_teams_list',
      {},
      { key: 'readOther', values: { what: 'teams list' } },
    ],
    [
      'rocketchat: get_rooms_nameExists',
      { roomName: 'general' },
      { key: 'readOther', values: { what: 'rooms name exists' } },
    ],
  ])('labels %s %j', (title, input, expected) => {
    expect(toolLabel(title, JSON.stringify(input), workspaces)).toEqual(
      expected
    );
  });

  it('names a direct message link from the room that the row carries', () => {
    const url =
      'https://chat.example.com/direct/69664bc87fbb8044a00d5b46?msg=M1';

    expect(
      toolLabel(
        'rocketchat: open_url',
        JSON.stringify({ url }),
        workspaces,
        'Ann Brown, Carl Diaz'
      )
    ).toEqual({
      key: 'open_message',
      values: { room: 'Ann Brown, Carl Diaz' },
    });
    expect(
      toolLabel('rocketchat: open_url', JSON.stringify({ url }), workspaces)
    ).toEqual({ key: 'openLink' });
  });

  it('names an omnichannel room link from the result, as it names a direct message', () => {
    const url = 'https://chat.example.com/live/abc123';

    expect(
      toolLabel(
        'rocketchat: open_url',
        JSON.stringify({ url }),
        workspaces,
        'Support Queue'
      )
    ).toEqual({ key: 'open_room', values: { room: 'Support Queue' } });
    expect(
      toolLabel('rocketchat: open_url', JSON.stringify({ url }), workspaces)
    ).toEqual({ key: 'openLink' });
  });

  it('names the room that the result of a read by room ID names', () => {
    expect(
      toolLabel(
        'rocketchat: recent_messages',
        '{"roomId":"GENERAL"}',
        workspaces,
        'general'
      )
    ).toEqual({ key: 'readMessagesIn', values: { room: '#general' } });
  });

  it('keeps the plain label when the input is not JSON', () => {
    expect(
      toolLabel('rocketchat: get_chat_search', '{"searchText":"rel…', [])
    ).toEqual({ key: 'search' });
  });

  it('leaves tools outside the workspace to their own title', () => {
    expect(toolLabel('ToolSearch', '{}', workspaces)).toBeUndefined();
    expect(toolLabel('ls -la', undefined, workspaces)).toBeUndefined();
  });
});

describe('formatToolDuration', () => {
  it.each([
    [40, '0.1 sec'],
    [420, '0.4 sec'],
    [12_300, '12 sec'],
    [90_000, '1.5 min'],
  ])('formats %i ms as %s', (ms, expected) => {
    expect(formatToolDuration(ms, 'en')).toBe(expected);
  });
});

describe('toolGroupKey', () => {
  it.each([
    [['readMessagesIn', 'readRoomOf', 'readMessages'], 'readRooms'],
    [['searchFor', 'lookUp'], 'searches'],
    [['open_room', 'open_thread'], 'openLinks'],
    [['readMessagesIn', 'searchFor'], 'tools'],
    [['readThread', 'readThread'], 'tools'],
  ])('names the run %j as %s', (keys, expected) => {
    expect(toolGroupKey(keys.map((key) => ({ key })))).toBe(expected);
  });

  it('names a run with a call it cannot label as tools', () => {
    expect(toolGroupKey([{ key: 'search' }, undefined])).toBe('tools');
  });
});
