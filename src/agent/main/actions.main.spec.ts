import type { AgentActionGroup } from '../common';
import { AGENT_ACTION_GROUPS } from '../common';
import {
  actionGroupOf,
  actionTitleOf,
  createActionTools,
  inviteToRoom,
} from './actions';
import type { JsonRpcRequest, Upstream } from './gate';
import { createGate } from './gate';

const WORKSPACE = 'https://chat.example.com';

describe('actionGroupOf', () => {
  it.each([
    ['post_chat_react', 'personal'],
    ['post_subscriptions_read_by_rid', 'personal'],
    ['post_teams_addMembers', 'membership'],
    ['post_rooms_join', 'membership'],
    ['post_rooms_createDiscussion', 'rooms'],
    ['post_chat_pinMessage', 'rooms'],
    ['post_channels_create', 'rooms'],
    // Names as open.rocket.chat listed them on 2026-12-14.
    ['post_chat_react_by_emoji_messageId', 'personal'],
    ['post_chat_starMessage', 'personal'],
    ['post_chat_unfollowMessage', 'personal'],
    ['post_rooms_favorite_by_roomId_favorite', 'personal'],
    ['post_subscriptions_unread_by_roomId', 'personal'],
    ['post_users_setStatus', 'personal'],
    ['post_dm_create_by_usernames', 'membership'],
    ['post_rooms_invite', 'membership'],
    ['post_rooms_join_by_roomName', 'membership'],
    ['post_teams_addMembers_by_teamName_members', 'membership'],
    ['post_teams_addRooms_by_teamId_rooms', 'rooms'],
    ['post_teams_update_by_teamId_data', 'rooms'],
    ['post_dm_setTopic', 'rooms'],
    ['post_livechat_something_new', 'other'],
  ])('puts %s in %s', (name, group) => {
    expect(actionGroupOf(name)).toBe(group);
  });

  // A write that the rules do not name by its whole name always asks.
  it.each([
    'post_integrations_create',
    'post_roles_addUserToRole',
    'post_settings_byId',
    'post_permissions_update',
    'post_users_generatePersonalAccessToken',
    'post_chat_react_all',
    'post_teams_update_roles',
    'post_rooms_invite_everyone_by_roomId',
    'put_chat_react',
  ])('puts %s in no group that can run by itself', (name) => {
    expect(actionGroupOf(name)).toBe('other');
    expect(AGENT_ACTION_GROUPS).not.toContain('other');
  });

  it.each([
    'get_chat_getMessage',
    'delete_chat_delete',
    'post_chat_delete',
    'post_rooms_banUser',
    'post_rooms_unmuteUser',
    'post_rooms_leave',
    'post_teams_removeMember',
    'post_rooms_changeArchivationState',
    'post_chat_sendMessage',
    'post_chat_update',
    'post_users_create',
    'post_users_resetE2EKey',
  ])('gives %s to no group', (name) => {
    expect(actionGroupOf(name)).toBeUndefined();
  });
});

