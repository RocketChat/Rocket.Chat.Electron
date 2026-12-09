/** How a request to the workspace proves the user. */
export type WorkspaceAuth = {
  userId: string;
  token: string;
  /** The token is an OAuth access token, not a personal access token. */
  bearer?: boolean;
};

export const authHeaders = ({
  userId,
  token,
  bearer,
}: WorkspaceAuth): Record<string, string> =>
  bearer
    ? { authorization: `Bearer ${token}` }
    : { 'x-user-id': userId, 'x-auth-token': token };
