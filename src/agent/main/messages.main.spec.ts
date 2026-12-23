import type { AgentProposal } from '../common';
import type { DraftView } from './messages';
import {
  createMessageTools,
  messagePreviewOf,
  newMessageId,
  resolveDestination,
  roomNameOf,
  saveDraft,
  sendMessage,
} from './messages';

const credentials = {
  workspaceUrl: 'https://chat.example.com',
  userId: 'U',
  token: 'T',
  fileToken: 'F',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

type Route = (url: URL, body: unknown) => Response;

/** A workspace with the given routes; it records each call and its JSON body. */
const workspace = (routes: Record<string, Route>) => {
  const calls: { route: string; url: URL; body: unknown; init: RequestInit }[] =
    [];
  const fetchImpl = (async (url: URL, init: RequestInit) => {
    const route = url.pathname.replace('/api/v1/', '');
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ route, url, body, init });
    return routes[route]?.(url, body) ?? json({ success: false }, 404);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
};

const general = {
  rid: 'GENERAL',
  t: 'c',
  name: 'general',
  fname: 'General',
};

const view = (left = false, shown = left): DraftView & { log: string[] } => {
  const log: string[] = [];
  return {
    log,
    shows: jest.fn(() => shown),
    leaveRoom: jest.fn(async (links: string[], key: string) => {
      log.push(`leave ${links.join(' ')} ${key}`);
      return left;
    }),
    open: jest.fn(async (link: string) => {
      log.push(`open ${link}`);
    }),
  };
};

describe('newMessageId', () => {
  it('makes IDs in the form of Rocket.Chat message IDs', () => {
    expect(newMessageId()).toMatch(/^[2-9A-Za-z]{17}$/);
    expect(newMessageId()).not.toBe(newMessageId());
  });
});

describe('resolveDestination', () => {
  it('names the room as the workspace names it', async () => {
    const { fetchImpl, calls } = workspace({
      'subscriptions.getOne': () => json({ subscription: general }),
    });

    await expect(
      resolveDestination(credentials, { roomId: 'GENERAL' }, fetchImpl)
    ).resolves.toEqual({
      rid: 'GENERAL',
      room: { name: 'General', slug: 'general', type: 'c' },
    });
    expect(calls[0].init.headers).toEqual({ authorization: 'Bearer T' });
    expect(calls[0].init.redirect).toBe('error');
  });

  it('refuses a room the user is not a member of', async () => {
    const { fetchImpl } = workspace({
      'subscriptions.getOne': () => json({ subscription: null }),
    });

    await expect(
      resolveDestination(credentials, { roomId: 'OTHER' }, fetchImpl)
    ).rejects.toThrow('not a member');
  });

  it('takes the thread of a reply, and refuses a thread of another room', async () => {
    const messages: Record<string, unknown> = {
      reply: { _id: 'reply', rid: 'GENERAL', tmid: 'root', msg: 'ok' },
      root: { _id: 'root', rid: 'GENERAL', msg: 'Can we ship   4.20?' },
      elsewhere: { _id: 'elsewhere', rid: 'RANDOM', msg: 'hi' },
    };
    const { fetchImpl } = workspace({
      'subscriptions.getOne': () => json({ subscription: general }),
      'chat.getMessage': (url) =>
        json({ message: messages[url.searchParams.get('msgId') ?? ''] }),
    });

    await expect(
      resolveDestination(
        credentials,
        { roomId: 'GENERAL', threadId: 'reply' },
        fetchImpl
      )
    ).resolves.toMatchObject({ tmid: 'root', thread: 'Can we ship 4.20?' });
    await expect(
      resolveDestination(
        credentials,
        { roomId: 'GENERAL', threadId: 'elsewhere' },
        fetchImpl
      )
    ).rejects.toThrow('not in this room');
  });
});

describe('roomNameOf', () => {
  it('names a room by its title, a room the user is not in by nothing', async () => {
    const { fetchImpl } = workspace({
      'subscriptions.getOne': (url) =>
        json({
          subscription:
            url.searchParams.get('roomId') === 'GENERAL' ? general : null,
        }),
    });

    await expect(roomNameOf(credentials, 'GENERAL', fetchImpl)).resolves.toBe(
      'General'
    );
    await expect(roomNameOf(credentials, 'OTHER', fetchImpl)).resolves.toBe(
      null
    );
  });
});

describe('messagePreviewOf', () => {
  const ana = { _id: 'A', username: 'ana.b', name: 'Ana Souza' };
  const read = (message: object) => {
    const { fetchImpl, calls } = workspace({
      'chat.getMessage': () =>
        json({ message: { _id: 'M1', rid: 'GENERAL', u: ana, ...message } }),
    });
    return {
      calls,
      preview: messagePreviewOf(credentials, 'M1', fetchImpl),
    };
  };

  it("reads the message once, with the agent's login", async () => {
    const { preview, calls } = read({ msg: 'Are you\n**there**?' });
    await expect(preview).resolves.toEqual({
      author: 'Ana Souza',
      username: 'ana.b',
      text: 'Are you **there**?',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.searchParams.get('msgId')).toBe('M1');
    expect(calls[0].init.headers).toEqual({ authorization: 'Bearer T' });
  });

  it.each([
    ['a user with no name', { u: { username: 'ana.b' } }, 'ana.b'],
    ['a name of hidden marks', { u: { ...ana, name: '\u202e\n' } }, 'ana.b'],
    ['an integration', { alias: 'Build\nbot' }, 'Build bot'],
  ])('names the author of %s', async (_, message, author) => {
    const { preview } = read({ msg: 'x', ...message });
    await expect(preview).resolves.toMatchObject({ author });
  });

  it.each([
    [
      'the reply after a quote',
      {
        msg: '[ ](https://chat.example.com/channel/general?msg=Q) I agree',
        attachments: [{ text: 'quoted' }],
      },
      { text: 'I agree' },
    ],
    [
      'the description of a file',
      { msg: '', attachments: [{ title: 'a.png', description: 'The plan' }] },
      { text: 'The plan' },
    ],
    [
      'the name of a file',
      { msg: '', attachments: [{ title: 'a.png' }] },
      { text: 'a.png' },
    ],
    ['no text of an attachment that has none', { attachments: [{}] }, {}],
    [
      'no text of an encrypted message',
      { t: 'e2e', msg: 'cipher', attachments: [{ title: 'cipher' }] },
      { isEncrypted: true },
    ],
    [
      'no text of a message with encrypted content',
      { msg: 'cipher', content: { ciphertext: 'c' } },
      { isEncrypted: true },
    ],
  ])('gives %s', async (_, message, expected) => {
    await expect(read(message).preview).resolves.toEqual({
      author: 'Ana Souza',
      username: 'ana.b',
      ...expected,
    });
  });

  it.each([
    ['a removed message', { t: 'rm', msg: '' }],
    ['a system line', { t: 'uj', msg: 'ana.b' }],
    ['a message with nothing to show', { msg: '' }],
    ['a message with no author', { msg: 'x', u: undefined }],
  ])('gives nothing for %s', async (_, message) => {
    await expect(read(message).preview).resolves.toBeNull();
  });

  it('gives nothing when the workspace refuses or does not answer', async () => {
    const refused = workspace({ 'chat.getMessage': () => json({}, 403) });
    await expect(
      messagePreviewOf(credentials, 'M1', refused.fetchImpl)
    ).resolves.toBeNull();
    await expect(
      messagePreviewOf(credentials, 'M1', () =>
        Promise.reject(new Error('timeout'))
      )
    ).resolves.toBeNull();
  });
});

describe('sendMessage', () => {
  const destination = {
    rid: 'GENERAL',
    tmid: 'root',
    room: { name: 'general', slug: 'general', type: 'c' },
  };

  it('posts with the proposal message ID and links the message', async () => {
    const { fetchImpl, calls } = workspace({
      'chat.sendMessage': () => json({ success: true }),
    });

    await expect(
      sendMessage(
        credentials,
        { ...destination, messageId: 'M1', text: 'Hello' },
        fetchImpl
      )
    ).resolves.toEqual({
      link: 'https://chat.example.com/channel/general/thread/root?msg=M1',
      text: 'Hello',
    });
    expect(calls[0].body).toEqual({
      message: { _id: 'M1', rid: 'GENERAL', tmid: 'root', msg: 'Hello' },
    });
  });

  it('treats a failed answer as sent when the message is there, with the text it has', async () => {
    // The first send landed; the user edited the text before the retry, which core skips.
    const { fetchImpl } = workspace({
      'chat.sendMessage': () => json({ success: false, error: 'lost' }, 400),
      'chat.getMessage': () =>
        json({
          message: { _id: 'M1', rid: 'GENERAL', tmid: 'root', msg: 'Hello' },
        }),
    });

    await expect(
      sendMessage(
        credentials,
        { ...destination, messageId: 'M1', text: 'Hello, edited' },
        fetchImpl
      )
    ).resolves.toEqual({
      link: 'https://chat.example.com/channel/general/thread/root?msg=M1',
      text: 'Hello',
    });
  });

  it('links a discussion by its name, not by its title', async () => {
    const { fetchImpl } = workspace({
      'chat.sendMessage': () => json({ success: true }),
    });

    await expect(
      sendMessage(
        credentials,
        {
          rid: 'DISC',
          room: { name: 'Release plan', slug: 'xR4nd0m', type: 'p' },
          messageId: 'M1',
          text: 'Hello',
        },
        fetchImpl
      )
    ).resolves.toMatchObject({
      link: 'https://chat.example.com/group/xR4nd0m?msg=M1',
    });
  });

  it("gives the workspace's error when the message is not there", async () => {
    const { fetchImpl } = workspace({
      'chat.sendMessage': () =>
        json({ success: false, error: 'Not allowed [error-not-allowed]' }, 400),
    });

    await expect(
      sendMessage(
        credentials,
        { ...destination, messageId: 'M1', text: 'Hello' },
        fetchImpl
      )
    ).rejects.toThrow('Not allowed');
  });
});

describe('saveDraft', () => {
  const destination = {
    rid: 'GENERAL',
    room: { name: 'general', slug: 'general', type: 'c' },
  };
  const withDraft = (draft?: string) =>
    workspace({
      'subscriptions.getOne': () =>
        json({ subscription: { ...general, draft } }),
      'rooms.saveDraft': () => json({ success: true }),
    });

  it('leaves the open room before it reads the draft, then opens the room', async () => {
    const { fetchImpl, calls } = withDraft(undefined);
    const draftView = view(true);

    await expect(
      saveDraft(
        credentials,
        {
          ...destination,
          text: 'Hello',
          mode: 'ask',
          view: draftView,
          openAfter: false,
        },
        fetchImpl
      )
    ).resolves.toEqual({ link: 'https://chat.example.com/channel/general' });
    expect(draftView.log).toEqual([
      'leave https://chat.example.com/channel/general messagebox_GENERAL',
      'open https://chat.example.com/channel/general',
    ]);
    expect(calls.map(({ route }) => route)).toEqual([
      'subscriptions.getOne',
      'rooms.saveDraft',
    ]);
    expect(calls[1].body).toEqual({ rid: 'GENERAL', draft: 'Hello' });
  });

  it('checks both links of a direct message, by its ID and by the user name', async () => {
    const { fetchImpl } = withDraft(undefined);
    const draftView = view(true);

    await saveDraft(
      credentials,
      {
        rid: 'RID',
        room: { name: 'Bob', slug: 'bob', type: 'd' },
        text: 'Hello',
        mode: 'ask',
        view: draftView,
        openAfter: false,
      },
      fetchImpl
    );

    expect(draftView.log[0]).toBe(
      'leave https://chat.example.com/direct/RID https://chat.example.com/direct/bob messagebox_RID'
    );
  });

  it("returns the user's other draft and keeps it", async () => {
    const { fetchImpl, calls } = withDraft('my own words');

    await expect(
      saveDraft(
        credentials,
        {
          ...destination,
          text: 'Hello',
          mode: 'ask',
          view: view(),
          openAfter: true,
        },
        fetchImpl
      )
    ).resolves.toEqual({ conflict: 'my own words' });
    expect(calls.some(({ route }) => route === 'rooms.saveDraft')).toBe(false);
  });

  it('keeps both drafts, or replaces the draft, as the user chose', async () => {
    const both = withDraft('my own words');
    await saveDraft(
      credentials,
      {
        ...destination,
        tmid: 'root',
        text: 'Hello',
        mode: 'both',
        view: view(),
        openAfter: true,
      },
      both.fetchImpl
    );
    const replace = withDraft('my own words');
    await saveDraft(
      credentials,
      {
        ...destination,
        text: 'Hello',
        mode: 'replace',
        view: view(),
        openAfter: true,
      },
      replace.fetchImpl
    );

    // A thread draft is not the room draft, so the thread had none.
    expect(both.calls[1].body).toEqual({
      rid: 'GENERAL',
      draft: 'Hello',
      tmid: 'root',
    });
    expect(replace.calls[1].body).toEqual({ rid: 'GENERAL', draft: 'Hello' });
  });

  it('puts the new text under the draft of the thread when it keeps both', async () => {
    const { fetchImpl, calls } = workspace({
      'subscriptions.getOne': () =>
        json({ subscription: { ...general, threadDrafts: { root: 'mine' } } }),
      'rooms.saveDraft': () => json({ success: true }),
    });

    await saveDraft(
      credentials,
      {
        ...destination,
        tmid: 'root',
        text: 'Hello',
        mode: 'both',
        view: view(),
        openAfter: false,
      },
      fetchImpl
    );

    expect(calls[1].body).toEqual({
      rid: 'GENERAL',
      draft: 'mine\n\nHello',
      tmid: 'root',
    });
  });
});

describe('createMessageTools', () => {
  const room = () =>
    workspace({
      'subscriptions.getOne': () => json({ subscription: general }),
      'rooms.saveDraft': () => json({ success: true }),
      'chat.sendMessage': () => json({ success: true }),
    });
  const tools = (
    fetchImpl: typeof fetch,
    settings = { draft: false, send: false },
    draftView = view()
  ) => {
    const recorded: AgentProposal[] = [];
    const local = createMessageTools({
      credentials: async () => credentials,
      settings: () => settings,
      view: draftView,
      record: (_, proposal) => recorded.push(proposal),
      fetchImpl,
    });
    return { local, recorded, settings };
  };

  it('offers only the proposal while the experiments are off', () => {
    const { local } = tools(room().fetchImpl);

    expect(local.tools.map(({ name }) => name)).toEqual(['propose_message']);
  });

  it('shows a proposal and writes nothing to the workspace', async () => {
    const { fetchImpl, calls } = room();
    const { local, recorded } = tools(fetchImpl);

    const result = await local.call('propose_message', {
      roomId: 'GENERAL',
      text: '  Hello  ',
    });

    expect(JSON.stringify(result)).toContain('Nothing is sent yet');
    expect(recorded).toEqual([
      expect.objectContaining({
        status: 'proposed',
        rid: 'GENERAL',
        room: { name: 'General', slug: 'general', type: 'c' },
        text: 'Hello',
      }),
    ]);
    expect(calls.map(({ route }) => route)).toEqual(['subscriptions.getOne']);
  });

  it('refuses an empty message and a message with no room', async () => {
    const { local } = tools(room().fetchImpl);

    await expect(
      local.call('propose_message', { roomId: 'GENERAL', text: ' ' })
    ).rejects.toThrow('no text');
    await expect(
      local.call('propose_message', { text: 'Hello' })
    ).rejects.toThrow('roomId');
    await expect(
      local.call('propose_message', {
        roomId: 'GENERAL',
        person: 'skelly',
        text: 'Hello',
      })
    ).rejects.toThrow('not both');
  });

  describe('to a person', () => {
    // The user has direct messages with Douglas G. and Douglas F., not with Douglas N.
    // Their room IDs are random, as new workspaces make them.
    const people = [
      { _id: 'G', username: 'douglas.gubert', name: 'Douglas Gubert' },
      { _id: 'F', username: 'douglas.fabris', name: 'Douglas Fabris' },
      { _id: 'N', username: 'douglas.new', name: 'Douglas New' },
    ];
    const dms = [
      { rid: 'rG', t: 'd', name: 'douglas.gubert', fname: 'Douglas Gubert' },
      { rid: 'rF', t: 'd', name: 'douglas.fabris', fname: 'Douglas Fabris' },
      { rid: 'rGroup', t: 'd', name: 'douglas.new, x', fname: 'Group' },
    ];
    const directory = (routes: Record<string, Route> = {}) =>
      workspace({
        'chat.sendMessage': () => json({ success: true }),
        'users.info': (url) => {
          const user = people.find(
            ({ username }) => username === url.searchParams.get('username')
          );
          return user
            ? json({ user })
            : json({ success: false, error: 'User not found' }, 400);
        },
        'users.autocomplete': (url) => {
          const { term } = JSON.parse(url.searchParams.get('selector') ?? '{}');
          return json({
            items: people.filter(({ username, name }) =>
              `${username} ${name}`.toLowerCase().includes(term.toLowerCase())
            ),
          });
        },
        'subscriptions.get': () => json({ update: dms }),
        'subscriptions.getOne': (url) =>
          json({
            subscription:
              dms.find(({ rid }) => rid === url.searchParams.get('roomId')) ??
              null,
          }),
        ...routes,
      });
    const propose = (person: string, routes?: Record<string, Route>) => {
      const { fetchImpl, calls } = directory(routes);
      const { local, recorded } = tools(fetchImpl);
      return {
        calls,
        recorded,
        done: local.call('propose_message', { person, text: 'Hi' }),
      };
    };

    it.each([
      ['@douglas.fabris', 'rF'],
      ['douglas gubert', 'rG'],
      ['gubert', 'rG'],
    ])('writes in the direct message with %s', async (person, rid) => {
      const { done, recorded, calls } = propose(person);
      await done;
      expect(recorded[0].rid).toBe(rid);
      // Finding the person writes nothing: a new direct message needs its own approval.
      expect(calls.every(({ init }) => init.method === undefined)).toBe(true);
    });

    it('takes the person from `username` too, as agents often write it', async () => {
      const { fetchImpl } = directory();
      const { local, recorded } = tools(fetchImpl);
      await local.call('propose_message', {
        username: 'douglas.gubert',
        text: 'Hi',
      });
      expect(recorded[0].rid).toBe('rG');
    });

    it('finds a username that the search leaves out', async () => {
      const { done, recorded } = propose('douglas.fabris', {
        'users.autocomplete': () => json({ items: [] }),
      });
      await done;
      expect(recorded[0].rid).toBe('rF');
    });

    it('searches by name when the username has no direct message', async () => {
      const john = { _id: 'J', username: 'john', name: 'John' };
      const smith = { _id: 'S', username: 'jsmith', name: 'John Smith' };
      const { done, recorded } = propose('john', {
        'users.info': () => json({ user: john }),
        'users.autocomplete': () => json({ items: [smith, john] }),
        'subscriptions.get': () =>
          json({ update: [{ rid: 'rS', t: 'd', name: 'jsmith' }] }),
        'subscriptions.getOne': () =>
          json({ subscription: { rid: 'rS', t: 'd', name: 'jsmith' } }),
      });
      await done;
      expect(recorded[0].rid).toBe('rS');
    });

    it('lists the people when the name is not clear, and picks none', async () => {
      const { done, recorded } = propose('Douglas');
      await expect(done).rejects.toThrow(
        'More than one person matches "Douglas": @douglas.gubert (Douglas Gubert), @douglas.fabris (Douglas Fabris). Ask the user'
      );
      expect(recorded).toEqual([]);
    });

    it('fails, and picks no one, when the direct messages cannot be read', async () => {
      const { done, recorded } = propose('Douglas', {
        'subscriptions.get': () => json({ success: false }, 500),
      });
      await expect(done).rejects.toThrow();
      expect(recorded).toEqual([]);
    });

    it('sends and saves drafts only to an exact username', async () => {
      const { fetchImpl } = directory();
      const { local, recorded } = tools(fetchImpl, { draft: true, send: true });

      await expect(
        local.call('send_message', { person: 'gubert', text: 'Hi' })
      ).rejects.toThrow('No user has the username "gubert"');
      await local.call('send_message', {
        person: 'douglas.gubert',
        text: 'Hi',
      });
      expect(recorded.map(({ rid }) => rid)).toEqual(['rG']);
    });

    it('refuses a person with no direct messages yet, and a name nobody has', async () => {
      await expect(propose('Douglas New').done).rejects.toThrow(
        'no direct messages with anyone who matches'
      );
      await expect(propose('douglas.new').done).rejects.toThrow(
        'no direct messages with anyone who matches "douglas.new": @douglas.new'
      );
      await expect(propose('Skelly').done).rejects.toThrow(
        'No one in this workspace matches "Skelly"'
      );
    });
  });
  it('refuses to send or save a draft when its switch is off at the call', async () => {
    const { fetchImpl, calls } = room();
    const { local, settings } = tools(fetchImpl, { draft: true, send: true });
    settings.draft = false;
    settings.send = false;

    expect(
      await local.call('send_message', { roomId: 'GENERAL', text: 'Hello' })
    ).toMatchObject({ isError: true });
    expect(
      await local.call('save_draft', { roomId: 'GENERAL', text: 'Hello' })
    ).toMatchObject({ isError: true });
    expect(calls.map(({ route }) => route)).not.toContain('chat.sendMessage');
    expect(calls.map(({ route }) => route)).not.toContain('rooms.saveDraft');
  });

  it('keeps its draft out of a room the user has open, and does not move the view', async () => {
    const { fetchImpl, calls } = room();
    const draftView = view(false, true);
    const { local, recorded } = tools(
      fetchImpl,
      { draft: true, send: false },
      draftView
    );

    expect(
      await local.call('save_draft', { roomId: 'GENERAL', text: 'Later' })
    ).toMatchObject({ isError: true });
    expect(draftView.leaveRoom).not.toHaveBeenCalled();
    expect(calls.map(({ route }) => route)).not.toContain('rooms.saveDraft');
    expect(recorded).toEqual([]);
  });

  it('sends and saves drafts when they are on, and shows what it did', async () => {
    const { fetchImpl, calls } = room();
    const { local, recorded } = tools(fetchImpl, { draft: true, send: true });

    expect(local.tools.map(({ name }) => name)).toEqual([
      'propose_message',
      'save_draft',
      'send_message',
    ]);
    await local.call('save_draft', { roomId: 'GENERAL', text: 'Later' });
    await local.call('send_message', { roomId: 'GENERAL', text: 'Now' });

    expect(calls.map(({ route }) => route)).toContain('rooms.saveDraft');
    expect(calls.map(({ route }) => route)).toContain('chat.sendMessage');
    expect(recorded.map(({ status, byAgent }) => [status, byAgent])).toEqual([
      ['draft', true],
      ['sent', true],
    ]);
  });
});