describe('createGate with actions', () => {
  const core = () => {
    const calls: string[] = [];
    const upstream: Upstream = jest.fn(async (request: JsonRpcRequest) => {
      if (request.method === 'tools/list') {
        return {
          jsonrpc: '2.0' as const,
          id: request.id ?? null,
          result: {
            tools: [
              'get_chat_getMessage',
              'post_chat_react',
              'post_teams_addMembers',
              'post_rooms_banUser',
            ].map((name) => ({ name, inputSchema: { type: 'object' } })),
          },
        };
      }
      calls.push(request.params?.name as string);
      return {
        jsonrpc: '2.0' as const,
        id: request.id ?? null,
        result: { content: [{ type: 'text', text: '{"success":true}' }] },
      };
    });
    return { upstream, calls };
  };

  const setup = (groups: AgentActionGroup[]) => {
    const { upstream, calls } = core();
    let actions = groups;
    const proposed: string[] = [];
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      actions: () => actions,
      proposeAction: async ({ tool }) => {
        proposed.push(tool);
        return 'Shown on a card.';
      },
    });
    return {
      gate,
      calls,
      proposed,
      turnOff: () => {
        actions = [];
      },
    };
  };

  const listed = async (gate: ReturnType<typeof setup>['gate']) =>
    (
      (await gate.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))
        ?.result as { tools: { name: string }[] }
    ).tools.map(({ name }) => name);

  const callOf = (name: string): JsonRpcRequest => ({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name, arguments: {} },
  });

  it('lists every grouped action, runs the groups the user turned on and asks for the rest', async () => {
    const { gate, calls, proposed } = setup(['personal']);

    const names = await listed(gate);
    expect(names).toContain('post_chat_react');
    expect(names).toContain('post_teams_addMembers');
    expect(names).not.toContain('post_rooms_banUser');

    const ran = await gate.handle(callOf('post_chat_react'));
    await gate.handle(callOf('post_teams_addMembers'));
    expect(
      (ran?.result as { content: { text: string }[] }).content[0].text
    ).toBe('{"success":true}');
    expect(calls).toEqual(['post_chat_react']);
    expect(proposed).toEqual(['post_teams_addMembers']);
  });

  it('offers no action when nothing can show the user a card', async () => {
    const { upstream, calls } = core();
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      actions: () => ['personal'],
    });

    expect(await listed(gate)).not.toContain('post_chat_react');
    expect((await gate.handle(callOf('post_chat_react')))?.error).toBeDefined();
    expect(calls).toEqual([]);
  });

  it('never lists or runs an action of no group', async () => {
    const { gate, calls, proposed } = setup([
      'personal',
      'membership',
      'rooms',
    ]);

    expect(await listed(gate)).not.toContain('post_rooms_banUser');
    expect(
      (await gate.handle(callOf('post_rooms_banUser')))?.error
    ).toBeDefined();
    expect(calls).toEqual([]);
    expect(proposed).toEqual([]);
  });

  it('shows a card for an unnamed write, also when a stored value turns the rest on', async () => {
    const { gate, calls, proposed } = setup([
      'personal',
      'membership',
      'rooms',
      'other' as AgentActionGroup,
    ]);

    await gate.handle(callOf('post_integrations_create'));
    expect(calls).toEqual([]);
    expect(proposed).toEqual(['post_integrations_create']);
  });

  it('puts an action of a group that is off on a card instead of running it', async () => {
    const { upstream, calls } = core();
    const proposeAction = jest.fn(async () => 'Shown on a card.');
    const gate = createGate({
      upstream,
      workspaceUrl: WORKSPACE,
      actions: () => [],
      proposeAction,
    });

    const response = await gate.handle(callOf('post_chat_react'));

    expect(proposeAction).toHaveBeenCalledWith({
      tool: 'post_chat_react',
      args: {},
    });
    expect(
      (response?.result as { content: { text: string }[] }).content[0].text
    ).toBe('Shown on a card.');
    expect(calls).toEqual([]);
  });

  it('asks again at once when the user turns the group off', async () => {
    const { gate, calls, proposed, turnOff } = setup(['personal']);
    turnOff();

    await gate.handle(callOf('post_chat_react'));
    expect(calls).toEqual([]);
    expect(proposed).toEqual(['post_chat_react']);
  });
});

describe('actionTitleOf', () => {
  it.each([
    ['post_teams_addMembers_by_teamId_members', 'Teams: add members'],
    ['post_chat_react_by_emoji_messageId', 'Chat: react'],
    ['invite_to_room', 'Rooms: add people'],
    ['post_teams_update_all_roles', 'post_teams_update_all_roles'],
    ['post_v2_import', 'post_v2_import'],
  ])('names %s "%s"', (tool, title) => {
    expect(actionTitleOf(tool)).toBe(title);
  });
});

