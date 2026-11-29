import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { AgentEvent } from './manager';
import { createAgentManager } from './manager';
import { openAgentStore } from './store';

// Jest cannot load the ESM-only ACP SDK, so this stand-in speaks the same
// newline-delimited JSON-RPC over the agent's real stdio.
jest.mock('@agentclientprotocol/sdk', () => {
  const method = (name: string) => name;
  const ndJsonStream = (
    writable: WritableStream<Uint8Array>,
    readable: ReadableStream<Uint8Array>
  ) => ({ writable, readable });
  const client = () => {
    const notifications = new Map<string, (message: any) => void>();
    const requests = new Map<string, (message: any) => unknown>();
    const builder = {
      onNotification: (name: string, handler: (message: any) => void) => {
        notifications.set(name, handler);
        return builder;
      },
      onRequest: (name: string, handler: (message: any) => unknown) => {
        requests.set(name, handler);
        return builder;
      },
      connect: (stream: ReturnType<typeof ndJsonStream>) => {
        const writer = stream.writable.getWriter();
        const pending = new Map<number, (message: any) => void>();
        let nextId = 0;
        let closed = false;
        const write = (message: object) =>
          writer.write(Buffer.from(`${JSON.stringify(message)}\n`));
        void (async () => {
          const decoder = new TextDecoder();
          let buffer = '';
          for await (const chunk of stream.readable as unknown as AsyncIterable<Uint8Array>) {
            buffer += decoder.decode(chunk, { stream: true });
            let end = buffer.indexOf('\n');
            while (end >= 0 && !closed) {
              const message = JSON.parse(buffer.slice(0, end));
              buffer = buffer.slice(end + 1);
              end = buffer.indexOf('\n');
              if (message.method && message.id === undefined) {
                notifications.get(message.method)?.({ params: message.params });
              } else if (message.method) {
                // A request can wait for the user, so it must not stop the reading.
                void Promise.resolve(
                  requests.get(message.method)?.({ params: message.params })
                ).then((result) =>
                  write({ jsonrpc: '2.0', id: message.id, result })
                );
              } else {
                pending.get(message.id)?.(message);
              }
            }
          }
        })().catch(() => undefined);
        return {
          agent: {
            request: (name: string, params: unknown) =>
              new Promise((resolve, reject) => {
                const id = ++nextId;
                pending.set(id, (message) =>
                  message.error
                    ? reject(new Error(message.error.message))
                    : resolve(message.result)
                );
                void write({ jsonrpc: '2.0', id, method: name, params });
              }),
            notify: async (name: string, params: unknown) =>
              write({ jsonrpc: '2.0', method: name, params }),
          },
          close: () => {
            closed = true;
          },
        };
      },
    };
    return builder;
  };
  return {
    PROTOCOL_VERSION: 1,
    ndJsonStream,
    client,
    methods: {
      agent: {
        initialize: method('initialize'),
        session: {
          new: method('session/new'),
          load: method('session/load'),
          setMode: method('session/set_mode'),
          setConfigOption: method('session/set_config_option'),
          prompt: method('session/prompt'),
          cancel: method('session/cancel'),
        },
      },
      client: {
        session: {
          update: method('session/update'),
          requestPermission: method('session/request_permission'),
        },
      },
    },
  };
});

// A fake ACP agent over stdio: logs each request and answers it like the Claude adapter.
const FAKE_AGENT = `
const fs = require('fs');
const send = (message) => process.stdout.write(JSON.stringify(message) + '\\n');
// Like the Claude adapter: each model has its own effort levels, and a model change resets the effort.
const efforts = { opus: ['low', 'high'], sonnet: ['low', 'medium'] };
const config = { model: 'opus', effort: 'high', mode: 'auto', fast: 'on' };
const select = (id, category, values) => ({
  id, name: id, category, type: 'select', currentValue: config[id],
  options: values.map((value) => ({ value, name: value.toUpperCase() })),
});
const configOptions = () => [
  select('model', 'model', Object.keys(efforts)),
  select('effort', 'thought_level', efforts[config.model]),
  select('mode', 'mode', ['default', 'auto']),
  select('fast', 'speed', ['off', 'on']),
];
require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  fs.appendFileSync(process.argv[2], JSON.stringify({ pid: process.pid, method: message.method, params: message.params }) + '\\n');
  const reply = (result) => send({ jsonrpc: '2.0', id: message.id, result });
  switch (message.method) {
    case 'initialize':
      return reply({ protocolVersion: 1, agentCapabilities: { loadSession: true } });
    case 'session/load':
      return send({ jsonrpc: '2.0', id: message.id, error: { code: -32002, message: 'Session not found' } });
    case 'session/new':
      return reply({ sessionId: 'new-session', configOptions: configOptions() });
    case 'session/set_config_option':
      config[message.params.configId] = message.params.value;
      if (message.params.configId === 'model') config.effort = efforts[config.model][0];
      return reply({ configOptions: configOptions() });
    case 'session/set_mode':
      return reply({});
    case 'session/prompt':
      send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: message.params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } } } });
      return reply({ stopReason: 'end_turn' });
  }
});
`;

