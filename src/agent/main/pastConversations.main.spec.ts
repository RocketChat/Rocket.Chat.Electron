import {
  createPastConversationTools,
  MAX_PAST_CONVERSATIONS,
} from './pastConversations';
import { openAgentStore } from './store';

const workspaceUrl = 'https://a.example.com/';

const setup = () => {
  let clock = Date.UTC(2026, 11, 1);
  const store = openAgentStore(':memory:', () => {
    clock += 1000;
    return clock;
  });
  const conversation = (title: string, text: string, userId = 'u1') => {
    const { id } = store.createConversation({
      workspaceUrl,
      userId,
      title,
      agent: 'claude',
    });
    store.putEntry({ conversationId: id, kind: 'user', text: 'hi' });
    store.putEntry({ conversationId: id, kind: 'agent', text });
    return id;
  };
  return { store, conversation };
};

const parse = (result: unknown) =>
  JSON.parse((result as { content: { text: string }[] }).content[0].text);

describe('createPastConversationTools', () => {
  it('has the tool only while the switch is on', async () => {
    const { store } = setup();
    let on = false;
    const make = () =>
      createPastConversationTools({
        store,
        workspaceUrl,
        userId: async () => 'u1',
        currentConversationId: 'none',
        isEnabled: () => on,
      });
    expect(make().tools).toEqual([]);
    on = true;
    const tools = make();
    expect(tools.tools.map(({ name }) => name)).toEqual([
      'search_past_conversations',
    ]);
    on = false;
    await expect(
      tools.call('search_past_conversations', { query: 'x' })
    ).rejects.toThrow('turned the search of past conversations off');
    store.close();
  });

  it('finds titles and messages of the other conversations of the user, newest first', async () => {
    const { store, conversation } = setup();
    const older = conversation(
      'Release plan',
      'The kiwi build failed on Friday.'
    );
    const byTitle = conversation('Kiwi rollout', 'Nothing here.');
    conversation('Other user', 'kiwi too', 'u2');
    conversation('No match', 'apples');
    const current = conversation('Now', 'kiwi again');
    const tools = createPastConversationTools({
      store,
      workspaceUrl,
      userId: async () => 'u1',
      currentConversationId: current,
      isEnabled: () => true,
    });

    const { conversations, moreMatches } = parse(
      await tools.call('search_past_conversations', { query: ' KIWI ' })
    );

    expect(moreMatches).toBeUndefined();
    expect(conversations).toEqual([
      expect.objectContaining({
        conversationId: byTitle,
        title: 'Kiwi rollout',
        snippet: 'Kiwi rollout',
      }),
      expect.objectContaining({
        conversationId: older,
        title: 'Release plan',
        snippet: 'The kiwi build failed on Friday.',
      }),
    ]);
    expect(conversations[0].date).toMatch(/^2026-12-01T00:00:\d\d\.000Z$/);
    store.close();
  });

  it('gives nothing of a conversation that the user keeps out, not even in the count', async () => {
    const { store, conversation } = setup();
    const byTitle = conversation('Kiwi salary', 'Nothing here.');
    const byText = conversation('Private', 'The kiwi is a secret.');
    for (let i = 0; i < MAX_PAST_CONVERSATIONS; i++)
      conversation(`C${i}`, 'kiwi');
    const tools = createPastConversationTools({
      store,
      workspaceUrl,
      userId: async () => 'u1',
      currentConversationId: 'none',
      isEnabled: () => true,
    });
    const search = async (query: string) =>
      parse(await tools.call('search_past_conversations', { query }));
    expect((await search('kiwi')).moreMatches).toBe(2);

    // The same open session, after the user marks them.
    store.setKeptOut(byTitle, true);
    store.setKeptOut(byText, true);
    const result = await search('kiwi');
    expect(result.moreMatches).toBeUndefined();
    expect(result.conversations).toHaveLength(MAX_PAST_CONVERSATIONS);
    expect(JSON.stringify(result)).not.toMatch(/salary|Private|secret/);
    expect(await search('salary')).toEqual({ conversations: [] });
    expect(await search('secret')).toEqual({ conversations: [] });

    store.setKeptOut(byText, false);
    expect((await search('secret')).conversations).toEqual([
      expect.objectContaining({ conversationId: byText }),
    ]);
    store.close();
  });

  it('caps the number and the size of the results', async () => {
    const { store, conversation } = setup();
    for (let i = 0; i < MAX_PAST_CONVERSATIONS + 3; i++)
      conversation(`C${i}`, `${'a'.repeat(1000)} kiwi ${'b'.repeat(1000)}`);
    const tools = createPastConversationTools({
      store,
      workspaceUrl,
      userId: async () => 'u1',
      currentConversationId: 'none',
      isEnabled: () => true,
    });

    const { conversations, moreMatches } = parse(
      await tools.call('search_past_conversations', { query: 'kiwi' })
    );

    expect(conversations).toHaveLength(MAX_PAST_CONVERSATIONS);
    expect(moreMatches).toBe(3);
    for (const { snippet } of conversations) {
      expect(snippet).toContain('kiwi');
      expect(snippet.length).toBeLessThanOrEqual(302);
    }
    await expect(
      tools.call('search_past_conversations', { query: '  ' })
    ).rejects.toThrow('Give a word');
    store.close();
  });
});
