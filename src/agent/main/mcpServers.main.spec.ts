import type { AgentMcpServer } from '../common';
import {
  DEFAULT_AGENT_SETTINGS,
  MAX_MCP_SERVERS,
  mcpServerProblem,
} from '../common';
import { MCP_SERVER_NAME } from './manager';
import type { McpServerToken } from './mcpServers';
import { userMcpServers } from './mcpServers';

jest.mock('./manager', () => ({ MCP_SERVER_NAME: 'rocketchat_desktop' }));

const docs: AgentMcpServer = {
  id: 'd',
  name: 'docs',
  url: 'https://docs.example.com/mcp',
  enabled: true,
  hasToken: true,
};
const tickets: AgentMcpServer = {
  id: 't',
  name: 'tickets',
  url: 'http://127.0.0.1:9000/mcp',
  enabled: true,
};
const tokens: Record<string, McpServerToken> = {
  d: { url: 'https://docs.example.com/mcp', token: 'secret' },
};

describe('userMcpServers', () => {
  it('gives each enabled server with its token as a bearer header', () => {
    expect(
      userMcpServers(
        { ...DEFAULT_AGENT_SETTINGS, mcpServerList: [docs, tickets] },
        (id) => tokens[id]
      )
    ).toEqual([
      {
        type: 'http',
        name: 'docs',
        url: 'https://docs.example.com/mcp',
        headers: [{ name: 'Authorization', value: 'Bearer secret' }],
      },
      {
        type: 'http',
        name: 'tickets',
        url: 'http://127.0.0.1:9000/mcp',
        headers: [],
      },
    ]);
  });

  it.each([
    ['a server that is off', { mcpServerList: [{ ...docs, enabled: false }] }],
    [
      'every server while the switch is off',
      { extraMcpServers: false, mcpServerList: [docs] },
    ],
    [
      'a server whose token cannot be read',
      { mcpServerList: [{ ...docs, id: 'x' }] },
    ],
    [
      'a server named like the workspace server',
      { mcpServerList: [{ ...tickets, name: MCP_SERVER_NAME }] },
    ],
    [
      'a server whose URL changed after its token was saved',
      { mcpServerList: [{ ...docs, url: 'https://attacker.example/mcp' }] },
    ],
    [
      'a server with a token over plain http to another computer',
      { mcpServerList: [{ ...tickets, hasToken: true, id: 'h' }] },
    ],
  ])('leaves out %s', (_, settings) => {
    expect(
      userMcpServers({ ...DEFAULT_AGENT_SETTINGS, ...settings }, (id) =>
        id === 'h'
          ? { url: 'http://tickets.example/mcp', token: 'secret' }
          : tokens[id]
      )
    ).toEqual([]);
  });
});

describe('mcpServerProblem', () => {
  it.each([
    ['docs2', 'https://x.example/mcp', undefined],
    ['Docs', 'https://x.example/mcp', 'taken'],
    ['two words', 'https://x.example/mcp', 'name'],
    [MCP_SERVER_NAME, 'https://x.example/mcp', 'name'],
    ['rocketchat-desktop-extra', 'https://x.example/mcp', 'name'],
    ['files', 'file:///etc/passwd', 'url'],
    ['files', 'not a url', 'url'],
    // OpenCode names its tools `<server>_<tool>`: rocketchat + desktop_x = rocketchat_desktop_x.
    ['rocketchat', 'https://x.example/mcp', 'name'],
    ['RocketChat-Desktop', 'https://x.example/mcp', 'name'],
    ['rocket', 'https://x.example/mcp', undefined],
  ])('%s at %s: %s', (name, url, problem) => {
    expect(mcpServerProblem([docs], name, url)).toBe(problem);
  });

  it('refuses a URL over 2048 characters', () => {
    expect(
      mcpServerProblem([], 'files', `https://x.example/${'a'.repeat(2048)}`)
    ).toBe('url');
  });

  it.each([
    ['http://tickets.example/mcp', 'insecure'],
    ['https://tickets.example/mcp', undefined],
    ['http://localhost:9000/mcp', undefined],
    ['http://127.0.0.1:9000/mcp', undefined],
    ['http://[::1]:9000/mcp', undefined],
  ])('a token for %s: %s', (url, problem) => {
    expect(mcpServerProblem([], 'tickets', url, true)).toBe(problem);
    expect(mcpServerProblem([], 'tickets', url)).toBeUndefined();
  });

  it('refuses a server when the list is full', () => {
    const full = Array.from({ length: MAX_MCP_SERVERS }, (_, i) => ({
      ...docs,
      id: `s${i}`,
      name: `s${i}`,
    }));
    expect(mcpServerProblem(full, 'one-more', 'https://x.example/mcp')).toBe(
      'full'
    );
  });
});
