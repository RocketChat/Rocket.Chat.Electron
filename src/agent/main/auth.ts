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
