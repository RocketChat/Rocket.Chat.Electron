import { createHash } from 'crypto';

import { authHeaders } from './auth';
import {
  createAuthorizationRequest,
  discoverOAuth,
  exchangeAuthorizationCode,
  grantConsent,
  OAUTH_REDIRECT_URI,
  OAuthError,
  readAuthorizationCode,
  refreshOAuthTokens,
  registerOAuthClient,
} from './oauth';

const WORKSPACE = 'https://chat.example.com';

const metadata = (origin = WORKSPACE) => ({
  issuer: WORKSPACE,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  registration_endpoint: `${origin}/oauth/register`,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const client = { clientId: 'client-id', clientSecret: 'client-secret' };

describe('discoverOAuth', () => {
  it('reads the endpoints of the workspace', async () => {
    const fetchImpl = jest.fn(async () => json(metadata()));
    await expect(
      discoverOAuth(WORKSPACE, fetchImpl as unknown as typeof fetch)
    ).resolves.toEqual({
      authorizationEndpoint: `${WORKSPACE}/oauth/authorize`,
      tokenEndpoint: `${WORKSPACE}/oauth/token`,
      registrationEndpoint: `${WORKSPACE}/oauth/register`,
    });
  });

  it('falls back to the origin for a workspace under a path', async () => {
    const fetchImpl = jest.fn(async (url: URL | string) =>
      String(url) ===
      'https://chat.example.com/.well-known/oauth-authorization-server'
        ? json(metadata())
        : // A workspace answers an unknown path with its web app page.
          new Response('<!DOCTYPE html>', { status: 200 })
    );
    await discoverOAuth(
      `${WORKSPACE}/chat`,
      fetchImpl as unknown as typeof fetch
    );
    expect(fetchImpl.mock.calls.map(([url]) => String(url))).toEqual([
      'https://chat.example.com/chat/.well-known/oauth-authorization-server',
      'https://chat.example.com/.well-known/oauth-authorization-server',
    ]);
  });

  it('refuses endpoints on another origin, so no secret leaves the workspace', async () => {
    const fetchImpl = jest.fn(async () =>
      json(metadata('https://attacker.example'))
    );
    await expect(
      discoverOAuth(WORKSPACE, fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow(/not on the workspace/);
  });

  it('tells the user what the workspace needs when it has no OAuth', async () => {
    const fetchImpl = jest.fn(async () => new Response('', { status: 404 }));
    await expect(
      discoverOAuth(WORKSPACE, fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow(/MCP on/);
  });
});

describe('discoverOAuth without the document', () => {
  it('reads the web app page that a workspace sends instead as no OAuth', async () => {
    const fetchImpl = jest.fn(
      async () => new Response('<!DOCTYPE html>', { status: 200 })
    );
    await expect(
      discoverOAuth(WORKSPACE, fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow(/MCP on/);
  });
});

describe('registerOAuthClient', () => {
  const endpoints = {
    authorizationEndpoint: `${WORKSPACE}/oauth/authorize`,
    tokenEndpoint: `${WORKSPACE}/oauth/token`,
    registrationEndpoint: `${WORKSPACE}/oauth/register`,
  };

  it('registers with the redirect address and the code flow', async () => {
    const fetchImpl = jest.fn(async () =>
      json({ client_id: 'id', client_secret: 'secret' }, 201)
    );
    await expect(
      registerOAuthClient(endpoints, fetchImpl as unknown as typeof fetch)
    ).resolves.toEqual({ clientId: 'id', clientSecret: 'secret' });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toMatchObject({
      redirect_uris: [OAUTH_REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
  });

  it("shows the workspace's reason when registration is off", async () => {
    const fetchImpl = jest.fn(async () =>
      json(
        {
          error: 'access_denied',
          error_description: 'Dynamic Client Registration is not enabled',
        },
        403
      )
    );
    await expect(
      registerOAuthClient(endpoints, fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow('Dynamic Client Registration is not enabled');
  });
});

describe('authorization', () => {
  const endpoints = {
    authorizationEndpoint: `${WORKSPACE}/oauth/authorize`,
    tokenEndpoint: `${WORKSPACE}/oauth/token`,
    registrationEndpoint: `${WORKSPACE}/oauth/register`,
  };

  it('sends an S256 challenge of the verifier it keeps', () => {
    const { url, verifier, state } = createAuthorizationRequest(
      endpoints,
      client
    );
    const params = new URL(url).searchParams;
    expect(params.get('code_challenge')).toBe(
      createHash('sha256').update(verifier).digest('base64url')
    );
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('redirect_uri')).toBe(OAUTH_REDIRECT_URI);
    expect(params.get('state')).toBe(state);
  });

  it('takes the code only with the same state', () => {
    const redirect = new URL(`${OAUTH_REDIRECT_URI}?code=abc&state=s1`);
    expect(readAuthorizationCode(redirect, 's1')).toBe('abc');
    expect(() => readAuthorizationCode(redirect, 's2')).toThrow();
  });

  it('exchanges the code with the verifier and the client secret', async () => {
    const fetchImpl = jest.fn(async () =>
      json({ access_token: 'a', refresh_token: 'r', expires_in: 3600 })
    );
    const before = Date.now();
    const tokens = await exchangeAuthorizationCode(
      endpoints,
      client,
      'abc',
      'verifier',
      fetchImpl as unknown as typeof fetch
    );
    expect(tokens).toMatchObject({ accessToken: 'a', refreshToken: 'r' });
    expect(tokens.expiresAt).toBeGreaterThanOrEqual(before + 3600_000);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      grant_type: 'authorization_code',
      code: 'abc',
      redirect_uri: OAUTH_REDIRECT_URI,
      code_verifier: 'verifier',
      client_id: 'client-id',
      client_secret: 'client-secret',
    });
  });

  it('reports a refused refresh token as invalid_grant', async () => {
    const fetchImpl = jest.fn(async (url: URL | string) =>
      String(url).includes('.well-known')
        ? json(metadata())
        : json({ error: 'invalid_grant', error_description: 'expired' }, 400)
    );
    const refusal = refreshOAuthTokens(
      WORKSPACE,
      client,
      'old',
      fetchImpl as unknown as typeof fetch
    );
    await expect(refusal).rejects.toBeInstanceOf(OAuthError);
    await expect(refusal).rejects.toMatchObject({ code: 'invalid_grant' });
  });
});

describe('grantConsent', () => {
  const endpoints = {
    authorizationEndpoint: `${WORKSPACE}/oauth/authorize`,
    tokenEndpoint: `${WORKSPACE}/oauth/token`,
    registrationEndpoint: `${WORKSPACE}/oauth/register`,
  };

  it('posts the consent form with the login token and reads the code of the redirect', async () => {
    const fetchImpl = jest.fn(async (url: URL | string) => {
      const state = new URL(String(url)).searchParams.get('state');
      return new Response(null, {
        status: 302,
        headers: { location: `${OAUTH_REDIRECT_URI}?code=c1&state=${state}` },
      });
    });
    const { code, verifier } = await grantConsent(
      endpoints,
      client,
      'login-token',
      fetchImpl as unknown as typeof fetch
    );
    expect(code).toBe('c1');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(new URL(url).searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(verifier).digest('base64url')
    );
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual' });
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({
      access_token: 'login-token',
      client_id: 'client-id',
      redirect_uri: OAUTH_REDIRECT_URI,
      response_type: 'code',
      allow: 'yes',
    });
  });

  it('refuses a code sent with another state', async () => {
    const fetchImpl = jest.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: `${OAUTH_REDIRECT_URI}?code=c1&state=forged` },
        })
    );
    await expect(
      grantConsent(endpoints, client, 't', fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow(/valid authorization/);
  });

  it("shows the workspace's answer when it refuses the login", async () => {
    const fetchImpl = jest.fn(
      async () => new Response('Invalid token', { status: 401 })
    );
    await expect(
      grantConsent(endpoints, client, 't', fetchImpl as unknown as typeof fetch)
    ).rejects.toThrow(/HTTP 401/);
  });
});

describe('a workspace that does not answer', () => {
  const endpoints = {
    authorizationEndpoint: `${WORKSPACE}/oauth/authorize`,
    tokenEndpoint: `${WORKSPACE}/oauth/token`,
    registrationEndpoint: `${WORKSPACE}/oauth/register`,
  };

  it.each<[string, (fetchImpl: typeof fetch) => Promise<unknown>]>([
    ['discovery', (fetchImpl) => discoverOAuth(WORKSPACE, fetchImpl)],
    ['registration', (fetchImpl) => registerOAuthClient(endpoints, fetchImpl)],
    ['consent', (fetchImpl) => grantConsent(endpoints, client, 't', fetchImpl)],
    [
      'tokens',
      (fetchImpl) =>
        exchangeAuthorizationCode(endpoints, client, 'c', 'v', fetchImpl),
    ],
  ])('ends the request for %s after 30 seconds', async (_, request) => {
    const limit = new AbortController();
    const timeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(limit.signal);
    const fetchImpl = jest.fn(
      (_: unknown, init?: RequestInit) =>
        new Promise<Response>((_, reject) =>
          init?.signal?.addEventListener('abort', () =>
            reject(new Error('Timed out'))
          )
        )
    );

    try {
      const answer = request(fetchImpl as unknown as typeof fetch);
      expect(timeout).toHaveBeenCalledWith(30_000);
      limit.abort();
      await expect(answer).rejects.toThrow('Timed out');
    } finally {
      timeout.mockRestore();
    }
  });
});

describe('authHeaders', () => {
  it('sends the OAuth access token as a bearer', () => {
    expect(authHeaders({ token: 't' })).toEqual({
      authorization: 'Bearer t',
    });
  });
});