describe('createActionTools', () => {
  const credentials = async () =>
    ({ workspaceUrl: WORKSPACE, token: 't', userId: 'u' }) as never;

  const fetchFor = (
    type: string | null,
    members: string[] = [],
    unknown: string[] = []
  ) =>
    jest.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      const route = String(url);
      if (route.includes('.invite')) {
        // Like the workspace, the invite skips an unknown name and still answers success.
        const { usernames } = JSON.parse(String(init?.body));
        members.push(
          ...usernames.filter((user: string) => !unknown.includes(user))
        );
        return new Response(JSON.stringify({ success: true }));
      }
      if (route.includes('.members')) {
        const filter = new URL(route).searchParams.get('filter') ?? '';
        // Like the workspace, the filter also matches longer names.
        return new Response(
          JSON.stringify({
            success: true,
            members: [...members, `${filter}.other`]
              .filter((username) => username.includes(filter))
              .map((username) => ({ username })),
          })
        );
      }
      if (route.includes('subscriptions.getOne')) {
        return new Response(
          JSON.stringify({
            success: true,
            subscription: type && {
              t: type,
              name: 'product',
              fname: 'Product',
            },
          })
        );
      }
      return new Response(
        JSON.stringify({ success: true, body: JSON.parse(String(init?.body)) })
      );
    }) as unknown as jest.MockedFunction<typeof fetch>;

  const args = { roomId: 'RID', usernames: ['@ivan', 'jose'] };
  const invites = (fetchImpl: jest.MockedFunction<typeof fetch>) =>
    fetchImpl.mock.calls.filter(([url]) => String(url).includes('.invite'));

  it('puts the invite on a card and adds no one before the user approves it', async () => {
    const fetchImpl = fetchFor('p');
    const propose = jest.fn(async () => 'Shown on a card.');

    const result = (await createActionTools({
      credentials,
      actions: () => [],
      propose,
      fetchImpl,
    }).call('invite_to_room', args)) as { content: { text: string }[] };

    expect(propose).toHaveBeenCalledWith({
      tool: 'invite_to_room',
      args: { roomId: 'RID', usernames: ['ivan', 'jose'] },
    });
    expect(result.content[0].text).toBe('Shown on a card.');
    expect(invites(fetchImpl)).toEqual([]);
  });

  it('takes one username as the agent may first send it', async () => {
    const propose = jest.fn(async () => 'Shown on a card.');
    await createActionTools({
      credentials,
      actions: () => [],
      propose,
      fetchImpl: fetchFor('p'),
    }).call('invite_to_room', { roomId: 'RID', username: 'ivan' });
    expect(propose).toHaveBeenCalledWith({
      tool: 'invite_to_room',
      args: { roomId: 'RID', usernames: ['ivan'] },
    });
  });

  it('adds the people at once when the user lets it run without asking', async () => {
    const fetchImpl = fetchFor('p');
    const propose = jest.fn();

    const result = (await createActionTools({
      credentials,
      actions: () => ['membership'],
      propose,
      fetchImpl,
    }).call('invite_to_room', args)) as { content: { text: string }[] };

    expect(propose).not.toHaveBeenCalled();
    expect(invites(fetchImpl)).toHaveLength(1);
    expect(result.content[0].text).toBe('Added @ivan, @jose to Product.');
  });

  it.each([
    ['a direct message', 'd', []],
    ['a room the user is not in', null, []],
    ['a direct message when adding people runs at once', 'd', ['membership']],
  ] as const)('invites no one to %s', async (_, type, actions) => {
    const propose = jest.fn();
    const fetchImpl = fetchFor(type);
    const result = (await createActionTools({
      credentials,
      actions: () => [...actions],
      propose,
      fetchImpl,
    }).call('invite_to_room', args)) as { isError?: boolean };
    expect(result.isError).toBe(true);
    expect(propose).not.toHaveBeenCalled();
    expect(invites(fetchImpl)).toEqual([]);
  });

  it.each([
    ['c', 'channels.invite'],
    ['p', 'groups.invite'],
  ])('adds the people to a room of type %s with %s', async (type, route) => {
    const fetchImpl = fetchFor(type);

    const text = await inviteToRoom(
      await credentials(),
      { roomId: 'RID', usernames: ['ivan', 'jose'] },
      fetchImpl
    );

    const [[url, init]] = invites(fetchImpl);
    expect(String(url)).toBe(`${WORKSPACE}/api/v1/${route}`);
    expect(JSON.parse(String(init?.body))).toEqual({
      roomId: 'RID',
      usernames: ['ivan', 'jose'],
    });
    expect(text).toBe('Added @ivan, @jose to Product.');
  });

  it('invites only the people not in the room yet, and says who already was', async () => {
    const fetchImpl = fetchFor('p', ['ivan']);

    const text = await inviteToRoom(
      await credentials(),
      { roomId: 'RID', usernames: ['ivan', 'jose'] },
      fetchImpl
    );

    const [[, init]] = invites(fetchImpl);
    expect(JSON.parse(String(init?.body)).usernames).toEqual(['jose']);
    expect(text).toBe('Added @jose to Product. @ivan was already in Product.');
  });

  it('makes no invite when everyone is already in the room', async () => {
    const fetchImpl = fetchFor('c', ['ivan', 'jose']);

    const text = await inviteToRoom(
      await credentials(),
      { roomId: 'RID', usernames: ['ivan', 'jose'] },
      fetchImpl
    );

    expect(invites(fetchImpl)).toEqual([]);
    expect(text).toBe('@ivan, @jose were already in Product.');
  });

  it('says who the workspace did not add when a username is unknown', async () => {
    const fetchImpl = fetchFor('p', [], ['nobody']);

    const text = await inviteToRoom(
      await credentials(),
      { roomId: 'RID', usernames: ['ivan', 'nobody'] },
      fetchImpl
    );

    expect(text).toBe(
      'Added @ivan to Product. Could not add @nobody: check that the username exists and the account is active.'
    );
  });
});
