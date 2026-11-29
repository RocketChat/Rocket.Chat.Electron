import { agentErrorKind } from './errors';

// What the ACP client rejects with: the adapter's code, message and `data.errorKind`.
const acpError = (code: number, message: string, data?: object) =>
  Object.assign(new Error(message), { code, data });

describe('agentErrorKind', () => {
  // Raw samples from real Claude Code 2.x turns and the ACP adapter 0.113.0.
  it.each([
    ['login', acpError(-32000, 'Authentication required')],
    ['login', new Error('Login expired · Run /login to sign in again')],
    [
      'model',
      acpError(
        -32603,
        "Internal error: There's an issue with the selected model (claude-nonexistent-9). It may not exist or you may not have access to it. Run --model to pick a different model.",
        { errorKind: 'model_not_found' }
      ),
    ],
    [
      'network',
      acpError(
        -32603,
        'Internal error: API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)',
        { errorKind: 'server_error' }
      ),
    ],
    [
      'network',
      acpError(
        -32603,
        "Internal error: API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)",
        { errorKind: 'server_error' }
      ),
    ],
    [
      'rateLimit',
      acpError(
        -32603,
        'Internal error: API Error: Request rejected (429) · All accounts reached configured quota threshold (reset after 3h 4m 39s)',
        { errorKind: 'rate_limit' }
      ),
    ],
    [
      'other',
      acpError(-32603, 'Internal error: API Error: 500 Internal server error', {
        errorKind: 'server_error',
      }),
    ],
    [
      'folder',
      new Error(
        'The agent\'s working folder "/missing" is not a folder on this computer. Change it in Settings > Agent.'
      ),
    ],
    ['other', new Error('This agent cannot read images.')],
  ])('maps a %s sample', (kind, error) => {
    expect(agentErrorKind(error)).toBe(kind);
  });

  it('reads the text of a stderr line', () => {
    expect(
      agentErrorKind('Error: getaddrinfo ENOTFOUND api.anthropic.com')
    ).toBe('network');
  });
});