const WORKSPACE = 'https://chat.example.com/';

describe('createAgentManager', () => {
  let dir: string;
  let log: string;
  let events: AgentEvent[];

  const setup = () => {
    const script = path.join(dir, 'fake-agent.js');
    writeFileSync(script, FAKE_AGENT);
    const store = openAgentStore(':memory:');
    const manager = createAgentManager({
      store,
      workingDirectory: path.join(dir, 'workspace'),
      getCredentials: async (workspaceUrl) => ({
        workspaceUrl,
        userId: 'U',
        token: 'T',
      }),
      emit: (event) => events.push(event),
      // Main-process specs run in Electron, so the fake agent runs on the Node from PATH, like npx.
      command: { command: 'node', args: [script, log] },
    });
    return { store, manager };
  };

  const requests = () =>
    readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map(
        (line) =>
          JSON.parse(line) as { pid: number; method: string; params: any }
      );

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'agent-manager-'));
    log = path.join(dir, 'requests.log');
    events = [];
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('starts a new session with the instructions when the saved one cannot load', async () => {
    const { store, manager } = setup();
    const conversation = store.createConversation({
      workspaceUrl: WORKSPACE,
      title: 'Old',
      agent: 'claude',
    });
    store.setSessionId(conversation.id, 'lost-session');

    try {
      await expect(
        manager.prompt(conversation.id, { text: 'Hello' })
      ).resolves.toBe('end_turn');

      const sent = requests();
      expect(sent.map(({ method }) => method)).toEqual([
        'initialize',
        'session/load',
        'session/new',
        'session/set_mode',
        // Fast mode, which the fake agent starts with, is turned off.
        'session/set_config_option',
        'session/prompt',
      ]);
      const prompt = JSON.stringify(sent[5].params.prompt);
      expect(prompt).toContain('You cannot send, edit, delete or react');
      expect(store.getConversation(conversation.id)?.acpSessionId).toBe(
        'new-session'
      );
    } finally {
      await manager.closeAll();
    }
  });

  it('applies the saved model before the saved effort, and offers only the shown options', async () => {
    const { store, manager } = setup();
    // Saved in this order on purpose: the effort must still follow the model.
    store.setSetting('agent.config', { effort: 'medium', model: 'sonnet' });
    const conversation = store.createConversation({
      workspaceUrl: WORKSPACE,
      title: 'Models',
      agent: 'claude',
    });
    const current = () =>
      manager
        .getConfig()
        .map(({ id, currentValue }) => `${id}=${currentValue}`);

    try {
      await manager.prompt(conversation.id, { text: 'Hello' });

      expect(
        requests()
          .filter(({ method }) => method === 'session/set_config_option')
          .map(({ params }) => `${params.configId}=${params.value}`)
      ).toEqual(['model=sonnet', 'effort=medium', 'fast=off']);
      // Fast mode is forced off and stays out of the picker.
      expect(current()).toEqual(['model=sonnet', 'effort=medium']);
      expect(store.getConversation(conversation.id)?.model).toBe('SONNET');
      expect(events).toContainEqual({
        type: 'config',
        options: manager.getConfig(),
      });

      await manager.setConfig('effort', 'low');
      expect(current()).toEqual(['model=sonnet', 'effort=low']);
      expect(store.getSetting('agent.config')).toEqual({
        effort: 'low',
        model: 'sonnet',
      });
    } finally {
      await manager.closeAll();
    }
  });

  it('stops the idle agent of another conversation when a new one starts', async () => {
    const { store, manager } = setup();
    const first = store.createConversation({
      workspaceUrl: WORKSPACE,
      title: 'First',
      agent: 'claude',
    });
    const second = store.createConversation({
      workspaceUrl: WORKSPACE,
      title: 'Second',
      agent: 'claude',
    });

    try {
      await manager.prompt(first.id, { text: 'One' });
      await manager.prompt(second.id, { text: 'Two' });

      const [firstPid, secondPid] = [
        ...new Set(requests().map(({ pid }) => pid)),
      ];
      expect(secondPid).toBeDefined();
      const isAlive = (pid: number) => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      for (let tries = 0; isAlive(firstPid) && tries < 50; tries++) {
        // eslint-disable-next-line no-await-in-loop -- waits for the killed process to exit
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(isAlive(firstPid)).toBe(false);
      expect(isAlive(secondPid)).toBe(true);
    } finally {
      await manager.closeAll();
    }
  });
});
