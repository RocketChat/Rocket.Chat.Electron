import { createHash, randomBytes } from 'crypto';

/**
 * Where the workspace sends the code after consent. The desktop reads the code from the
 * redirect and never follows it, so nothing listens at this address.
 */
export const OAUTH_REDIRECT_URI =
  'http://127.0.0.1/rocket-chat-desktop/agent/oauth';

export type OAuthEndpoints = {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
};

export type OAuthClient = { clientId: string; clientSecret: string };

export type OAuthTokens = {
  accessToken: string;
  refreshToken: string;
  /** When the access token stops working, in milliseconds since the epoch. */
  expiresAt: number;
};

/** The workspace answered with an OAuth error, such as an expired refresh token. */
export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

// A workspace that does not answer must not hold up the agent, or the user who connects it.
const timeLimit = () => AbortSignal.timeout(30_000);

const base = (workspaceUrl: string) => workspaceUrl.replace(/\/?$/, '/');

const sameOrigin = (url: string, workspaceUrl: string) => {
  try {
    return new URL(url).origin === new URL(workspaceUrl).origin;
  } catch {
    return false;
  }
};

const readError = async (response: Response) => {
  const text = await response.text();
  try {
    const { error, error_description: description } = JSON.parse(text) as {
      error?: unknown;
      error_description?: unknown;
    };
    if (typeof error === 'string') {
      return new OAuthError(
        error,
        typeof description === 'string' ? description : error
      );
    }
  } catch {
    // Not an OAuth error document.
  }
  return new OAuthError(
    'http_error',
    `The workspace answered HTTP ${response.status}.`
  );
};

/**
 * The OAuth endpoints of a workspace (RFC 8414). Each one must be on the workspace's own
 * origin, because the client secret and the tokens go to them.
 */
export const discoverOAuth = async (
  workspaceUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<OAuthEndpoints> => {
  // A workspace under a path serves the document under that path or at the origin.
  const candidates = [
    new URL('.well-known/oauth-authorization-server', base(workspaceUrl)),
    new URL('/.well-known/oauth-authorization-server', workspaceUrl),
  ];
  // The second address is only a fallback, so the requests go one after the other.
  /* eslint-disable no-await-in-loop */
  for (const url of new Set(candidates.map(({ href }) => href))) {
    const response = await fetchImpl(url, {
      redirect: 'error',
      signal: timeLimit(),
    });
    if (!response.ok) continue;
    // A workspace without the document answers with its web app page, also with 200.
    const metadata = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!metadata) continue;
    const endpoints = {
      authorizationEndpoint: metadata.authorization_endpoint,
      tokenEndpoint: metadata.token_endpoint,
      registrationEndpoint: metadata.registration_endpoint,
    };
    if (
      !Object.values(endpoints).every(
        (endpoint) =>
          typeof endpoint === 'string' && sameOrigin(endpoint, workspaceUrl)
      )
    ) {
      throw new Error(
        'The workspace sent OAuth addresses that are not on the workspace, so the agent does not use them.'
      );
    }
    return endpoints as OAuthEndpoints;
  }
  /* eslint-enable no-await-in-loop */
  throw new Error(
    'This workspace does not offer OAuth for apps. The agent needs Rocket.Chat 9.0.0 or later, with MCP on.'
  );
};

/** Registers the desktop as an OAuth client of the workspace (RFC 7591). */
export const registerOAuthClient = async (
  { registrationEndpoint }: OAuthEndpoints,
  fetchImpl: typeof fetch = fetch
): Promise<OAuthClient> => {
  const response = await fetchImpl(registrationEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Rocket.Chat Desktop agent',
      redirect_uris: [OAUTH_REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'client_secret_post',
    }),
    redirect: 'error',
    signal: timeLimit(),
  });
  if (!response.ok) throw await readError(response);
  const { client_id: clientId, client_secret: clientSecret } =
    (await response.json()) as Record<string, unknown>;
  if (typeof clientId !== 'string' || typeof clientSecret !== 'string') {
    throw new Error('The workspace did not register the agent.');
  }
  return { clientId, clientSecret };
};

