import type { WorkspaceCredentials } from './manager';
import { roomInstructionsOf, setRoomInstructions } from './roomInstructions';

const WORKSPACE = 'https://chat.example.com/';

const credentials = (userId = 'u1', workspaceUrl = WORKSPACE) =>
  ({ userId, workspaceUrl, token: 't' }) as WorkspaceCredentials;

const setup = () => {
  const rows = new Map<string, string>();
  const store = {
    getSetting: <T>(key: string) =>
      rows.has(key) ? (JSON.parse(rows.get(key) as string) as T) : null,
    setSetting: (key: string, value: unknown) => {
      rows.set(key, JSON.stringify(value));
    },
  };
  // The rooms of the workspace, name by ID.
  const rooms = new Map([
    ['GENERAL', 'general'],
    ['r2', 'support'],
  ]);
  const fetchImpl = jest.fn(async (input: unknown) => {
    const { searchParams } = new URL(String(input));
    const id = [...rooms].find(
      ([roomId, name]) =>
        name === searchParams.get('roomName') ||
        roomId === searchParams.get('roomId')
    )?.[0];
    return id
      ? Response.json({ room: { _id: id } })
      : Response.json({ error: 'not found' }, { status: 400 });
  });
  const request = fetchImpl as unknown as typeof fetch;
  return {
    rooms,
    fetchImpl,
    get: (path: string, user = credentials()) =>
      roomInstructionsOf(
        store,
        user,
        new URL(path, user.workspaceUrl).href,
        request
      ),
    set: (path: string, text: string, user = credentials()) =>
      setRoomInstructions(
        store,
        user,
        new URL(path, user.workspaceUrl).href,
        text,
        request
      ),
  };
};

describe('default instructions of a room', () => {
  it('belong to one user, one workspace and one room, and also to its threads', async () => {
    const { get, set } = setup();
    await expect(set('channel/general', ' Be short. ')).resolves.toBe(
      'Be short.'
    );
    await set('channel/support', 'Name the ticket.');

    await expect(get('channel/general')).resolves.toBe('Be short.');
    await expect(get('channel/general/thread/m1')).resolves.toBe('Be short.');
    await expect(get('channel/support')).resolves.toBe('Name the ticket.');
    await expect(get('direct/d1')).resolves.toBeNull();
    await expect(get('channel/general', credentials('u2'))).resolves.toBeNull();
    await expect(
      get('channel/general', credentials('u1', 'https://other.example.com/'))
    ).resolves.toBeNull();
  });

  it('follow the room to its new name, and do not go to another room that takes the old one', async () => {
    const { rooms, get, set } = setup();
    await set('channel/support', 'Name the ticket.');
    rooms.set('r2', 'helpdesk');
    rooms.set('r3', 'support');

    await expect(get('channel/helpdesk')).resolves.toBe('Name the ticket.');
    await expect(get('channel/support')).resolves.toBeNull();
  });

  it('are the same for a link with the name and a link with the ID', async () => {
    const { get, set } = setup();
    await set('channel/GENERAL', 'Be short.');
    await expect(get('channel/general')).resolves.toBe('Be short.');
  });

  it.each([400, 403])(
    'are none for a room that the user cannot open, which answers %i',
    async (status) => {
      const { get, set, fetchImpl } = setup();
      await set('channel/general', 'Be short.');
      fetchImpl.mockImplementation(async () =>
        Response.json({ error: 'not allowed' }, { status })
      );
      await expect(get('group/secret')).resolves.toBeNull();
      fetchImpl.mockImplementation(async () =>
        Response.json({ error: 'down' }, { status: 502 })
      );
      await expect(get('group/secret')).rejects.toThrow('down');
    }
  );

  it('go away with an empty text', async () => {
    const { get, set } = setup();
    await set('direct/d1', 'Be short.');
    await expect(set('direct/d1', ' ')).resolves.toBeNull();
    await expect(get('direct/d1')).resolves.toBeNull();
  });

  it('ask the workspace nothing while the user has none', async () => {
    const { get, fetchImpl } = setup();
    await expect(get('channel/general')).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('are not saved for an unknown room or a page of another workspace', async () => {
    const { set } = setup();
    await expect(set('channel/none', 'x')).rejects.toThrow('not in');
    await expect(
      set('https://evil.example/channel/general', 'x')
    ).rejects.toThrow('not from');
  });

  it('do not hide a workspace that does not answer', async () => {
    const { get, set, fetchImpl } = setup();
    await set('channel/general', 'Be short.');
    fetchImpl.mockResolvedValueOnce(Response.json({}, { status: 429 }));
    await expect(get('channel/general')).rejects.toThrow('429');
  });
});
