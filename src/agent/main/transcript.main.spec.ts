import { buildPrompt, createTranscriptBuilder } from './transcript';

describe('createTranscriptBuilder', () => {
  it('keeps text, tool calls and later text as separate rows in order', () => {
    const build = createTranscriptBuilder('t1');

    const patches = [
      build({
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'Let me look' },
      }),
      build({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Read' },
      }),
      build({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'ing.' },
      }),
      build({
        sessionUpdate: 'tool_call',
        toolCallId: 'c1',
        title: 'open_url',
        status: 'pending',
        rawInput: { url: 'https://x' },
      }),
      build({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'c1',
        status: 'completed',
      }),
      build({
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Done.' },
      }),
      build({ sessionUpdate: 'usage_update' }),
    ];

    expect(patches).toEqual([
      { kind: 'thought', ref: 't1:1', text: 'Let me look', mode: 'append' },
      { kind: 'agent', ref: 't1:2', text: 'Read', mode: 'append' },
      { kind: 'agent', ref: 't1:2', text: 'ing.', mode: 'append' },
      {
        kind: 'tool',
        ref: 'tool:c1',
        text: 'open_url',
        data: {
          status: 'pending',
          kind: undefined,
          input: '{"url":"https://x"}',
        },
        mode: 'replace',
      },
      {
        kind: 'tool',
        ref: 'tool:c1',
        text: 'open_url',
        data: {
          status: 'completed',
          kind: undefined,
          input: '{"url":"https://x"}',
        },
        mode: 'replace',
      },
      { kind: 'agent', ref: 't1:3', text: 'Done.', mode: 'append' },
      null,
    ]);
  });
});

describe('buildPrompt', () => {
  it('adds the read-only instructions on the first turn only, and the links in the text', () => {
    const first = buildPrompt(
      {
        text: 'Summarize',
        links: ['https://chat.example.com/channel/a?msg=1'],
      },
      { workspaceUrl: 'https://chat.example.com/', firstTurn: true }
    );
    const later = buildPrompt(
      { text: 'And now?' },
      { workspaceUrl: 'https://chat.example.com/', firstTurn: false }
    );

    expect(first[0]).toMatchObject({
      text: expect.stringMatching(/cannot send, edit, delete or react/),
    });
    expect(first[1]).toMatchObject({
      text: expect.stringContaining(
        '- https://chat.example.com/channel/a?msg=1'
      ),
    });
    expect(first).toHaveLength(2);
    expect(later).toEqual([{ type: 'text', text: 'And now?' }]);
  });
});