const base64url = (buffer: Buffer) => buffer.toString('base64url');

/** A PKCE pair (RFC 7636) and a state value for one authorization. */
export const createAuthorizationRequest = (
  { authorizationEndpoint }: OAuthEndpoints,
  { clientId }: OAuthClient
) => {
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(16));
  const url = new URL(authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', OAUTH_REDIRECT_URI);
  url.searchParams.set(
    'code_challenge',
    base64url(createHash('sha256').update(verifier).digest())
  );
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  return { url: url.href, verifier, state };
};

/** The code of the redirect, once its state matches the request. */
export const readAuthorizationCode = (redirect: URL, state: string) => {
  const error = redirect.searchParams.get('error');
  if (error) {
    throw new OAuthError(
      error,
      redirect.searchParams.get('error_description') || error
    );
  }
  const code = redirect.searchParams.get('code');
  if (!code || redirect.searchParams.get('state') !== state) {
    throw new Error('The workspace did not send a valid authorization.');
  }
  return code;
};

/**
 * Gives the consent that the user gave in the agent view: the same request as the
 * workspace's own consent form, with the login of the workspace view.
 */
export const grantConsent = async (
  endpoints: OAuthEndpoints,
  client: OAuthClient,
  loginToken: string,
  fetchImpl: typeof fetch = fetch
) => {
  const { url, verifier, state } = createAuthorizationRequest(
    endpoints,
    client
  );
  // The PKCE challenge and the state stay in the address, as the consent form posts them.
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      access_token: loginToken,
      client_id: client.clientId,
      redirect_uri: OAUTH_REDIRECT_URI,
      response_type: 'code',
      allow: 'yes',
    }).toString(),
    redirect: 'manual',
    signal: timeLimit(),
  });
  const location = response.headers.get('location');
  if (response.status < 300 || response.status >= 400 || !location) {
    throw await readError(response);
  }
  return { code: readAuthorizationCode(new URL(location), state), verifier };
};

const requestTokens = async (
  tokenEndpoint: string,
  { clientId, clientSecret }: OAuthClient,
  grant: Record<string, string>,
  fetchImpl: typeof fetch
): Promise<OAuthTokens> => {
  const response = await fetchImpl(tokenEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      ...grant,
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
    redirect: 'error',
    signal: timeLimit(),
  });
  if (!response.ok) throw await readError(response);
  const {
    access_token: accessToken,
    refresh_token: refreshToken,
    expires_in: expiresIn,
  } = (await response.json()) as Record<string, unknown>;
  if (typeof accessToken !== 'string' || typeof refreshToken !== 'string') {
    throw new Error('The workspace did not send the tokens.');
  }
  return {
    accessToken,
    refreshToken,
    // shortcut: an absent lifetime is read as one hour, the OAuth server's default.
    expiresAt:
      Date.now() + (typeof expiresIn === 'number' ? expiresIn : 3600) * 1000,
  };
};

export const exchangeAuthorizationCode = (
  { tokenEndpoint }: OAuthEndpoints,
  client: OAuthClient,
  code: string,
  verifier: string,
  fetchImpl: typeof fetch = fetch
) =>
  requestTokens(
    tokenEndpoint,
    client,
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: OAUTH_REDIRECT_URI,
      code_verifier: verifier,
    },
    fetchImpl
  );

/** New tokens for a refresh token. The workspace replaces the refresh token each time. */
export const refreshOAuthTokens = async (
  workspaceUrl: string,
  client: OAuthClient,
  refreshToken: string,
  fetchImpl: typeof fetch = fetch
) =>
  requestTokens(
    (await discoverOAuth(workspaceUrl, fetchImpl)).tokenEndpoint,
    client,
    { grant_type: 'refresh_token', refresh_token: refreshToken },
    fetchImpl
  );
