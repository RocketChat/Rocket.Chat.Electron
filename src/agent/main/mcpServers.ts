import type { McpServer } from '@agentclientprotocol/sdk/unstable';

import type { AgentSettings } from '../common';
import { mcpServerProblem } from '../common';

/** A saved token and the URL that the user saved it for. */
export type McpServerToken = { url: string; token: string };

/**
 * The user's own MCP servers that a new session gets next to the workspace server. A server
 * whose saved token cannot be read, or was saved for another URL, is left out, so its token
 * never goes to a host that the user did not give it to.
 */
export const userMcpServers = (
  settings: AgentSettings,
  tokenOf: (id: string) => McpServerToken | undefined
): McpServer[] =>
  settings.extraMcpServers === false
    ? []
    : (settings.mcpServerList ?? []).flatMap((server) => {
        if (
          !server.enabled ||
          mcpServerProblem([], server.name, server.url, server.hasToken) !==
            undefined
        )
          return [];
        const saved = server.hasToken ? tokenOf(server.id) : undefined;
        if (server.hasToken && (!saved?.token || saved.url !== server.url))
          return [];
        return [
          {
            type: 'http' as const,
            name: server.name,
            url: server.url,
            headers: saved
              ? [{ name: 'Authorization', value: `Bearer ${saved.token}` }]
              : [],
          },
        ];
      });
