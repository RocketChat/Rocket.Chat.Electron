import type { AgentErrorKind } from '../common';

// The ACP error code for "authentication required".
const AUTH_REQUIRED = -32000;

// The kinds that the ACP adapter puts in `data.errorKind` when Claude fails a turn.
const KIND_BY_CLAUDE_ERROR: Record<string, AgentErrorKind> = {
  authentication_failed: 'login',
  oauth_org_not_allowed: 'login',
  model_not_found: 'model',
  rate_limit: 'rateLimit',
};

// Claude reports a lost connection as a server error, so its text decides.
const NETWORK_TEXT =
  /\b(ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ENETUNREACH)\b|fetch failed|connection (refused|error)|can't reach/i;

/** The agent's own words for a failure: behind a JSON-RPC "Internal error", Grok puts the cause in `data.message`. */
export const agentErrorText = (error: unknown): string => {
  const detail = (error as { data?: { message?: unknown } } | null)?.data
    ?.message;
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  return error instanceof Error ? error.message : String(error);
};

/** Which plain message an agent failure gets, from its ACP error code, its kind or its text. */
export const agentErrorKind = (error: unknown): AgentErrorKind => {
  const { code, data, message } = (error ?? {}) as {
    code?: unknown;
    data?: { errorKind?: unknown };
    message?: unknown;
  };
  if (code === AUTH_REQUIRED) return 'login';
  const text = `${typeof message === 'string' ? message : String(error)} ${agentErrorText(error)}`;
  const kind =
    typeof data?.errorKind === 'string'
      ? KIND_BY_CLAUDE_ERROR[data.errorKind]
      : undefined;
  if (kind) return kind;
  if (NETWORK_TEXT.test(text)) return 'network';
  if (/\brun \/login\b|not logged in|login expired/i.test(text)) return 'login';
  if (/selected model|model_not_found/i.test(text)) return 'model';
  if (/\b429\b|rate.?limit|usage limit/i.test(text)) return 'rateLimit';
  if (/working folder/i.test(text)) return 'folder';
  const details =
    typeof (data as { details?: unknown } | undefined)?.details === 'string'
      ? (data as { details: string }).details
      : '';
  if (
    /prompt is too long|context.length|context window/i.test(
      `${text} ${details}`
    )
  )
    return 'tooLong';
  return 'other';
};

/** A `notice` session update: a plain-text message from the agent adapter, not from Claude. */
export type AgentNotice = {
  severity?: string;
  title: string;
  description?: string | null;
};

/**
 * Whether the conversation shows an adapter notice. Remote Control comes from the
 * user's own Claude Code settings: its notice is not about the answer, and it holds a
 * link to the session.
 */
export const isShownNotice = ({ title }: AgentNotice): boolean =>
  !/\bRemote Control\b/i.test(title);

/**
 * Which row an adapter notice gets: `workspace` when the workspace tools named
 * `serverName` did not start, else a plain `notice`. The text keeps the adapter's words.
 */
export const noticeRow = (
  notice: AgentNotice,
  serverName: string
): { errorKind: AgentErrorKind; text: string } => {
  const text = notice.description
    ? `${notice.title}: ${notice.description}`
    : notice.title;
  return {
    errorKind:
      /\bMCP servers?\b/.test(notice.title) && text.includes(`"${serverName}"`)
        ? 'workspace'
        : 'notice',
    text,
  };
};
