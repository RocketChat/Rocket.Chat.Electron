import type { McpServer } from '@agentclientprotocol/sdk/unstable';

import type { AgentSettings } from '../common';
import { mcpServerProblem } from '../common';

/**
 * The user's own MCP servers that a new session gets next to the workspace server. A server
 * whose saved token cannot be read is left out, so it does not fail with no token.
 */
export const userMcpServers = (
  settings: AgentSettings,
  tokenOf: (id: string) => string | undefined
): McpServer[] =>
  settings.extraMcpServers === false
    ? []
    : (settings.mcpServerList ?? []).flatMap((server) => {
        if (
          !server.enabled ||
          mcpServerProblem([], server.name, server.url) !== undefined
        )
          return [];
        const token = server.hasToken ? tokenOf(server.id) : undefined;
        if (server.hasToken && !token) return [];
        return [
          {
            type: 'http' as const,
            name: server.name,
            url: server.url,
            headers: token
              ? [{ name: 'Authorization', value: `Bearer ${token}` }]
              : [],
          },
        ];
      });
