/** How a request to the workspace proves the user: an OAuth access token of that user. */
export type WorkspaceAuth = {
  userId: string;
  token: string;
};

export const authHeaders = ({
  token,
}: Pick<WorkspaceAuth, 'token'>): Record<string, string> => ({
  authorization: `Bearer ${token}`,
});

/** The workspace view's own login, which the REST API takes only in these headers, never as a bearer. */
export const loginHeaders = ({
  userId,
  token,
}: WorkspaceAuth): Record<string, string> => ({
  'x-user-id': userId,
  'x-auth-token': token,
});

/**
 * Calls a REST route of the workspace with the OAuth token: a GET, or a POST with a JSON
 * body. An error carries the workspace's own message, its `errorType` and the HTTP `status`.
 */
export const restJson = async <T>(
  {
    workspaceUrl,
    token,
  }: Pick<WorkspaceAuth, 'token'> & { workspaceUrl: string },
  route: string,
  { query, body }: { query?: Record<string, string>; body?: unknown },
  fetchImpl: typeof fetch = fetch
): Promise<T> => {
  const url = new URL(`api/v1/${route}`, workspaceUrl.replace(/\/?$/, '/'));
  for (const [key, value] of Object.entries(query ?? {})) {
    url.searchParams.set(key, value);
  }
  // A redirect could carry the token to another host, so none is followed.
  const response = await fetchImpl(url, {
    ...(body !== undefined && { method: 'POST' }),
    headers: {
      ...authHeaders({ token }),
      ...(body !== undefined && { 'content-type': 'application/json' }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    redirect: 'error',
  });
  const json = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    errorType?: string;
  };
  if (!response.ok) {
    const error: Error & { errorType?: string; status?: number } = new Error(
      json.error ?? `${route} answered ${response.status}`
    );
    error.errorType = json.errorType;
    error.status = response.status;
    throw error;
  }
  return json;
};
