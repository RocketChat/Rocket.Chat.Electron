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
