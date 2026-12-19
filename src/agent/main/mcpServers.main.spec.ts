import type { AgentMcpServer } from '../common';
import { DEFAULT_AGENT_SETTINGS, mcpServerProblem } from '../common';
import { MCP_SERVER_NAME } from './manager';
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
const tokens: Record<string, string> = { d: 'secret' };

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
  ])('leaves out %s', (_, settings) => {
    expect(
      userMcpServers(
        { ...DEFAULT_AGENT_SETTINGS, ...settings },
        (id) => tokens[id]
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
  ])('%s at %s: %s', (name, url, problem) => {
    expect(mcpServerProblem([docs], name, url)).toBe(problem);
  });
});
