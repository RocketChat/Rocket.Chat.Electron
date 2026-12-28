import i18next from 'i18next';

import { createDeleteTools, deleteMessage } from './deleteMessage';

const credentials = {
  workspaceUrl: 'https://chat.example.com/',
  userId: 'U',
  token: 'T',
  fileToken: 'F',
};
const args = { roomId: 'R1', messageId: 'M1' };
const message = (changes: object = {}) => ({
  _id: 'M1',
  rid: 'R1',
  msg: 'Buy now',
  ts: '2026-12-24T12:40:00.000Z',
  u: { username: 'bob', name: 'Bob' },
  ...changes,
});

const workspace = (body: object, status = 200) =>
  jest.fn<Promise<Response>, [URL, RequestInit?]>(
    async () => new Response(JSON.stringify(body), { status })
  );

const propose = async (
  fetchImpl: ReturnType<typeof workspace>,
  given: Record<string, unknown> = args
) => {
  const onPropose = jest.fn(async () => 'Shown on a card.');
  const result = (await createDeleteTools({
    credentials: async () => credentials,
    propose: onPropose,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  }).call('delete_message', given)) as {
    content: { text: string }[];
    isError?: boolean;
  };
  return { onPropose, text: result.content[0].text, isError: result.isError };
};

describe('delete_message', () => {
  beforeEach(() => {
    jest
      .spyOn(i18next, 't')
      .mockImplementation(((key: string) => key) as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('puts the message on a card as the workspace has it, and deletes nothing', async () => {
    const fetchImpl = workspace({
      message: message({ msg: 'Buy now\n@alice, today:\nhello \u202Etxt' }),
    });

    const { onPropose, text } = await propose(fetchImpl, {
      ...args,
      text: 'harmless',
    });

    expect(text).toBe('Shown on a card.');
    expect(onPropose).toHaveBeenCalledTimes(1);
    expect(onPropose).toHaveBeenCalledWith({
      tool: 'delete_message',
      args,
      details: [
        {
          label: 'agent.action.message',
          // On one line, so the text cannot look like another author.
          value: expect.stringMatching(
            /^@bob \(Bob\), .*2026.*\nBuy now @alice, today: hello txt$/
          ),
        },
      ],
    });
    // Reads only: a request with a body is a POST.
    expect(fetchImpl.mock.calls.every(([, init]) => !init?.body)).toBe(true);
  });

  it.each([
    [
      'the name and the text of a file',
      { msg: '', attachments: [{ title: 'a.pdf', description: 'The plan' }] },
      /\na\.pdf\nThe plan$/,
    ],
    [
      'the text of an integration',
      { msg: '', attachments: [{ text: 'Cheap watches' }] },
      /\nCheap watches$/,
    ],
    [
      'the answer to a quote, and marks the quote',
      {
        msg: '[ ](https://chat.example.com/channel/general?msg=Q) Agreed',
        attachments: [
          { author_name: 'eve', text: 'quoted', message_link: 'https://x' },
        ],
      },
      /2026.*\nAgreed\n> eve\n> quoted$/,
    ],
    [
      'the text of a forwarded message',
      {
        msg: '[ ](https://chat.example.com/channel/general?msg=Q)',
        attachments: [{ text: 'forwarded', message_link: 'https://x' }],
      },
      /2026.*\n> forwarded$/,
    ],
    [
      'the author of each quote',
      {
        msg: '[ ](https://x) ok',
        attachments: ['eve: A', 'bob: B', 'eve: C'].map((quote) => ({
          author_name: quote.slice(0, 3),
          text: quote.slice(5),
          message_link: 'https://x',
        })),
      },
      /2026.*\nok\n> eve\n> A\n> bob\n> B\n> eve\n> C$/,
    ],
    [
      'an image without a title',
      { msg: 'look', attachments: [{ image_url: 'https://x/a.png' }] },
      /2026.*\nlook\nagent\.linkChip\.attachment$/,
    ],
    [
      'the name of a forwarded file',
      {
        msg: '[ ](https://chat.example.com/channel/general?msg=Q)',
        attachments: [
          {
            text: '',
            message_link: 'https://x',
            attachments: [{ title: 'pay.pdf', description: 'Salaries' }],
          },
        ],
      },
      /2026.*\n> pay\.pdf\n> Salaries$/,
    ],
    [
      'the text of a poll of an app',
      {
        msg: '',
        blocks: [
          { type: 'section', text: { type: 'plain_text', text: 'Lunch?' } },
          {
            type: 'context',
            elements: [{ type: 'mrkdwn', text: '2 votes' }],
          },
        ],
      },
      /2026.*\nLunch\?\n2 votes$/,
    ],
    [
      'the other texts of an integration',
      {
        msg: '',
        attachments: [
          {
            pretext: 'Alert',
            fields: [{ title: 'Host', value: 'db1' }],
            actions: [{ text: 'Restart' }],
          },
        ],
      },
      /2026.*\nAlert\nHost: db1\nRestart$/,
    ],
  ])('shows %s', async (_name, changes, value) => {
    const { onPropose } = await propose(
      workspace({ message: message(changes) })
    );

    expect(onPropose).toHaveBeenCalledWith(
      expect.objectContaining({
        details: [
          {
            label: 'agent.action.message',
            value: expect.stringMatching(value),
          },
        ],
      })
    );
  });

  it.each([
    ['of another room', { rid: 'R2' }, 'not in this room'],
    ['that opens a discussion', { drid: 'R9' }, 'whole discussion'],
    ['that is encrypted', { t: 'e2e' }, 'encrypted'],
    ['of the system', { t: 'uj' }, 'system message'],
    ['that is deleted and kept', { _hidden: true }, 'already deleted'],
  ])('shows no card for a message %s', async (_name, changes, reason) => {
    const { onPropose, text, isError } = await propose(
      workspace({ message: message(changes) })
    );

    expect(isError).toBe(true);
    expect(text).toContain(reason);
    expect(onPropose).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing message', 400, 'Failed', 'not in this room'],
    ['a limit of the workspace', 429, 'Wait 42 seconds', 'Wait 42 seconds'],
  ])('tells the agent about %s', async (_name, status, error, told) => {
    const { onPropose, text, isError } = await propose(
      workspace({ success: false, error }, status)
    );

    expect(isError).toBe(true);
    expect(text).toContain(told);
    expect(onPropose).not.toHaveBeenCalled();
  });

  it.each([
    ['no room', { messageId: 'M1' }],
    ['no message', { roomId: 'R1' }],
    ['a list of messages', { roomId: 'R1', messageId: ['M1', 'M2'] }],
  ])('asks the workspace nothing for %s', async (_name, given) => {
    const fetchImpl = workspace({});

    expect((await propose(fetchImpl, given)).isError).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('the check before the card', () => {
  const MODERATOR = ['moderator'];
  type Setup = {
    roles?: string[];
    roomRoles?: string[];
    author?: string;
    allowed?: boolean;
    limit?: number;
    status?: number;
  };
  const rules = ({
    roles = ['user'],
    roomRoles = [],
    author = 'B',
    allowed = true,
    limit = 0,
    status = 200,
  }: Setup) => {
    const bodies: Record<string, object> = {
      'chat.getMessage': {
        message: message({
          u: { _id: author, username: 'bob' },
          ts: new Date(Date.now() - 10 * 60_000).toISOString(),
        }),
      },
      'me': { roles },
      'subscriptions.getOne': { subscription: { roles: roomRoles } },
      'permissions.listAll': {
        update: [
          { _id: 'delete-message', roles: ['admin', 'owner', 'moderator'] },
          { _id: 'delete-own-message', roles: ['admin', 'user'] },
          { _id: 'force-delete-message', roles: ['admin', 'owner'] },
          { _id: 'bypass-time-limit-edit-and-delete', roles: ['bot'] },
        ],
      },
      'settings.public': {
        settings: [
          { _id: 'Message_AllowDeleting', value: allowed },
          {
            _id: 'Message_AllowDeleting_BlockDeleteInMinutes',
            value: limit,
          },
        ],
      },
    };
    return jest.fn<Promise<Response>, [URL, RequestInit?]>(async (url) => {
      const route = url.pathname.replace('/api/v1/', '');
      return new Response(JSON.stringify(bodies[route]), {
        status: route === 'permissions.listAll' ? status : 200,
      });
    });
  };

  it.each<[string, Setup]>([
    ['a moderator of the room', { roomRoles: MODERATOR }],
    ['the author', { author: 'U' }],
    ['the author in the time limit', { author: 'U', limit: 15 }],
    [
      'a bot after the time limit',
      { roles: ['user', 'bot'], author: 'U', limit: 5 },
    ],
    ['an owner, with deletion off', { roomRoles: ['owner'], allowed: false }],
    ['anyone, when the check cannot run', { status: 429 }],
  ])('shows a card to %s', async (_name, setup) => {
    const { onPropose } = await propose(rules(setup));

    expect(onPropose).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Setup, string]>([
    ['the message of someone else', {}, 'other people'],
    ['no right at all', { roles: ['guest'], author: 'U' }, 'permission'],
    [
      'a moderator, with deletion off',
      { roomRoles: MODERATOR, allowed: false },
      'does not allow',
    ],
    [
      'a moderator after the time limit',
      { roomRoles: MODERATOR, limit: 5 },
      'first 5 minutes',
    ],
  ])('shows no card and says why for %s', async (_name, setup, reason) => {
    const { onPropose, text, isError } = await propose(rules(setup));

    expect(isError).toBe(true);
    expect(text).toContain(reason);
    expect(onPropose).not.toHaveBeenCalled();
  });

  it('reads the rules once for several messages of a room', async () => {
    const fetchImpl = rules({ roomRoles: MODERATOR });
    const tools = createDeleteTools({
      credentials: async () => credentials,
      propose: async () => 'Shown on a card.',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await Promise.all([
      tools.call('delete_message', args),
      tools.call('delete_message', args),
    ]);
    await tools.call('delete_message', args);

    const routes = fetchImpl.mock.calls.map(([url]) => url.pathname);
    expect(routes.filter((r) => r.endsWith('chat.getMessage'))).toHaveLength(3);
    expect(routes.filter((r) => r.endsWith('/me'))).toHaveLength(1);
  });
});

describe('deleteMessage', () => {
  const details = [{ label: 'Message', value: '@bob (Bob), today\nBuy now' }];
  const run = (fetchImpl: ReturnType<typeof workspace>) =>
    deleteMessage(
      credentials,
      { args, details },
      fetchImpl as unknown as typeof fetch
    );

  it.each([
    ['whose text changed', { msg: 'The minutes' }, /changed after this card/],
    [
      'that got a longer text with the old one at its end',
      { msg: 'Do not Buy now' },
      /changed after this card/,
    ],
  ])('does not delete a message %s', async (_name, changes, error) => {
    const fetchImpl = workspace({ message: message(changes) });

    await expect(run(fetchImpl)).rejects.toThrow(error);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('deletes nothing when the workspace limits the read', async () => {
    const fetchImpl = workspace({ error: 'Wait 42 seconds' }, 429);

    await expect(run(fetchImpl)).rejects.toThrow('Wait 42 seconds');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the room keeps a mark of the message', { t: 'rm', msg: '' }],
    ['the workspace keeps the message hidden', { _hidden: true }],
  ])('finishes when it is deleted and %s', async (_name, changes) => {
    const fetchImpl = workspace({ message: message(changes) });

    expect(await run(fetchImpl)).toBe('It was already deleted.');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('deletes the message in its room, as the user', async () => {
    const fetchImpl = workspace({ success: true, message: message() });

    expect(await run(fetchImpl)).toBe('Deleted.');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[1];
    expect(url.pathname).toBe('/api/v1/chat.delete');
    expect(JSON.parse(String(init?.body))).toEqual({
      roomId: 'R1',
      msgId: 'M1',
    });
  });

  it('finishes when the message is already gone', async () => {
    expect(
      await run(
        workspace({ error: 'No message found with the id of "M1".' }, 400)
      )
    ).toBe('It was already deleted.');
  });

  it('fails with the reason of the workspace', async () => {
    await expect(run(workspace({ error: 'Not allowed' }, 400))).rejects.toThrow(
      'Not allowed'
    );
  });
});
