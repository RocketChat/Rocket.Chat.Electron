import type { AgentNotice } from './errors';
import {
  agentErrorKind,
  agentErrorText,
  isShownNotice,
  noticeRow,
} from './errors';

// What the ACP client rejects with: the adapter's code, message and `data.errorKind`.
const acpError = (code: number, message: string, data?: object) =>
  Object.assign(new Error(message), { code, data });

describe('agentErrorText', () => {
  it('shows the cause that Grok 1.0.5 put behind "Internal error"', () => {
    const outdated =
      'API error (status 426 Upgrade Required): Your Grok CLI version (1.0.5) is outdated. Please update to version 1.0.13 or later via `grok update` or the installation documentation.';
    expect(
      agentErrorText(
        acpError(-32603, 'Internal error', {
          message: outdated,
          http_status: 426,
        })
      )
    ).toBe(outdated);
  });

  it('keeps the message when the error has no cause of its own', () => {
    expect(
      agentErrorText(
        acpError(-32603, 'Internal error: Login expired', {
          errorKind: 'authentication_failed',
        })
      )
    ).toBe('Internal error: Login expired');
    expect(agentErrorText('plain')).toBe('plain');
  });
});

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
    ['tooLong', acpError(-32603, 'Internal error: Prompt is too long', {})],
    ['tooLong', acpError(-32603, 'maximum context length is 32768 tokens', {})],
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

describe('noticeRow', () => {
  // Notices that the ACP adapter 0.113.0 sends when the client can show them.
  it.each([
    [
      'workspace',
      {
        severity: 'warning',
        title: 'MCP server "rocketchat" failed to start',
        description:
          'Its tools are unavailable in this session. Run /mcp for the error.',
      },
    ],
    [
      'workspace',
      {
        severity: 'info',
        title: 'MCP server "rocketchat" needs authentication',
        description:
          'Its tools are unavailable until the server is authenticated.',
      },
    ],
    [
      'workspace',
      {
        severity: 'warning',
        title: '2 MCP servers failed to start',
        description:
          'The tools of "claude.ai Gmail" and "rocketchat" are unavailable in this session. HTTP 401',
      },
    ],
    [
      'notice',
      {
        severity: 'warning',
        title: 'MCP server "claude.ai Gmail" failed to start',
        description:
          'Its tools are unavailable in this session. Run /mcp for the error.',
      },
    ],
    ['notice', { severity: 'info', title: 'Task stopped by user' }],
    [
      'notice',
      {
        severity: 'warning',
        title: 'Claude reported a warning',
        description: 'The response was cut at the output token limit.',
      },
    ],
  ] as [string, AgentNotice][])('gives a %s row', (errorKind, notice) => {
    expect(noticeRow(notice, 'rocketchat')).toEqual({
      errorKind,
      text: notice.description
        ? `${notice.title}: ${notice.description}`
        : notice.title,
    });
  });
});

describe('isShownNotice', () => {
  it.each([
    [false, { severity: 'info', title: 'Remote Control connected' }],
    [false, { severity: 'error', title: 'Could not start Remote Control' }],
    [true, { severity: 'info', title: 'Task stopped by user' }],
    [
      true,
      { severity: 'warning', title: 'MCP server "rocketchat" failed to start' },
    ],
  ] as [boolean, AgentNotice][])('%s for %j', (shown, notice) => {
    expect(isShownNotice(notice)).toBe(shown);
  });
});
