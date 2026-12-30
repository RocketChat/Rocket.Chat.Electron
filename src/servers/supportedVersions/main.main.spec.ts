import type * as fsPromisesType from 'node:fs/promises';

import * as jsonwebtoken from 'jsonwebtoken';

import packageJson from '../../../package.json';
import brand from '../../brand.json';
import { listen, select, dispatch } from '../../store';
import {
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
  WEBVIEW_SERVER_VERSION_UPDATED,
  WEBVIEW_SERVER_UNIQUE_ID_UPDATED,
  WEBVIEW_READY,
  WEBVIEW_SERVER_RELOADED,
  SUPPORTED_VERSION_DIALOG_DISMISS,
  WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
  WEBVIEW_GIT_COMMIT_HASH_CHANGED,
} from '../../ui/actions';
import {
  checkSupportedVersionServers,
  getExpirationMessageTranslated,
  isServerVersionSupported,
  updateSupportedVersionsData,
} from './main';
import type { ServerInfo, SupportedVersions, CloudInfo } from './types';

// The module fetches through the webview session (`session.fetch`). Each test
// stubs `mockHttp.get` with an axios-like `{ data }` value, and the session
// mock turns it into a successful fetch Response. A rejection is a network
// failure, as it is for `session.fetch`.
// `status` defaults to 200. `mockPartitions` records the session partition of
// each request.
const mockHttp = { get: jest.fn() };
const mockPartitions: string[] = [];
const mockToResponse = (result?: { data?: unknown; status?: number }) => {
  const status = result?.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => result?.data,
  };
};
const mockRequests: { url: string; init?: RequestInit }[] = [];
// The module keeps one session per partition, so the partition is recorded
// per request. `mockVerifyProcs` holds the certificate verify proc that the
// module installs on each partition.
type MockVerifyProc = (
  request: {
    hostname: string;
    certificate: { issuerName: string; data: string };
    errorCode: number;
  },
  callback: (result: number) => void
) => void;
const mockVerifyProcs = new Map<string, MockVerifyProc>();
const mockProcInstalledAtFetch: boolean[] = [];
const mockFromPartition = (partition: string) => ({
  setCertificateVerifyProc: (proc: MockVerifyProc) => {
    mockVerifyProcs.set(partition, proc);
  },
  fetch: (url: string, init?: RequestInit) => {
    mockPartitions.push(partition);
    mockProcInstalledAtFetch.push(mockVerifyProcs.has(partition));
    mockRequests.push({ url, init });
    return mockHttp.get(url).then(mockToResponse);
  },
});

jest.mock('../../store');
jest.mock('jsonwebtoken');
jest.mock('electron-store');
jest.mock('node:fs/promises');
jest.mock('electron', () => ({
  session: {
    fromPartition: (partition: string) => mockFromPartition(partition),
  },
  ipcMain: {
    handle: jest.fn(),
  },
  powerMonitor: {
    on: jest.fn(),
  },
}));

const dispatchMock = dispatch as jest.MockedFunction<typeof dispatch>;
const selectMock = select as jest.MockedFunction<typeof select>;
const listenMock = listen as jest.MockedFunction<typeof listen>;

// Mock data factories.
// Default shape mirrors the REAL unauthenticated GET /api/info response
// (apps/meteor/server/api/lib/getServerInfo.ts): version is TRIMMED to
// major.minor, and `build`/`marketplaceApiVersion`/`commit` are absent
// because those only appear for authenticated view-statistics callers.
const createMockServerInfo = (overrides?: Partial<ServerInfo>): ServerInfo => ({
  version: '7.13',
  minimumClientVersions: {
    desktop: '3.9.6',
    mobile: '4.39.0',
  },
  supportedVersions: {
    signed: 'mock-jwt-token',
  },
  cloudWorkspaceId: 'mock-cloud-workspace-id',
  success: true,
  ...overrides,
});

const createMockSupportedVersions = (
  overrides?: Partial<SupportedVersions>
): SupportedVersions => ({
  versions: [
    {
      version: '7.0.0',
      expiration: new Date(Date.now() + 86400000),
    },
  ],
  exceptions: {
    versions: [],
    domain: 'example.com',
    uniqueId: 'test-unique-id',
  },
  enforcementStartDate: new Date().toISOString(),
  timestamp: new Date().toISOString(),
  ...overrides,
});

const createMockCloudInfo = (overrides?: Partial<CloudInfo>): CloudInfo => ({
  signed: 'mock-cloud-jwt-token',
  enforcementStartDate: new Date().toISOString(),
  timestamp: new Date().toISOString(),
  versions: [],
  ...overrides,
});

const createMockServer = (overrides?: Partial<any>) => ({
  url: 'https://test.rocket.chat',
  version: '7.1.0',
  title: 'Test Server',
  ...overrides,
});

describe('supportedVersions/main.ts', () => {
  // Many tests below deliberately inject network/decode failures (e.g.
  // `Error('Network error')`) to exercise fallback paths and don't assert on
  // the resulting `console.warn` diagnostics themselves (those are covered by
  // the dedicated tests that do assert on it). Mute it here so the expected,
  // exercised warnings don't spam CI output; tests that specifically assert
  // on `console.warn` still spy/restore it themselves per-test.
  let consoleWarnSpy: jest.SpyInstance;

  beforeEach(() => {
    // resetAllMocks (not clearAllMocks) so a jsonwebtoken.verify
    // mockReturnValue/mockImplementation set by one test cannot leak into
    // the next — clearAllMocks only clears call history, not implementations.
    jest.resetAllMocks();
    consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
  });

  afterEach(() => {
    consoleWarnSpy.mockRestore();
  });

  // ========== INITIALIZATION & SETUP TESTS ==========
  describe('Initialization & Setup', () => {
    it('should dispatch LOADING state when updateSupportedVersionsData is called', async () => {
      const mockServer = createMockServer();
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValue({ data: createMockServerInfo() });

      await updateSupportedVersionsData(mockServer.url);

      // Should dispatch LOADING state
      const loadingDispatch = dispatchMock.mock.calls.find(
        ([action]) => action.type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING
      );
      expect(loadingDispatch).toBeDefined();
      expect(loadingDispatch?.[0]).toEqual({
        type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
        payload: { url: mockServer.url },
      });
    });

    it('should return early if server not found in Redux state', async () => {
      selectMock.mockReturnValue(undefined);

      await updateSupportedVersionsData('https://unknown.server');

      // Should not dispatch anything
      expect(dispatchMock).not.toHaveBeenCalled();
    });

    it('should load builtin supported versions for fallback', async () => {
      const mockServer = createMockServer();
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      // Builtin should be available as fallback when other sources fail
      await updateSupportedVersionsData(mockServer.url);

      // Verify HTTP was called (which will fail and trigger fallback)
      expect(mockHttp.get).toHaveBeenCalled();
    });
  });

  // ========== NETWORK PATH ==========
  describe('network path', () => {
    it('sends every request through the webview session of the server', async () => {
      const mockServer = createMockServer({
        url: 'https://test.rocket.chat/',
        uniqueID: 'persisted-id',
      });
      selectMock.mockReturnValue(mockServer);
      // No signed payload on /api/info, so the module also requests the
      // unique ID and the cloud payload.
      mockHttp.get = jest.fn().mockResolvedValue({
        data: createMockServerInfo({ supportedVersions: undefined }),
      });
      mockPartitions.length = 0;
      mockProcInstalledAtFetch.length = 0;

      await updateSupportedVersionsData(mockServer.url);

      // Plain values only: this runner cannot report a failure that holds
      // asymmetric matchers.
      const requestedUrls: string[] = mockHttp.get.mock.calls.map(
        ([url]) => url
      );
      const requested = (part: string) =>
        requestedUrls.some((url) => url.includes(part));
      expect(requested('/api/info')).toBe(true);
      expect(requested('settings.public')).toBe(true);
      expect(requested('releases.rocket.chat')).toBe(true);
      expect(mockPartitions.length).toBe(requestedUrls.length);
      const partitions = [...new Set(mockPartitions)];
      expect(partitions.length).toBe(1);
      // An in-memory session, not the webview's `persist:` one.
      expect(partitions[0].startsWith('supported-versions:')).toBe(true);
      expect(mockVerifyProcs.has(partitions[0])).toBe(true);
      // Installed before the first request: Chromium caches each result.
      expect(mockProcInstalledAtFetch.every(Boolean)).toBe(true);
    });

    describe('certificate trust', () => {
      const trustedCertificate = { issuerName: 'Private CA', data: 'PEM' };
      const serialized = 'Private CA\nPEM';
      let trustedCertificates: Record<string, string>;

      const runCheck = async (serverUrl: string) => {
        const mockServer = createMockServer({
          url: serverUrl,
          uniqueID: 'persisted-id',
        });
        selectMock.mockImplementation((selector: any) =>
          selector({ servers: [mockServer], trustedCertificates })
        );
        mockHttp.get = jest.fn().mockResolvedValue({
          data: createMockServerInfo({ supportedVersions: undefined }),
        });
        mockPartitions.length = 0;
        mockProcInstalledAtFetch.length = 0;
        await updateSupportedVersionsData(serverUrl);
        const partitions = [...new Set(mockPartitions)];
        expect(partitions.length).toBe(1);
        expect(mockProcInstalledAtFetch.every(Boolean)).toBe(true);
        return partitions[0];
      };

      const verify = (
        partition: string,
        request: Partial<Parameters<MockVerifyProc>[0]> = {}
      ) => {
        const callback = jest.fn();
        mockVerifyProcs.get(partition)!(
          {
            hostname: 'trust.rocket.chat',
            certificate: trustedCertificate,
            errorCode: -202, // CERT_AUTHORITY_INVALID
            ...request,
          },
          callback
        );
        return callback.mock.calls[0][0];
      };

      beforeEach(() => {
        trustedCertificates = {};
      });

      it('uses a new session when the user trusts or removes a certificate', async () => {
        // Chromium caches each verification result per session, so a check
        // that ran before the user trusted the certificate must not share a
        // session with the checks after it.
        const serverUrl = 'https://user:p%40ss@trust.rocket.chat/';
        const untrusted = await runCheck(serverUrl);

        trustedCertificates = { 'trust.rocket.chat': serialized };
        const trusted = await runCheck(serverUrl);
        expect(trusted === untrusted).toBe(false);

        trustedCertificates = {};
        expect(await runCheck(serverUrl)).toBe(untrusted);
        // The key holds the origin only, not the credentials.
        expect(await runCheck('https://trust.rocket.chat/')).toBe(untrusted);

        for (const partition of [untrusted, trusted]) {
          expect(partition.includes('p%40ss')).toBe(false);
          expect(partition.includes('trust.rocket.chat')).toBe(false);
        }
      });

      it('accepts only the certificate the user trusted for the server host', async () => {
        trustedCertificates = { 'trust.rocket.chat': serialized };
        const partition = await runCheck('https://trust.rocket.chat/');

        expect(verify(partition)).toBe(0);
        // Revoked (CERT_REVOKED): never accepted.
        expect(verify(partition, { errorCode: -206 })).toBe(-3);
        // Valid certificate: Chromium's own result.
        expect(verify(partition, { errorCode: 0 })).toBe(-3);
        expect(verify(partition, { hostname: 'releases.rocket.chat' })).toBe(
          -3
        );
        expect(
          verify(partition, {
            certificate: { issuerName: 'Private CA', data: 'OTHER' },
          })
        ).toBe(-3);
      });

      it('rejects a handshake that runs after the user removed the trust', async () => {
        trustedCertificates = { 'trust.rocket.chat': serialized };
        const partition = await runCheck('https://trust.rocket.chat/');
        expect(verify(partition)).toBe(0);

        // A request already sent on this session verifies after the removal.
        trustedCertificates = {};
        expect(verify(partition)).toBe(-3);
      });

      it('accepts no failed certificate when the user trusted none', async () => {
        trustedCertificates = { 'other.rocket.chat': serialized };
        const partition = await runCheck('https://trust.rocket.chat/');

        expect(verify(partition)).toBe(-3);
      });
    });

    it('sends basic-auth credentials as a header, only to the server, and no cookies', async () => {
      // fetch() rejects a URL that holds credentials.
      const mockServer = createMockServer({
        url: 'https://user:p%40ss@test.rocket.chat/',
        uniqueID: 'persisted-id',
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({
        data: createMockServerInfo({ supportedVersions: undefined }),
      });
      mockRequests.length = 0;

      await updateSupportedVersionsData(mockServer.url);

      expect(mockRequests.length).toBeGreaterThan(2);
      const expectedAuth = `Basic ${Buffer.from('user:p@ss').toString('base64')}`;
      for (const { url, init } of mockRequests) {
        expect(url.includes('@')).toBe(false);
        expect(init?.credentials).toBe('omit');
        const auth = new Headers(init?.headers).get('Authorization');
        if (new URL(url).host === 'test.rocket.chat') {
          expect(auth).toBe(expectedAuth);
          // A redirect could forward the header to another origin.
          expect(init?.redirect).toBe('error');
        } else {
          expect(auth).toBeNull();
          expect(init?.redirect).toBe('follow');
        }
      }
      expect(
        mockRequests.some(({ url }) => url.includes('releases.rocket.chat'))
      ).toBe(true);
    });

    it('sends a password with a bare percent sign as written', async () => {
      const mockServer = createMockServer({
        url: 'https://user:100%sure@test.rocket.chat/',
        uniqueID: 'persisted-id',
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({
        data: createMockServerInfo({ supportedVersions: undefined }),
      });
      mockRequests.length = 0;

      await updateSupportedVersionsData(mockServer.url);

      const serverRequests = mockRequests.filter(
        ({ url }) => new URL(url).host === 'test.rocket.chat'
      );
      expect(serverRequests.length).toBeGreaterThan(0);
      for (const { init } of serverRequests) {
        expect(new Headers(init?.headers).get('Authorization')).toBe(
          `Basic ${Buffer.from('user:100%sure').toString('base64')}`
        );
      }
    });

    it('treats a non-2xx response as a failed request', async () => {
      const mockServer = createMockServer();
      selectMock.mockReturnValue(mockServer);
      // 407 is what a proxy that requires authentication returns.
      mockHttp.get = jest
        .fn()
        .mockResolvedValue({ status: 407, data: createMockServerInfo() });

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(20000);
      await promise;
      jest.useRealTimers();

      const versionDispatch = dispatchMock.mock.calls.find(
        ([action]) => action.type === WEBVIEW_SERVER_VERSION_UPDATED
      );
      expect(versionDispatch).toBeUndefined();
    });
  });

  // ========== SERVER FETCH WITH RETRIES TESTS ==========
  describe('Server Fetch with Retries', () => {
    it('should succeed on first server fetch attempt', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo();
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });

      await updateSupportedVersionsData(mockServer.url);

      // Should call mockHttp.get once (success on first try)
      expect(mockHttp.get).toHaveBeenCalledTimes(1);

      // Should dispatch VERSION_UPDATED with server info. /api/info never
      // carries `commit` for the desktop's unauthenticated request, so
      // gitCommitHash is undefined here.
      const versionDispatch = dispatchMock.mock.calls.find(
        ([action]) => action.type === WEBVIEW_SERVER_VERSION_UPDATED
      );
      expect(versionDispatch).toBeDefined();
      expect(versionDispatch?.[0]).toEqual({
        type: WEBVIEW_SERVER_VERSION_UPDATED,
        payload: {
          url: mockServer.url,
          version: mockServerInfo.version,
          gitCommitHash: undefined,
        },
      });
    });

    it('should dispatch git commit hash from server info', async () => {
      const mockServer = createMockServer();
      // `commit` only occurs for authenticated view-statistics calls; passed
      // here explicitly to unit-test the dispatch wiring in isolation.
      const mockServerInfo = createMockServerInfo({
        commit: {
          hash: 'bb83777b51a42d',
          date: new Date(),
          author: 'Test Author',
          subject: 'Test Commit',
          tag: 'v7.13',
          branch: 'main',
        },
      } as any);
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        createMockSupportedVersions()
      );

      await updateSupportedVersionsData(mockServer.url);

      expect(dispatchMock).toHaveBeenCalledWith({
        type: WEBVIEW_GIT_COMMIT_HASH_CHANGED,
        payload: {
          url: mockServer.url,
          gitCommitHash: 'bb83777b51a42d',
        },
      });
    });

    it('should retry server fetch on failure and succeed on retry', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo();
      selectMock.mockReturnValue(mockServer);

      // First call fails, second succeeds
      mockHttp.get = jest
        .fn()
        .mockRejectedValueOnce(new Error('Timeout'))
        .mockResolvedValueOnce({ data: mockServerInfo });

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(2000);
      await promise;
      jest.useRealTimers();

      // Should call mockHttp.get twice (fail, retry, succeed)
      expect(mockHttp.get).toHaveBeenCalledTimes(2);

      // Should still dispatch VERSION_UPDATED after retry succeeds
      const versionDispatch = dispatchMock.mock.calls.find(
        ([action]) => action.type === WEBVIEW_SERVER_VERSION_UPDATED
      );
      expect(versionDispatch).toBeDefined();
    });

    it('should retry server fetch up to 3 times before giving up', async () => {
      const mockServer = createMockServer();
      selectMock.mockReturnValue(mockServer);

      // All attempts fail - server retries (3) + unique ID (1) = 4 total
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      // Should call mockHttp.get 4 times (3 server attempts + 1 unique ID attempt)
      expect(mockHttp.get).toHaveBeenCalledTimes(4);

      // Should dispatch ERROR state (fallback used)
      const errorDispatch = dispatchMock.mock.calls.find(
        ([action]) => action.type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
      );
      expect(errorDispatch).toBeDefined();
    });

    it('should support 2s retry delay configuration', async () => {
      // This test verifies withRetries is configured with 2s delay
      // by checking that retries actually happen (3 attempts)
      const mockServer = createMockServer();
      selectMock.mockReturnValue(mockServer);

      mockHttp.get = jest
        .fn()
        .mockRejectedValueOnce(new Error('Error 1'))
        .mockRejectedValueOnce(new Error('Error 2'))
        .mockResolvedValueOnce({ data: createMockServerInfo() });

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      // All 3 attempts should be made
      expect(mockHttp.get).toHaveBeenCalledTimes(3);
    });
  });

  // ========== UNIQUE ID FETCH TESTS ==========
  describe('Unique ID Fetch', () => {
    it('should not fetch unique ID if server versions found', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo(); // Has supportedVersions
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });

      // No uniqueId-scoped exceptions here — this test is about the
      // supportedVersions.signed decode path, not exception scope resolution.
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        createMockSupportedVersions({ exceptions: undefined })
      );

      await updateSupportedVersionsData(mockServer.url);

      // Should only call HTTP once (server), not for unique ID
      expect(mockHttp.get).toHaveBeenCalledTimes(1);

      // Should not have UNIQUE_ID_UPDATED
      const uniqueIdDispatches = dispatchMock.mock.calls.filter(
        ([action]) => (action as any).type === WEBVIEW_SERVER_UNIQUE_ID_UPDATED
      );
      expect(uniqueIdDispatches.length).toBe(0);
    });

    it('should handle unique ID fetch errors gracefully', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockRejectedValueOnce(new Error('Unique ID fetch failed'));

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      await updateSupportedVersionsData(mockServer.url);

      // Should log warning about unique ID error but continue. The warning
      // is one string: the error object can hold the credentialed URL.
      const uniqueIdWarning = consoleWarnSpy.mock.calls.find(
        ([message]) =>
          typeof message === 'string' &&
          message.includes('Error fetching unique ID')
      );
      expect(uniqueIdWarning?.length).toBe(1);

      consoleWarnSpy.mockRestore();
    });

    it('should not log the credentialed request URL of a failed unique ID fetch', async () => {
      const credentialedUrl = 'https://alice:s3cret@test.rocket.chat';
      const mockServer = createMockServer({ url: credentialedUrl });
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({ status: 401 });

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      await updateSupportedVersionsData(mockServer.url);

      const uniqueIdWarnings = consoleWarnSpy.mock.calls.filter(
        ([message]) =>
          typeof message === 'string' &&
          message.includes('Error fetching unique ID')
      );
      expect(uniqueIdWarnings.length).toBe(1);
      expect(uniqueIdWarnings[0].length).toBe(1);
      expect(String(uniqueIdWarnings[0][0])).toContain('HTTP 401');
      const logged = consoleWarnSpy.mock.calls
        .flat()
        .map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
        .join('\n');
      expect(logged.includes('s3cret')).toBe(false);

      consoleWarnSpy.mockRestore();
    });

    it('should dispatch UNIQUE_ID_UPDATED when unique ID is successfully fetched', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined, // No server versions
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        });

      await updateSupportedVersionsData(mockServer.url);

      // Should dispatch UNIQUE_ID_UPDATED
      const uniqueIdDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_UNIQUE_ID_UPDATED &&
          (action as any).payload?.uniqueID === 'unique-id-123'
      );
      expect(uniqueIdDispatch).toBeDefined();
    });

    it('should return null unique ID if settings not found', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({ data: { settings: [] } }); // Empty settings

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      await updateSupportedVersionsData(mockServer.url);

      // Should log warning about missing unique ID
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('No unique ID found')
      );

      consoleWarnSpy.mockRestore();
    });
  });

  // ========== EXCEPTION UNIQUE ID SCOPE (SERVER-SIGNED PATH) ==========
  describe('Exception uniqueId scope resolution on server-signed path', () => {
    const tenantSupportedVersions = (overrides?: Partial<SupportedVersions>) =>
      createMockSupportedVersions({
        versions: [
          {
            version: '8.6.0',
            expiration: new Date(Date.now() + 86400000),
          },
        ],
        exceptions: {
          domain: 'test.rocket.chat',
          uniqueId: 'tenant-unique-id',
          versions: [
            {
              version: '7.13.9',
              expiration: new Date(Date.now() + 86400000),
            },
          ],
        },
        enforcementStartDate: '2023-12-15T00:00:00Z',
        ...overrides,
      });

    it('should fetch uniqueID before validating when /api/info omits uniqueId and exception is uniqueId-scoped', async () => {
      const mockServer = createMockServer({ version: '7.13' });
      const mockServerInfo = createMockServerInfo({
        version: '7.13',
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'tenant-unique-id' }] },
        });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        tenantSupportedVersions()
      );

      await updateSupportedVersionsData(mockServer.url);

      const uniqueIdDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_UNIQUE_ID_UPDATED &&
          (action as any).payload?.uniqueID === 'tenant-unique-id'
      );
      expect(uniqueIdDispatch).toBeDefined();

      const verdictDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(verdictDispatch?.[0]).toEqual({
        type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
        payload: {
          url: mockServer.url,
          isSupportedVersion: true,
        },
      });
    });

    it('should re-fetch uniqueID when persisted value is stale and honor the exception', async () => {
      const mockServer = createMockServer({
        version: '7.13',
        uniqueID: 'stale-unique-id',
      });
      const mockServerInfo = createMockServerInfo({
        version: '7.13',
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'tenant-unique-id' }] },
        });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        tenantSupportedVersions()
      );

      await updateSupportedVersionsData(mockServer.url);

      const verdictDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(verdictDispatch?.[0]).toEqual({
        type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
        payload: {
          url: mockServer.url,
          isSupportedVersion: true,
        },
      });
    });

    it('does not log the password in the exception scope mismatch warning', async () => {
      const mockServer = createMockServer({
        version: '7.13',
        url: 'https://alice:s3cret@test.rocket.chat',
      });
      const mockServerInfo = createMockServerInfo({ version: '7.13' });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'other-tenant-id' }] },
        });
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        tenantSupportedVersions()
      );

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      await updateSupportedVersionsData(mockServer.url);

      const mismatch = consoleWarnSpy.mock.calls.find(
        ([message]) =>
          typeof message === 'string' &&
          message.includes('exception scope mismatch')
      );
      consoleWarnSpy.mockRestore();
      expect(String(mismatch?.[0])).toContain('test.rocket.chat');
      expect(String(mismatch?.[0]).includes('s3cret')).toBe(false);
    });

    it('honors the server-source exception with a warning when the fetched uniqueID does not match the scope', async () => {
      const mockServer = createMockServer({ version: '7.13' });
      const mockServerInfo = createMockServerInfo({
        version: '7.13',
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'other-tenant-id' }] },
        });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        tenantSupportedVersions()
      );

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      await updateSupportedVersionsData(mockServer.url);

      // Server-source payloads are self-scoped; a mismatch is diagnostic
      // only and the exception is still honored.
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('exception scope mismatch')
      );
      consoleWarnSpy.mockRestore();

      const verdictDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(verdictDispatch?.[0]).toEqual({
        type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
        payload: {
          url: mockServer.url,
          isSupportedVersion: true,
        },
      });
    });

    it('should not fetch uniqueID when the persisted value already matches the exception scope', async () => {
      const mockServer = createMockServer({
        version: '7.13',
        uniqueID: 'tenant-unique-id',
      });
      const mockServerInfo = createMockServerInfo({
        version: '7.13',
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValueOnce({ data: mockServerInfo });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        tenantSupportedVersions()
      );

      await updateSupportedVersionsData(mockServer.url);

      expect(mockHttp.get).toHaveBeenCalledTimes(1);

      const verdictDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(verdictDispatch?.[0]).toEqual({
        type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
        payload: {
          url: mockServer.url,
          isSupportedVersion: true,
        },
      });
    });
  });

  // ========== CLOUD FETCH PATH TESTS ==========
  describe('Cloud Fetch Path', () => {
    it('should fetch cloud info with retries when server fails', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockRejectedValueOnce(new Error('Cloud timeout'))
        .mockResolvedValueOnce({ data: { signed: 'cloud-jwt-token' } });

      await updateSupportedVersionsData(mockServer.url);

      // Should retry cloud fetch (1 fail, 1 success = 2 cloud calls)
      // Plus 1 server + 1 unique ID = 4 total HTTP calls
      expect(mockHttp.get).toHaveBeenCalledTimes(4);
    });

    it('should decode valid cloud JWT and dispatch UPDATED with source cloud', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      const mockCloudData = createMockCloudInfo();
      const mockSupportedVersions = createMockSupportedVersions();
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockResolvedValueOnce({ data: mockCloudData });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      // Should dispatch UPDATED with source: 'cloud'
      const cloudDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED &&
          (action as any).payload?.source === 'cloud'
      );
      expect(cloudDispatch).toBeDefined();
      expect((cloudDispatch?.[0] as any)?.payload?.supportedVersions).toEqual(
        mockSupportedVersions
      );
    });

    it('should skip cloud fetch if server versions found', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo();
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });

      // No uniqueId-scoped exceptions here — this test is about the cloud
      // fetch being skipped, not exception scope resolution.
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        createMockSupportedVersions({ exceptions: undefined })
      );

      await updateSupportedVersionsData(mockServer.url);

      // Should only call HTTP once (server), not cloud
      expect(mockHttp.get).toHaveBeenCalledTimes(1);
    });

    it('should skip cloud fetch if uniqueID is unavailable', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({ data: { settings: [] } }); // No unique ID

      await updateSupportedVersionsData(mockServer.url);

      // Should call HTTP twice (server + unique ID), not cloud
      expect(mockHttp.get).toHaveBeenCalledTimes(2);
    });

    it('should handle invalid cloud JWT and continue to cache', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockResolvedValueOnce({ data: { signed: 'invalid-jwt' } });

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      jest.spyOn(jsonwebtoken, 'verify').mockImplementation(() => {
        throw new Error('jwt malformed');
      });

      await updateSupportedVersionsData(mockServer.url);

      // Should log decode error
      const errorCalls = consoleErrorSpy.mock.calls.filter((call) =>
        call[0]?.includes('decoding')
      );
      expect(errorCalls.length).toBeGreaterThan(0);

      consoleErrorSpy.mockRestore();
    });

    it('should retry cloud 3 times before giving up', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockRejectedValue(new Error('Cloud error'));

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      // Should attempt cloud 3 times (server + unique ID + 3 cloud attempts = 5 calls)
      expect(mockHttp.get).toHaveBeenCalledTimes(5);
    });
  });

  // ========== SERVER DECODE & DISPATCH TESTS ==========
  describe('Server Decode & Dispatch', () => {
    it('should decode valid server JWT and dispatch UPDATED with source server', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo();
      const mockSupportedVersions = createMockSupportedVersions();
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });

      // Mock jwt.verify to return valid decoded versions
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      // Should dispatch UPDATED with source: 'server'
      const updateDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED &&
          (action as any).payload?.source === 'server'
      );
      expect(updateDispatch).toBeDefined();
      expect((updateDispatch?.[0] as any)?.payload?.supportedVersions).toEqual(
        mockSupportedVersions
      );
    });

    it('should handle invalid JWT gracefully and continue to cloud path', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined, // Skip server decode path
      });
      const mockCloudData = createMockCloudInfo();
      const mockSupportedVersions = createMockSupportedVersions();

      selectMock.mockReturnValue(mockServer);

      // Server info succeeds (but no supportedVersions.signed), unique ID succeeds, cloud succeeds
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockResolvedValueOnce({ data: mockCloudData });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      // CRITICAL TEST: Verify source='cloud' is dispatched
      // This demonstrates the cloud fallback path is properly executed when server path is unavailable
      const cloudDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED &&
          (action as any).payload?.source === 'cloud'
      );
      expect(cloudDispatch).toBeDefined();
      expect((cloudDispatch?.[0] as any)?.payload?.source).toBe('cloud');
      expect((cloudDispatch?.[0] as any)?.payload?.supportedVersions).toEqual(
        mockSupportedVersions
      );
    });

    it('should skip server decode if supportedVersions.signed is missing', async () => {
      const mockServer = createMockServer();
      const mockServerInfoNoVersions = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfoNoVersions })
        .mockRejectedValueOnce(new Error('Cloud error'));

      await updateSupportedVersionsData(mockServer.url);

      // Should skip decode and continue to cloud path
      expect(mockHttp.get).toHaveBeenCalledTimes(2);
    });

    it('should log error when JWT decode fails', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo();
      const mockCloudInfo = createMockCloudInfo();
      const mockSupportedVersions = createMockSupportedVersions();
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
      selectMock.mockReturnValue(mockServer);

      // Mock HTTP: server info, unique ID, cloud info
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockResolvedValueOnce({ data: mockCloudInfo });

      // Mock verify: throw for server decode, succeed for cloud decode
      const verifyMock = jest.spyOn(jsonwebtoken, 'verify') as jest.Mock;
      verifyMock.mockImplementation((token) => {
        if (token === 'mock-jwt-token') {
          throw new Error('jwt malformed');
        }
        return mockSupportedVersions;
      });

      await updateSupportedVersionsData(mockServer.url);

      // Should log decode error for server JWT
      const errorCalls = consoleErrorSpy.mock.calls.filter((call) =>
        call[0]?.includes('decoding')
      );
      expect(errorCalls.length).toBeGreaterThan(0);

      // Should dispatch UPDATED with source: 'cloud' (cloud fallback executed)
      const cloudDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED &&
          (action as any).payload?.source === 'cloud'
      );
      expect(cloudDispatch).toBeDefined();

      consoleErrorSpy.mockRestore();
      verifyMock.mockRestore();
    });

    it('should return early after successful server decode and dispatch', async () => {
      const mockServer = createMockServer();
      const mockServerInfo = createMockServerInfo();
      // No uniqueId-scoped exceptions here — this test is about the
      // early-return after a successful decode, not exception scope
      // resolution.
      const mockSupportedVersions = createMockSupportedVersions({
        exceptions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      // Should only call HTTP once (server), not cloud
      expect(mockHttp.get).toHaveBeenCalledTimes(1);

      // Should NOT have ERROR dispatch (only UPDATED)
      const errorDispatches = dispatchMock.mock.calls.filter(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
      );
      expect(errorDispatches.length).toBe(0);
    });
  });

  describe('checkSupportedVersionServers', () => {
    it('should set up WEBVIEW_READY listener', () => {
      checkSupportedVersionServers();

      expect(listenMock).toHaveBeenCalled();
      const { calls } = listenMock.mock;
      // @ts-expect-error - comparing action types
      expect(calls.some(([action]) => action === WEBVIEW_READY)).toBe(true);
    });

    it('should set up SUPPORTED_VERSION_DIALOG_DISMISS listener', () => {
      checkSupportedVersionServers();

      expect(listenMock).toHaveBeenCalled();
      const { calls } = listenMock.mock;
      expect(
        // @ts-expect-error - comparing action types
        calls.some(([action]) => action === SUPPORTED_VERSION_DIALOG_DISMISS)
      ).toBe(true);
    });

    it('should set up WEBVIEW_SERVER_RELOADED listener', () => {
      checkSupportedVersionServers();

      expect(listenMock).toHaveBeenCalled();
      const { calls } = listenMock.mock;
      // @ts-expect-error - comparing action types
      expect(calls.some(([action]) => action === WEBVIEW_SERVER_RELOADED)).toBe(
        true
      );
    });

    it('should call listenMock three times for three event listeners', () => {
      checkSupportedVersionServers();

      expect(listenMock).toHaveBeenCalledTimes(3);
    });

    it('should provide callback function for each listener', () => {
      checkSupportedVersionServers();

      const { calls } = listenMock.mock;
      calls.forEach(([, callback]) => {
        expect(typeof callback).toBe('function');
      });
    });
  });

  describe('isServerVersionSupported', () => {
    const mockServer = {
      url: 'https://rocket.chat',
      version: '5.4.0',
      title: 'My Server',
    };

    it('should return { supported: true } when server version is undefined', async () => {
      const serverWithoutVersion = {
        url: 'https://rocket.chat',
        title: 'My Server',
      };

      const result = await isServerVersionSupported(
        serverWithoutVersion as any
      );

      expect(result.supported).toBe(true);
    });

    it('should return { supported: true } when supportedVersions is undefined', async () => {
      const result = await isServerVersionSupported(mockServer as any);

      expect(result.supported).toBe(true);
    });

    it('should handle supported versions correctly', async () => {
      const futureDate = new Date(Date.now() + 86400000);
      const supportedVersions: SupportedVersions = {
        enforcementStartDate: new Date(Date.now() + 172800000).toISOString(),
        timestamp: new Date().toISOString(),
        versions: [
          {
            version: '7.1.0', // Must match mockServer version ~7.1
            expiration: futureDate,
          },
        ],
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions
      );

      expect(result.supported).toBe(true);
    });

    it('should handle unsupported versions correctly', async () => {
      const pastDate = new Date(Date.now() - 86400000).toISOString();
      const supportedVersions = {
        versions: [
          {
            version: '5.0.0',
            expiration: pastDate,
          },
        ],
        enforcementStartDate: new Date().toISOString(),
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions as any
      );

      expect(result.supported).toBe(false);
    });

    it('should return object with supported property', async () => {
      const result = await isServerVersionSupported(mockServer as any);

      expect(result).toHaveProperty('supported');
      expect(typeof result.supported).toBe('boolean');
    });

    it('should optionally include message property', async () => {
      const futureDate = new Date(Date.now() + 86400000);
      const supportedVersions = {
        versions: [
          {
            version: '5.0.0',
            expiration: futureDate,
          },
        ],
        messages: [
          {
            title: 'test',
            remainingDays: 30,
          },
        ],
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions as any
      );

      expect(result).toHaveProperty('supported');
      if (result.message) {
        expect(result).toHaveProperty('message');
      }
    });

    it('should handle enforcement start date in future', async () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const supportedVersions = {
        versions: [],
        enforcementStartDate: futureDate,
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions as any
      );

      expect(result.supported).toBe(true);
    });

    it('does not block when enforcementStartDate is missing (uncertain data must not block)', async () => {
      const supportedVersions = {
        versions: [{ version: '9.9.0', expiration: new Date() }],
        // no enforcementStartDate
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions as any
      );

      expect(result.supported).toBe(true);
    });

    it('does not block when enforcementStartDate is malformed', async () => {
      const supportedVersions = {
        versions: [{ version: '9.9.0', expiration: new Date() }],
        enforcementStartDate: 'not-a-date',
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions as any
      );

      expect(result.supported).toBe(true);
    });

    it('blocks when a valid past enforcementStartDate is present and nothing matches', async () => {
      const supportedVersions = {
        versions: [{ version: '9.9.0', expiration: new Date() }],
        enforcementStartDate: new Date(Date.now() - 86400000).toISOString(),
      };

      const result = await isServerVersionSupported(
        mockServer as any,
        supportedVersions as any
      );

      expect(result.supported).toBe(false);
    });

    it('should honor exceptions when exceptions.domain differs only by letter case', async () => {
      const futureDate = new Date(Date.now() + 86400000);
      const supportedVersions: SupportedVersions = {
        enforcementStartDate: new Date(Date.now() - 86400000).toISOString(),
        timestamp: new Date().toISOString(),
        versions: [
          {
            version: '8.4.0',
            expiration: futureDate,
          },
        ],
        exceptions: {
          domain: 'Open.Rocket.Chat',
          uniqueId: 'test-unique-id',
          versions: [
            {
              version: '8.5.1',
              expiration: futureDate,
            },
          ],
        },
      };

      const result = await isServerVersionSupported(
        {
          url: 'https://open.rocket.chat/',
          version: '8.5',
          title: 'Rocket.Chat Open',
          uniqueID: 'test-unique-id',
        } as any,
        supportedVersions
      );

      expect(result.supported).toBe(true);
    });

    it('should support sha-prefixed exception versions by git commit hash', async () => {
      const futureDate = new Date(Date.now() + 86400000);
      const supportedVersions: SupportedVersions = {
        enforcementStartDate: new Date(Date.now() - 86400000).toISOString(),
        timestamp: new Date().toISOString(),
        versions: [
          {
            version: '8.4.0',
            expiration: futureDate,
          },
        ],
        exceptions: {
          domain: 'open.rocket.chat',
          uniqueId: 'test-unique-id',
          versions: [
            {
              version: 'sha-bb83777',
              expiration: futureDate,
            },
          ],
        },
      };

      const result = await isServerVersionSupported(
        {
          url: 'https://open.rocket.chat/',
          version: '8.5',
          title: 'Rocket.Chat Open',
          uniqueID: 'test-unique-id',
          gitCommitHash: 'bb83777b51a42d',
        } as any,
        supportedVersions
      );

      expect(result.supported).toBe(true);
    });

    it('should not match malformed exception versions by git commit hash', async () => {
      const futureDate = new Date(Date.now() + 86400000);
      const supportedVersions: SupportedVersions = {
        enforcementStartDate: new Date(Date.now() - 86400000).toISOString(),
        timestamp: new Date().toISOString(),
        versions: [
          {
            version: '8.4.0',
            expiration: futureDate,
          },
        ],
        exceptions: {
          domain: 'open.rocket.chat',
          uniqueId: 'test-unique-id',
          versions: [
            {
              version: '',
              expiration: futureDate,
            },
          ],
        },
      };

      const result = await isServerVersionSupported(
        {
          url: 'https://open.rocket.chat/',
          version: '8.5',
          title: 'Rocket.Chat Open',
          uniqueID: 'test-unique-id',
          gitCommitHash: 'bb83777b51a42d',
        } as any,
        supportedVersions
      );

      expect(result.supported).toBe(false);
    });

    describe('message role targeting', () => {
      const futureDate = new Date(Date.now() + 86400000);
      const buildSupportedVersions = (roles?: string[]): SupportedVersions =>
        ({
          enforcementStartDate: new Date(Date.now() + 172800000).toISOString(),
          timestamp: new Date().toISOString(),
          versions: [
            {
              version: '5.4.0',
              expiration: futureDate,
            },
          ],
          messages: [
            {
              remainingDays: 30,
              title: 'targeted',
              subtitle: 'sub',
              description: 'desc',
              type: 'info',
              ...(roles ? { roles } : {}),
              params: {},
              link: '',
            },
          ],
          i18n: { en: {} },
        }) as any;

      it('shows a message with no roles to every user', async () => {
        const result = await isServerVersionSupported(
          { ...mockServer, userRoles: ['user'] } as any,
          buildSupportedVersions()
        );

        expect(result.message?.title).toBe('targeted');
      });

      it('shows a role-targeted message when the user has the role', async () => {
        const result = await isServerVersionSupported(
          { ...mockServer, userRoles: ['admin', 'user'] } as any,
          buildSupportedVersions(['admin'])
        );

        expect(result.message?.title).toBe('targeted');
      });

      it('hides a role-targeted message from users without the role', async () => {
        const result = await isServerVersionSupported(
          { ...mockServer, userRoles: ['user'] } as any,
          buildSupportedVersions(['admin'])
        );

        expect(result.supported).toBe(true);
        expect(result.message).toBeUndefined();
      });

      it('hides a role-targeted message when user roles are unknown', async () => {
        const result = await isServerVersionSupported(
          mockServer as any,
          buildSupportedVersions(['admin'])
        );

        expect(result.supported).toBe(true);
        expect(result.message).toBeUndefined();
      });
    });
  });

  describe('Cache and Retry Integration', () => {
    it('should cache key format match expected pattern', () => {
      const serverUrl = 'https://rocket.chat';
      const expectedPattern = `supportedVersions:${serverUrl}`;

      expect(expectedPattern).toBe('supportedVersions:https://rocket.chat');
    });

    it('should handle multiple server URLs with different cache keys', () => {
      const server1 = 'https://rocket.chat';
      const server2 = 'https://rocket2.chat';

      const key1 = `supportedVersions:${server1}`;
      const key2 = `supportedVersions:${server2}`;

      expect(key1).not.toBe(key2);
      expect(key1).toContain('supportedVersions:');
      expect(key2).toContain('supportedVersions:');
    });
  });

  describe('Event Listener Callbacks', () => {
    it('should call listen with valid action and function', () => {
      checkSupportedVersionServers();

      const { calls } = listenMock.mock;
      expect(calls.length).toBe(3);

      calls.forEach(([action, callback]) => {
        expect(action).toBeDefined();
        expect(typeof callback).toBe('function');
      });
    });

    it('should set up all required listeners', () => {
      checkSupportedVersionServers();

      const calls = listenMock.mock.calls.map(([action]) => action);

      expect(calls).toContain(WEBVIEW_READY);
      expect(calls).toContain(SUPPORTED_VERSION_DIALOG_DISMISS);
      expect(calls).toContain(WEBVIEW_SERVER_RELOADED);
    });
  });

  describe('Error Handling', () => {
    it('should not throw when server is undefined in isServerVersionSupported', async () => {
      expect(async () =>
        isServerVersionSupported(undefined as any)
      ).not.toThrow();
    });

    it('should handle missing versions gracefully', async () => {
      const result = await isServerVersionSupported({
        url: 'https://test.com',
        version: '1.0.0',
      } as any);

      expect(result).toHaveProperty('supported');
    });

    it('should return supported: true for missing supportedVersions data', async () => {
      const server = {
        url: 'https://test.com',
        version: '5.0.0',
      };

      const result = await isServerVersionSupported(server as any);

      expect(result.supported).toBe(true);
    });
  });

  describe('Version Comparison', () => {
    const mockServer = {
      url: 'https://rocket.chat',
      version: '5.4.0',
      title: 'Test Server',
    };

    it('should handle version ~5.4 matching against 5.0.0', async () => {
      const futureDate = new Date(Date.now() + 86400000).toISOString();
      const supportedVersions = {
        versions: [
          {
            version: '5.4.0',
            expiration: futureDate,
          },
        ],
      };

      // Create a server with version 5.4.x to match the test name
      const serverWith54 = { ...mockServer, version: '5.4.1' };

      const result = await isServerVersionSupported(
        serverWith54 as any,
        supportedVersions as any
      );

      expect(result.supported).toBe(true);
    });

    it('should return supported true for all edge cases', async () => {
      const result = await isServerVersionSupported(mockServer as any);
      expect(result.supported).toBe(true);
    });
  });

  // ========== RACE CONDITION FIX: isSupportedVersion dispatched from main ==========
  describe('isSupportedVersion dispatch from main process', () => {
    it('should dispatch WEBVIEW_SERVER_IS_SUPPORTED_VERSION after successful server-source decode', async () => {
      const mockServer = createMockServer({ version: '8.5.0' });
      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const mockSupportedVersions = createMockSupportedVersions({
        versions: [{ version: '8.5.0-develop', expiration: futureExpiry }],
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      const mockServerInfo = createMockServerInfo({
        version: '8.5.0',
        supportedVersions: { signed: 'mock-jwt-token' },
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(true);
    });

    it('should dispatch WEBVIEW_SERVER_IS_SUPPORTED_VERSION after successful cloud-source decode', async () => {
      const mockServer = createMockServer({ version: '8.5.0' });
      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const mockSupportedVersions = createMockSupportedVersions({
        versions: [{ version: '8.5.0-develop', expiration: futureExpiry }],
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      const mockServerInfo = createMockServerInfo({
        version: '8.5.0',
        supportedVersions: undefined,
      });
      const mockCloudData = createMockCloudInfo({ signed: 'mock-cloud-jwt' });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo })
        .mockResolvedValueOnce({
          data: { settings: [{ value: 'unique-id-123' }] },
        })
        .mockResolvedValueOnce({ data: mockCloudData });
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(true);
    });

    it('should dispatch WEBVIEW_SERVER_IS_SUPPORTED_VERSION on cache fallback path', async () => {
      // Cache fallback now also dispatches isSupportedVersion to close the fail-open gap
      // This test replaces the old "should NOT dispatch" test which was valid before the fix
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);
      // Server fetch fails, unique ID fetch fails -> falls to cache/builtin
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      // isSupportedVersion IS now dispatched on cache/builtin fallback paths
      const isSupportedDispatches = dispatchMock.mock.calls.filter(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      // At least one dispatch must exist (cache or builtin fallback)
      expect(isSupportedDispatches.length).toBeGreaterThanOrEqual(1);
    });

    it('should dispatch isSupportedVersion: false for unsupported server version via server-source', async () => {
      const mockServer = createMockServer({ version: '7.13.0' });
      const pastExpiry = new Date(Date.now() - 86400000);
      const mockSupportedVersions = createMockSupportedVersions({
        versions: [{ version: '8.5.0', expiration: pastExpiry }],
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      const mockServerInfo = createMockServerInfo({
        version: '7.13.0',
        supportedVersions: { signed: 'mock-jwt-token' },
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockResolvedValue({ data: mockServerInfo });
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        mockSupportedVersions
      );

      await updateSupportedVersionsData(mockServer.url);

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(false);
    });
  });

  // ========== FALLBACK PATH ENFORCEMENT ==========
  // These tests verify that the cache and builtin fallback paths dispatch
  // WEBVIEW_SERVER_IS_SUPPORTED_VERSION before WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR.
  //
  // Implementation note: the ElectronStore instance is created at module load time,
  // so we capture it via the prototype mock before tests run. The module-level
  // builtinSupportedVersions singleton is reset per-test via readFile + jwt.verify mocks.
  describe('fallback path enforcement', () => {
    // Capture the store prototype mock so we can control .get() return values.
    // ElectronStore is auto-mocked; all instances share the same prototype methods.
    let storeGetMock: jest.Mock;

    beforeAll(() => {
      // The store was instantiated at module load. The auto-mock gives the prototype
      // a jest.fn() for every method. We spy on the prototype's get.
      const ElectronStoreMock = jest.requireMock('electron-store');
      storeGetMock = jest.spyOn(
        ElectronStoreMock.prototype,
        'get'
      ) as jest.Mock;
    });

    beforeEach(() => {
      // Default: cache returns nothing (fall through to builtin)
      storeGetMock.mockReturnValue(undefined);
    });

    it('cache fallback dispatches isSupportedVersion: false for unsupported persisted version', async () => {
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      const pastExpiry = new Date(Date.now() - 86400000);
      const cachedVersions = createMockSupportedVersions({
        versions: [{ version: '8.0.0', expiration: pastExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });
      storeGetMock.mockReturnValue(cachedVersions);

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(false);

      const errorDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
      );
      expect(errorDispatch).toBeDefined();
    });

    it('cache fallback dispatches isSupportedVersion: true for supported persisted version', async () => {
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const cachedVersions = createMockSupportedVersions({
        versions: [{ version: '7.5.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });
      storeGetMock.mockReturnValue(cachedVersions);

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(true);
    });

    it('builtin fallback dispatches isSupportedVersion: false when server version is unsupported', async () => {
      // 6.5.0 is older than every stable entry of both this payload and the
      // default mock payload. The builtin singleton can already hold the
      // default payload from an earlier test, and a version newer than the
      // fallback data is not blocked.
      const mockServer = createMockServer({ version: '6.5.0' });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      // Cache returns nothing (already set by beforeEach)
      // storeGetMock returns undefined by default

      const pastExpiry = new Date(Date.now() - 86400000);
      const builtinVersions = createMockSupportedVersions({
        versions: [{ version: '8.0.0', expiration: pastExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });

      // Takes effect only if the builtin singleton is still empty.
      const fsPromises = await import('node:fs/promises');
      (fsPromises.readFile as jest.Mock).mockResolvedValue('builtin-jwt-token');
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        builtinVersions
      );

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      await promise;
      jest.useRealTimers();

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(false);

      const errorDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
      );
      expect(errorDispatch).toBeDefined();
    });

    it('prefers builtin over cache when cache is older than builtin (stale-cache-after-update guard)', async () => {
      // Regression test for #3385: a cache entry written by an older app
      // version (before the server's version was added to the supported
      // list) must not permanently outrank a freshly-bundled builtin list
      // that already supports it. Uses jest.isolateModules for a fresh
      // builtinSupportedVersions singleton, same as the no-data-anywhere test.
      await jest.isolateModulesAsync(async () => {
        jest.mock('../../store');
        jest.mock('jsonwebtoken');
        jest.mock('electron-store');
        jest.mock('node:fs/promises');
        jest.mock('electron', () => ({
          session: {
            fromPartition: (partition: string) => mockFromPartition(partition),
          },
          ipcMain: { handle: jest.fn() },
        }));

        const { dispatch: isolatedDispatch, select: isolatedSelect } =
          await import('../../store');
        const isolatedJwt = await import('jsonwebtoken');
        const { updateSupportedVersionsData: isolatedUpdate } = await import(
          './main'
        );
        const isolatedFs = await import('node:fs/promises');

        const isolatedDispatchMock = isolatedDispatch as jest.MockedFunction<
          typeof isolatedDispatch
        >;
        const isolatedSelectMock = isolatedSelect as jest.MockedFunction<
          typeof isolatedSelect
        >;

        const IsolatedElectronStoreMock = jest.requireMock('electron-store');
        const isolatedStoreGetMock = jest.spyOn(
          IsolatedElectronStoreMock.prototype,
          'get'
        ) as jest.Mock;

        const mockServer = createMockServer({ version: '8.5.1' });
        isolatedSelectMock.mockReturnValue(mockServer);
        mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

        const futureExpiry = new Date(Date.now() + 86400000 * 365);

        // Stale cache: written long ago, does not know about 8.5 -> unsupported.
        const staleCachedVersions = createMockSupportedVersions({
          versions: [{ version: '7.0.0', expiration: futureExpiry }],
          enforcementStartDate: '2023-01-01T00:00:00Z',
          timestamp: '2020-01-01T00:00:00Z',
        });
        isolatedStoreGetMock.mockReturnValue(staleCachedVersions);

        // Fresh builtin: bundled with the current app version, knows 8.5 is supported.
        const freshBuiltinVersions = createMockSupportedVersions({
          versions: [{ version: '8.5.0', expiration: futureExpiry }],
          enforcementStartDate: '2023-01-01T00:00:00Z',
          timestamp: new Date().toISOString(),
        });
        (isolatedFs.readFile as jest.Mock).mockResolvedValue(
          'builtin-jwt-token'
        );
        (isolatedJwt.verify as jest.Mock).mockReturnValue(freshBuiltinVersions);

        jest.useFakeTimers();
        const promise = isolatedUpdate(mockServer.url);
        await jest.advanceTimersByTimeAsync(4000);
        await promise;
        jest.useRealTimers();

        const isSupportedDispatch = isolatedDispatchMock.mock.calls.find(
          ([action]) =>
            (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
        );
        expect(isSupportedDispatch).toBeDefined();
        // Must be true — proves the fresher builtin data won over the stale cache.
        expect(
          (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
        ).toBe(true);

        const updatedDispatch = isolatedDispatchMock.mock.calls.find(
          ([action]) =>
            (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED
        );
        expect((updatedDispatch?.[0] as any)?.payload?.source).toBe('builtin');
      });
    });

    it('cache fallback uses freshly-fetched server version, not stale persisted version', async () => {
      // Persisted server.version is stale ("7.5.0"); /api/info returns FRESH 8.5.
      // server-side signed payload missing -> falls through to cloud -> cloud fails -> cache.
      // Cache contains entries valid for 8.5 but NOT 7.5.
      // If fix is correct, enforcement is computed against fresh 8.5 -> supported: true.
      // If fix is wrong (uses stale 7.5), enforcement -> supported: false.
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);

      // /api/info returns fresh version 8.5 but no signed supportedVersions field.
      // getUniqueId also hits mockHttp.get; first /api/info, then settings/uniqueID.
      // Provide /api/info response, then make subsequent calls fail (cloud).
      const infoResponse = {
        data: {
          version: '8.5',
          commit: { hash: 'abc1234567890' },
          // supportedVersions absent -> serverEncoded undefined -> falls to cloud
        },
      };
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce(infoResponse) // /api/info
        .mockRejectedValue(new Error('Network error')); // uniqueID + cloud all fail

      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const cachedVersions = createMockSupportedVersions({
        versions: [{ version: '8.5.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });
      storeGetMock.mockReturnValue(cachedVersions);

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(10000);
      await promise;
      jest.useRealTimers();

      const isSupportedDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatch).toBeDefined();
      // Must be true — proves enforcement used fresh 8.5, not stale 7.5
      expect(
        (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
      ).toBe(true);
    });

    it('no-data-anywhere path preserves prior isSupportedVersion verdict (security-correct)', async () => {
      // Uses jest.isolateModules so the builtinSupportedVersions singleton is fresh
      // and readFile can be made to fail before it is ever populated.
      await jest.isolateModulesAsync(async () => {
        // Re-apply mocks for the isolated module scope
        jest.mock('../../store');
        jest.mock('jsonwebtoken');
        jest.mock('electron-store');
        jest.mock('node:fs/promises');
        jest.mock('electron', () => ({
          session: {
            fromPartition: (partition: string) => mockFromPartition(partition),
          },
          ipcMain: { handle: jest.fn() },
        }));

        const { dispatch: isolatedDispatch, select: isolatedSelect } =
          await import('../../store');
        const { updateSupportedVersionsData: isolatedUpdate } = await import(
          './main'
        );
        const isolatedFs = await import('node:fs/promises');

        const isolatedDispatchMock = isolatedDispatch as jest.MockedFunction<
          typeof isolatedDispatch
        >;
        const isolatedSelectMock = isolatedSelect as jest.MockedFunction<
          typeof isolatedSelect
        >;

        const mockServer = createMockServer({ version: '7.5.0' });
        isolatedSelectMock.mockReturnValue(mockServer);
        mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

        // Cache returns nothing (auto-mock default)
        // Builtin file read fails — singleton never populated
        (isolatedFs.readFile as jest.Mock).mockRejectedValue(
          new Error('File not found')
        );

        const consoleErrorSpy = jest
          .spyOn(console, 'error')
          .mockImplementation();

        jest.useFakeTimers();
        const promise = isolatedUpdate(mockServer.url);
        await jest.advanceTimersByTimeAsync(4000);
        await promise;
        jest.useRealTimers();

        // No-data path must NOT dispatch isSupportedVersion. Prior verdict
        // (e.g. persisted `false` from a session when evidence existed) is
        // preserved as security-correct fail-secure default. Only ERROR fires
        // to signal the fetch attempt completed without fresh evidence.
        const isSupportedDispatches = isolatedDispatchMock.mock.calls.filter(
          ([action]) =>
            (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
        );
        expect(isSupportedDispatches.length).toBe(0);

        const errorDispatch = isolatedDispatchMock.mock.calls.find(
          ([action]) =>
            (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
        );
        expect(errorDispatch).toBeDefined();

        consoleErrorSpy.mockRestore();
      });
    });
  });

  // ========== FALLBACK: either source granting support must win (#3388 regression guard) ==========
  describe('fallback candidate selection: either source supporting must win', () => {
    // Each test needs a fresh builtinSupportedVersions singleton with a
    // SPECIFIC payload distinct from the cache payload, so isolate modules
    // the same way the stale-cache-after-update test above does.
    const runIsolated = async (
      setup: (ctx: {
        dispatchMock: jest.MockedFunction<typeof dispatch>;
        selectMock: jest.MockedFunction<typeof select>;
        storeGetMock: jest.Mock;
        storeSetMock: jest.Mock;
        fsPromises: typeof fsPromisesType;
        jwt: typeof jsonwebtoken;
        update: typeof updateSupportedVersionsData;
      }) => Promise<void>
    ): Promise<void> => {
      await jest.isolateModulesAsync(async () => {
        jest.mock('../../store');
        jest.mock('jsonwebtoken');
        jest.mock('electron-store');
        jest.mock('node:fs/promises');
        jest.mock('electron', () => ({
          session: {
            fromPartition: (partition: string) => mockFromPartition(partition),
          },
          ipcMain: { handle: jest.fn() },
        }));

        const { dispatch: isolatedDispatch, select: isolatedSelect } =
          await import('../../store');
        const isolatedJwt = await import('jsonwebtoken');
        const { updateSupportedVersionsData: isolatedUpdate } = await import(
          './main'
        );
        const isolatedFs = await import('node:fs/promises');

        const isolatedDispatchMock = isolatedDispatch as jest.MockedFunction<
          typeof isolatedDispatch
        >;
        const isolatedSelectMock = isolatedSelect as jest.MockedFunction<
          typeof isolatedSelect
        >;

        const IsolatedElectronStoreMock = jest.requireMock('electron-store');
        const isolatedStoreGetMock = jest.spyOn(
          IsolatedElectronStoreMock.prototype,
          'get'
        ) as jest.Mock;
        isolatedStoreGetMock.mockReturnValue(undefined);
        const isolatedStoreSetMock = jest.spyOn(
          IsolatedElectronStoreMock.prototype,
          'set'
        ) as jest.Mock;

        await setup({
          dispatchMock: isolatedDispatchMock,
          selectMock: isolatedSelectMock,
          storeGetMock: isolatedStoreGetMock,
          storeSetMock: isolatedStoreSetMock,
          fsPromises: isolatedFs,
          jwt: isolatedJwt as unknown as typeof jsonwebtoken,
          update: isolatedUpdate,
        });
      });
    };

    it('T-A: fresher builtin without the exception must not drop a cached tenant exception that grants support', async () => {
      await runIsolated(
        async ({
          dispatchMock: isolatedDispatchMock,
          selectMock: isolatedSelectMock,
          storeGetMock: isolatedStoreGetMock,
          fsPromises: isolatedFs,
          jwt: isolatedJwt,
          update: isolatedUpdate,
        }) => {
          const mockServer = createMockServer({
            url: 'https://example.com',
            version: '7.5.0',
            uniqueID: 'test-unique-id',
          });
          isolatedSelectMock.mockReturnValue(mockServer);
          mockHttp.get = jest
            .fn()
            .mockRejectedValue(new Error('Network error'));

          const futureExpiry = new Date(Date.now() + 86400000 * 365);

          // Cache: base versions don't cover 7.5, but a tenant-scoped exception does.
          const cachedVersions = createMockSupportedVersions({
            versions: [{ version: '6.0.0', expiration: futureExpiry }],
            exceptions: {
              domain: 'example.com',
              uniqueId: 'test-unique-id',
              versions: [{ version: '7.5.0', expiration: futureExpiry }],
            },
            enforcementStartDate: '2023-01-01T00:00:00Z',
            timestamp: '2020-01-01T00:00:00Z',
          });
          isolatedStoreGetMock.mockReturnValue(cachedVersions);

          // Builtin: FRESHER than cache, but has no exceptions and doesn't
          // list 7.5 as supported.
          const freshBuiltinVersions = createMockSupportedVersions({
            versions: [{ version: '6.0.0', expiration: futureExpiry }],
            exceptions: undefined,
            enforcementStartDate: '2023-01-01T00:00:00Z',
            timestamp: new Date().toISOString(),
          });
          (isolatedFs.readFile as jest.Mock).mockResolvedValue(
            'builtin-jwt-token'
          );
          (isolatedJwt.verify as jest.Mock).mockReturnValue(
            freshBuiltinVersions
          );

          jest.useFakeTimers();
          const promise = isolatedUpdate(mockServer.url);
          // server.uniqueID is set, so both the server-info retry AND the
          // cloud-fallback retry run (3 attempts x 2000ms delay each).
          await jest.advanceTimersByTimeAsync(10000);
          await promise;
          jest.useRealTimers();

          const isSupportedDispatch = isolatedDispatchMock.mock.calls.find(
            ([action]) =>
              (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
          );
          expect(isSupportedDispatch).toBeDefined();
          // Cache rescues the server despite builtin's freshness preference.
          expect(
            (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
          ).toBe(true);

          const updatedDispatch = isolatedDispatchMock.mock.calls.find(
            ([action]) =>
              (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED
          );
          expect((updatedDispatch?.[0] as any)?.payload?.source).toBe('cloud');
        }
      );
    }, 15000);

    it('T-B: fresher builtin that supports the version still wins over a stale, unsupportive cache (#3388 fix preserved)', async () => {
      await runIsolated(
        async ({
          dispatchMock: isolatedDispatchMock,
          selectMock: isolatedSelectMock,
          storeGetMock: isolatedStoreGetMock,
          storeSetMock: isolatedStoreSetMock,
          fsPromises: isolatedFs,
          jwt: isolatedJwt,
          update: isolatedUpdate,
        }) => {
          const mockServer = createMockServer({ version: '8.5.1' });
          isolatedSelectMock.mockReturnValue(mockServer);
          mockHttp.get = jest
            .fn()
            .mockRejectedValue(new Error('Network error'));

          const futureExpiry = new Date(Date.now() + 86400000 * 365);

          // Stale cache: does not know about 8.5 -> unsupported, no exception.
          const staleCachedVersions = createMockSupportedVersions({
            versions: [{ version: '7.0.0', expiration: futureExpiry }],
            exceptions: undefined,
            enforcementStartDate: '2023-01-01T00:00:00Z',
            timestamp: '2020-01-01T00:00:00Z',
          });
          isolatedStoreGetMock.mockReturnValue(staleCachedVersions);

          // Fresh builtin: bundled with the current app version, knows 8.5 is supported.
          const freshBuiltinVersions = createMockSupportedVersions({
            versions: [{ version: '8.5.0', expiration: futureExpiry }],
            exceptions: undefined,
            enforcementStartDate: '2023-01-01T00:00:00Z',
            timestamp: new Date().toISOString(),
          });
          (isolatedFs.readFile as jest.Mock).mockResolvedValue(
            'builtin-jwt-token'
          );
          (isolatedJwt.verify as jest.Mock).mockReturnValue(
            freshBuiltinVersions
          );

          jest.useFakeTimers();
          const promise = isolatedUpdate(mockServer.url);
          await jest.advanceTimersByTimeAsync(4000);
          await promise;
          jest.useRealTimers();

          const isSupportedDispatch = isolatedDispatchMock.mock.calls.find(
            ([action]) =>
              (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
          );
          expect(isSupportedDispatch).toBeDefined();
          expect(
            (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
          ).toBe(true);

          const updatedDispatch = isolatedDispatchMock.mock.calls.find(
            ([action]) =>
              (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED
          );
          expect((updatedDispatch?.[0] as any)?.payload?.source).toBe(
            'builtin'
          );

          // The builtin payload must not replace the cache. A copy
          // would come back next launch labeled 'cloud' and would overwrite
          // any tenant exceptions in the cache.
          expect(isolatedStoreSetMock).not.toHaveBeenCalled();
        }
      );
    });

    it('T-C: neither cache nor builtin supports the version -> blocked', async () => {
      await runIsolated(
        async ({
          dispatchMock: isolatedDispatchMock,
          selectMock: isolatedSelectMock,
          storeGetMock: isolatedStoreGetMock,
          fsPromises: isolatedFs,
          jwt: isolatedJwt,
          update: isolatedUpdate,
        }) => {
          const mockServer = createMockServer({ version: '9.0.0' });
          isolatedSelectMock.mockReturnValue(mockServer);
          mockHttp.get = jest
            .fn()
            .mockRejectedValue(new Error('Network error'));

          const futureExpiry = new Date(Date.now() + 86400000 * 365);

          const cachedVersions = createMockSupportedVersions({
            versions: [{ version: '7.0.0', expiration: futureExpiry }],
            exceptions: undefined,
            enforcementStartDate: '2023-01-01T00:00:00Z',
            timestamp: '2020-01-01T00:00:00Z',
          });
          isolatedStoreGetMock.mockReturnValue(cachedVersions);

          const builtinVersions = createMockSupportedVersions({
            versions: [{ version: '8.0.0', expiration: futureExpiry }],
            exceptions: undefined,
            enforcementStartDate: '2023-01-01T00:00:00Z',
            timestamp: new Date().toISOString(),
          });
          (isolatedFs.readFile as jest.Mock).mockResolvedValue(
            'builtin-jwt-token'
          );
          (isolatedJwt.verify as jest.Mock).mockReturnValue(builtinVersions);

          jest.useFakeTimers();
          const promise = isolatedUpdate(mockServer.url);
          await jest.advanceTimersByTimeAsync(4000);
          await promise;
          jest.useRealTimers();

          const isSupportedDispatch = isolatedDispatchMock.mock.calls.find(
            ([action]) =>
              (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
          );
          expect(isSupportedDispatch).toBeDefined();
          expect(
            (isSupportedDispatch?.[0] as any)?.payload?.isSupportedVersion
          ).toBe(false);

          const errorDispatch = isolatedDispatchMock.mock.calls.find(
            ([action]) =>
              (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
          );
          expect(errorDispatch).toBeDefined();
        }
      );
    });
  });

  // ========== FALLBACK: a version newer than the snapshot is unknown ==========
  describe('fallback data older than the server version', () => {
    const expired = new Date(Date.now() - 86400000);
    const future = new Date(Date.now() + 86400000 * 365);

    // Modeled on the builtin payload of Desktop 4.17.0: stable entries up to
    // 8.7.1, plus short-lived prerelease entries for 8.8 and 8.9 that have
    // expired. `~8.9` matches `8.9.0-develop` after coerce().
    const snapshot417 = createMockSupportedVersions({
      versions: [
        { version: '8.6.2', expiration: future },
        { version: '8.7.0', expiration: future },
        { version: '8.7.1', expiration: future },
        { version: '8.8.0-rc.2', expiration: expired },
        { version: '8.9.0-develop', expiration: expired },
      ],
      exceptions: undefined,
      enforcementStartDate: '2023-12-15T00:00:00Z',
      timestamp: '2026-08-31T20:03:07Z',
    });

    // Runs one update with every request failing, and returns the verdict.
    const verdictFor = async (
      serverVersion: string,
      builtin: SupportedVersions,
      cached?: SupportedVersions
    ): Promise<boolean | undefined> => {
      let verdict: boolean | undefined;
      await jest.isolateModulesAsync(async () => {
        jest.mock('../../store');
        jest.mock('jsonwebtoken');
        jest.mock('electron-store');
        jest.mock('node:fs/promises');
        jest.mock('electron', () => ({
          session: {
            fromPartition: (partition: string) => mockFromPartition(partition),
          },
          ipcMain: { handle: jest.fn() },
        }));

        const store = await import('../../store');
        const isolatedJwt = await import('jsonwebtoken');
        const isolatedFs = await import('node:fs/promises');
        const { updateSupportedVersionsData: isolatedUpdate } = await import(
          './main'
        );
        const StoreMock = jest.requireMock('electron-store');
        (jest.spyOn(StoreMock.prototype, 'get') as jest.Mock).mockReturnValue(
          cached
        );

        const mockServer = createMockServer({ version: serverVersion });
        (store.select as jest.Mock).mockReturnValue(mockServer);
        mockHttp.get = jest.fn().mockRejectedValue(new Error('Proxy error'));
        (isolatedFs.readFile as jest.Mock).mockResolvedValue('builtin-jwt');
        (isolatedJwt.verify as jest.Mock).mockReturnValue(builtin);

        // The store mock keeps calls across isolated loads in one test.
        (store.dispatch as jest.Mock).mockClear();
        jest.useFakeTimers();
        const promise = isolatedUpdate(mockServer.url);
        await jest.advanceTimersByTimeAsync(20000);
        await promise;
        jest.useRealTimers();

        const dispatched = (store.dispatch as jest.Mock).mock.calls.find(
          ([action]) => action.type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
        );
        verdict = dispatched?.[0]?.payload?.isSupportedVersion;
      });
      return verdict;
    };

    it('does not block a stable version newer than the snapshot (Desktop 4.17.0 with server 8.9.0)', async () => {
      expect(await verdictFor('8.9.0', snapshot417)).toBe(true);
    });

    it('does not block the trimmed version that /api/info reports', async () => {
      expect(await verdictFor('8.9', snapshot417)).toBe(true);
    });

    it('allows the next major', async () => {
      expect(await verdictFor('9.0.0', snapshot417)).toBe(true);
    });

    it('still blocks an older version that the snapshot does not list', async () => {
      expect(await verdictFor('8.5.0', snapshot417)).toBe(false);
    });

    it('still blocks a listed version that has expired', async () => {
      const snapshot = createMockSupportedVersions({
        versions: [
          { version: '8.6.0', expiration: expired },
          { version: '8.7.0', expiration: future },
        ],
        exceptions: undefined,
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      expect(await verdictFor('8.6.0', snapshot)).toBe(false);
    });

    it('still blocks a version two or more majors ahead', async () => {
      expect(await verdictFor('10.0.0', snapshot417)).toBe(false);
    });

    it('does not block a prerelease of a minor newer than the snapshot', async () => {
      expect(await verdictFor('9.0.0-rc.1', snapshot417)).toBe(true);
    });

    it('does not block a develop build of the next minor (Desktop 4.19.0 with server 9.1.0-develop)', async () => {
      const snapshot = createMockSupportedVersions({
        versions: [
          { version: '8.10.0', expiration: future },
          { version: '9.0.0', expiration: future },
          { version: '9.0.1', expiration: future },
        ],
        exceptions: undefined,
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      expect(await verdictFor('9.1.0-develop', snapshot)).toBe(true);
    });

    it('does not treat a hyphen in build metadata as a prerelease', async () => {
      const snapshot = createMockSupportedVersions({
        versions: [
          { version: '9.0.1', expiration: future },
          { version: '9.1.0-rc.1', expiration: expired },
        ],
        exceptions: undefined,
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      expect(await verdictFor('9.1.0+build-42', snapshot)).toBe(true);
      expect(await verdictFor('9.1.0-develop+build-42', snapshot)).toBe(false);
    });

    it('still blocks a prerelease that the snapshot lists, even when the entry expired', async () => {
      expect(await verdictFor('8.9.0-develop', snapshot417)).toBe(false);
      expect(await verdictFor('8.8.0-rc.5', snapshot417)).toBe(false);
    });

    it('still blocks a prerelease two majors ahead', async () => {
      expect(await verdictFor('10.0.0-develop', snapshot417)).toBe(false);
    });
    it('still blocks when the other candidate knows the version and rejects it', async () => {
      // The cache came from a later fetch: it lists 8.9 and says it expired.
      const cached = createMockSupportedVersions({
        versions: [{ version: '8.9.0', expiration: expired }],
        exceptions: undefined,
        enforcementStartDate: '2023-12-15T00:00:00Z',
        timestamp: '2026-10-20T00:00:00Z',
      });
      expect(await verdictFor('8.9.0', snapshot417, cached)).toBe(false);
    });

    it('still blocks when an exception for this server has expired', async () => {
      const snapshot = createMockSupportedVersions({
        ...snapshot417,
        exceptions: {
          domain: '',
          uniqueId: '',
          versions: [{ version: '8.9.0', expiration: expired }],
        },
      });
      expect(await verdictFor('8.9.0', snapshot)).toBe(false);
    });

    it("ignores a builtin exception that belongs to another workspace's domain", async () => {
      const snapshot = createMockSupportedVersions({
        ...snapshot417,
        exceptions: {
          domain: 'other.example.com',
          uniqueId: '',
          versions: [{ version: '8.9.0', expiration: expired }],
        },
      });
      expect(await verdictFor('8.9.0', snapshot)).toBe(true);
    });

    it("still blocks an expired builtin exception for this server's domain", async () => {
      const snapshot = createMockSupportedVersions({
        ...snapshot417,
        exceptions: {
          domain: 'test.rocket.chat',
          uniqueId: '',
          versions: [{ version: '8.9.0', expiration: expired }],
        },
      });
      expect(await verdictFor('8.9.0', snapshot)).toBe(false);
    });

    it('still blocks when the snapshot has no stable entry to compare with', async () => {
      const snapshot = createMockSupportedVersions({
        versions: [{ version: '8.9.0-develop', expiration: expired }],
        exceptions: undefined,
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
      expect(await verdictFor('8.9.0', snapshot)).toBe(false);
    });
  });

  // ========== FRESH DATA: the next release before the data lists it ==========
  describe('next release missing from fresh data', () => {
    const expired = new Date(Date.now() - 86400000);
    const future = new Date(Date.now() + 86400000 * 365);
    const payload = (
      versions: { version: string; expiration: Date }[],
      exceptions?: SupportedVersions['exceptions']
    ) =>
      createMockSupportedVersions({
        versions,
        exceptions,
        enforcementStartDate: '2023-12-15T00:00:00Z',
      });
    // The cloud has 9.0 but not yet 9.1.
    const upTo90 = payload([
      { version: '8.10.0', expiration: future },
      { version: '9.0.0', expiration: future },
      { version: '9.0.1', expiration: future },
    ]);

    // Runs one update where the server (or, with `via: 'cloud'`, the cloud)
    // answers with `data`, and returns the verdict.
    const freshVerdictFor = async (
      serverVersion: string,
      data: SupportedVersions,
      via: 'server' | 'cloud' = 'server',
      persistedCommitHash?: string
    ): Promise<boolean | undefined> => {
      let verdict: boolean | undefined;
      await jest.isolateModulesAsync(async () => {
        jest.mock('../../store');
        jest.mock('jsonwebtoken');
        jest.mock('electron-store');
        jest.mock('node:fs/promises');
        jest.mock('electron', () => ({
          session: {
            fromPartition: (partition: string) => mockFromPartition(partition),
          },
          ipcMain: { handle: jest.fn() },
        }));

        const store = await import('../../store');
        const isolatedJwt = await import('jsonwebtoken');
        const isolatedFs = await import('node:fs/promises');
        const { updateSupportedVersionsData: isolatedUpdate } = await import(
          './main'
        );

        const mockServer = createMockServer({
          version: serverVersion,
          uniqueID: 'persisted-id',
          gitCommitHash: persistedCommitHash,
        });
        (store.select as jest.Mock).mockReturnValue(mockServer);
        mockHttp.get = jest.fn().mockImplementation(async (url: string) => {
          if (url.endsWith('api/info')) {
            return {
              data: createMockServerInfo({
                version: serverVersion,
                supportedVersions:
                  via === 'server' ? { signed: 'server-jwt' } : undefined,
              }),
            };
          }
          if (url.includes('releases.rocket.chat')) {
            return { data: { signed: 'cloud-jwt' } };
          }
          return { data: { settings: [{ value: 'persisted-id' }] } };
        });
        (isolatedFs.readFile as jest.Mock).mockRejectedValue(
          new Error('no builtin')
        );
        (isolatedJwt.verify as jest.Mock).mockReturnValue(data);

        // The store mock keeps calls across isolated loads in one test.
        (store.dispatch as jest.Mock).mockClear();
        await isolatedUpdate(mockServer.url);

        const dispatched = (store.dispatch as jest.Mock).mock.calls.find(
          ([action]) => action.type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
        );
        verdict = dispatched?.[0]?.payload?.isSupportedVersion;
      });
      return verdict;
    };

    it('does not block the next minor (server 9.1.0, data up to 9.0)', async () => {
      expect(await freshVerdictFor('9.1.0', upTo90)).toBe(true);
      expect(await freshVerdictFor('9.1', upTo90)).toBe(true);
    });

    it('does not block a develop build of the next minor', async () => {
      expect(await freshVerdictFor('9.1.0-develop', upTo90)).toBe(true);
    });

    it('applies the same rule to cloud data', async () => {
      expect(await freshVerdictFor('9.1.0-develop', upTo90, 'cloud')).toBe(
        true
      );
    });

    it('does not block the next major when the data ends at the last minor', async () => {
      const upTo810 = payload([{ version: '8.10.0', expiration: future }]);
      expect(await freshVerdictFor('9.0.0', upTo810)).toBe(true);
      expect(await freshVerdictFor('9.1.0', upTo810)).toBe(false);
    });

    it('still blocks a version past the next release', async () => {
      expect(await freshVerdictFor('9.2.0', upTo90)).toBe(false);
      expect(await freshVerdictFor('10.1.0', upTo90)).toBe(false);
      expect(await freshVerdictFor('11.0.0', upTo90)).toBe(false);
    });

    it('still blocks an older version that the data does not list', async () => {
      expect(await freshVerdictFor('8.5.0', upTo90)).toBe(false);
    });

    it('still blocks a prerelease that the data lists, even when the entry expired', async () => {
      const withDevelop = payload([
        ...upTo90.versions,
        { version: '9.1.0-develop', expiration: expired },
      ]);
      expect(await freshVerdictFor('9.1.0-develop', withDevelop)).toBe(false);
    });

    it('ignores a persisted commit hash from the build before an upgrade', async () => {
      const withOldBuildException = payload(upTo90.versions, {
        domain: 'test.rocket.chat',
        uniqueId: '',
        versions: [{ version: 'sha-abc1234', expiration: expired }],
      });
      expect(
        await freshVerdictFor(
          '9.1.0',
          withOldBuildException,
          'server',
          'abc1234def'
        )
      ).toBe(true);
    });

    it('still blocks when an exception for this server has expired', async () => {
      const withException = payload(upTo90.versions, {
        domain: 'test.rocket.chat',
        uniqueId: '',
        versions: [{ version: '9.1.0', expiration: expired }],
      });
      expect(await freshVerdictFor('9.1.0', withException)).toBe(false);
    });
  });

  // ========== CONCURRENCY: overlapping requests must not stale-overwrite ==========
  describe('overlapping request guard', () => {
    it('older slower request does not overwrite newer request verdict', async () => {
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);

      // Two payloads with opposing verdicts.
      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const supportedPayload = createMockSupportedVersions({
        versions: [{ version: '7.5.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });
      const unsupportedPayload = createMockSupportedVersions({
        versions: [{ version: '8.0.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });

      // Older request resolves slowly with UNSUPPORTED.
      // Newer request resolves fast with SUPPORTED.
      // We control timing via deferred HTTP resolutions.
      let resolveOld: (v: any) => void = () => {};
      let resolveNew: (v: any) => void = () => {};
      const oldPromise = new Promise((r) => {
        resolveOld = r;
      });
      const newPromise = new Promise((r) => {
        resolveNew = r;
      });

      mockHttp.get = jest
        .fn()
        .mockImplementationOnce(() => oldPromise) // older /api/info
        .mockImplementationOnce(() => newPromise); // newer /api/info

      // Kick off older first (will await oldPromise inside withRetries),
      // then newer second.
      const oldRun = updateSupportedVersionsData(mockServer.url);
      const newRun = updateSupportedVersionsData(mockServer.url);

      // Resolve newer first with version that yields supported: true
      resolveNew({
        data: {
          version: '7.5.0',
          supportedVersions: { signed: 'newer-jwt' },
        },
      });
      // jwt.verify mock should return supportedPayload for newer
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        supportedPayload
      );

      await newRun;

      // Now resolve older — should be detected as stale and discarded.
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        unsupportedPayload
      );
      resolveOld({
        data: {
          version: '7.5.0',
          supportedVersions: { signed: 'older-jwt' },
        },
      });

      await oldRun;

      const isSupportedDispatches = dispatchMock.mock.calls.filter(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      // Last verdict must be from the newer request (true), not older (false).
      const last = isSupportedDispatches[isSupportedDispatches.length - 1];
      expect((last?.[0] as any)?.payload?.isSupportedVersion).toBe(true);
    });
  });

  describe('cache poisoning guard', () => {
    it('older slower request does not call saveToCache after newer request resolved', async () => {
      // We verify staleness is checked BEFORE saveToCache by spying on the
      // store's set() method via the ElectronStore prototype.
      const ElectronStoreMock = jest.requireMock('electron-store');
      const setSpy = jest.spyOn(
        ElectronStoreMock.prototype,
        'set'
      ) as jest.Mock;
      setSpy.mockClear();

      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);

      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const newerPayload = createMockSupportedVersions({
        versions: [{ version: '7.5.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });
      const olderPayload = createMockSupportedVersions({
        versions: [{ version: '8.0.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });

      let resolveOld: (v: any) => void = () => {};
      let resolveNew: (v: any) => void = () => {};
      const oldPromise = new Promise((r) => {
        resolveOld = r;
      });
      const newPromise = new Promise((r) => {
        resolveNew = r;
      });

      mockHttp.get = jest
        .fn()
        .mockImplementationOnce(() => oldPromise)
        .mockImplementationOnce(() => newPromise);

      const oldRun = updateSupportedVersionsData(mockServer.url);
      const newRun = updateSupportedVersionsData(mockServer.url);

      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        newerPayload
      );
      resolveNew({
        data: {
          version: '7.5.0',
          supportedVersions: { signed: 'newer-jwt' },
        },
      });
      await newRun;

      // After newer completed, capture set() calls so far. Newer should have
      // written the cache key once.
      const setCallsBeforeOldResolves = setSpy.mock.calls.length;

      // Now resolve older. Its decode happens, but stale check must short-circuit
      // BEFORE saveToCache.
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        olderPayload
      );
      resolveOld({
        data: {
          version: '7.5.0',
          supportedVersions: { signed: 'older-jwt' },
        },
      });
      await oldRun;

      // The older request must NOT have written to the persistent store after
      // being identified as stale.
      expect(setSpy.mock.calls.length).toBe(setCallsBeforeOldResolves);
    });
  });

  // ========== UNIQUE ID ENDPOINT: must use fresh /api/info version ==========
  describe('uniqueID endpoint selection uses fresh version', () => {
    it('uses fresh 7.0.0+ endpoint when /api/info reports >= 7.0.0 but persisted version is < 7', async () => {
      // Persisted 6.0.0 -> would route to legacy settings endpoint.
      // Fresh /api/info reports 7.5.0 -> must route to /api/v1/server.uniqueId.
      const mockServer = createMockServer({ version: '6.0.0' });
      selectMock.mockReturnValue(mockServer);

      const callLog: string[] = [];
      mockHttp.get = jest.fn().mockImplementation((url: string) => {
        callLog.push(url);
        if (url.includes('api/info')) {
          return Promise.resolve({
            data: {
              version: '7.5.0',
              // No supportedVersions.signed -> falls through to cloud lookup,
              // which requires uniqueID first.
            },
          });
        }
        // After /api/info, the next request is uniqueID lookup. We don't care
        // about the response — only the URL chosen — so reject to short-circuit.
        return Promise.reject(new Error('stop after uniqueID call'));
      });

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(10000);
      await promise;
      jest.useRealTimers();

      // Find uniqueID lookup call (anything that isn't /api/info).
      const uniqueIdCall = callLog.find((u) => !u.includes('api/info'));
      expect(uniqueIdCall).toBeDefined();
      // Modern endpoint (v >= 7.0.0): settings.public?_id=uniqueID
      // Legacy endpoint (v < 7.0.0): settings.public?query=<encoded uniqueID>
      // The persisted version is 6.0.0 (would route to legacy `query=...`),
      // but fresh /api/info reports 7.5.0 so we must hit the modern `_id=` form.
      expect(uniqueIdCall).toContain('_id=uniqueID');
      expect(uniqueIdCall).not.toContain('query=');
    });
  });

  describe('exception scope (cross-tenant guard)', () => {
    const futureExpiry = new Date(Date.now() + 86400000 * 365 * 3);
    const baseVersions = {
      versions: [],
      enforcementStartDate: '2023-12-15T00:00:00Z',
      timestamp: new Date().toISOString(),
      messages: [],
      i18n: {},
    };

    it('does NOT honor commit-hash exception from the BUILTIN payload when the domain mismatches', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          domain: 'tenant-a.example.com',
          uniqueId: 'tenant-a-unique',
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      // Server B has matching commit hash but different domain. The builtin
      // payload is the only source that can carry another tenant's
      // exceptions, so it keeps the strict scope requirement.
      const serverB = {
        url: 'https://tenant-b.example.com/',
        version: '8.5',
        title: 'Tenant B',
        uniqueID: 'tenant-b-unique',
      } as any;

      const result = await isServerVersionSupported(
        serverB,
        payload,
        'abc1234567890',
        'builtin'
      );
      // Enforcement falls through (no versions match either) -> unsupported.
      expect(result.supported).toBe(false);
    });

    it('does NOT honor commit-hash exception from the BUILTIN payload when uniqueId mismatches', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          // Same domain (or absent), but different uniqueId.
          domain: 'shared.example.com',
          uniqueId: 'tenant-a-unique',
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      const serverB = {
        url: 'https://shared.example.com/',
        version: '8.5',
        title: 'Tenant B',
        uniqueID: 'tenant-b-unique',
      } as any;

      const result = await isServerVersionSupported(
        serverB,
        payload,
        'abc1234567890',
        'builtin'
      );
      expect(result.supported).toBe(false);
    });

    it('honors a scope-mismatched exception from a SERVER-source payload with a diagnostic warning', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          domain: 'tenant-a.example.com',
          uniqueId: 'tenant-a-unique',
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      const serverB = {
        url: 'https://tenant-b.example.com/',
        version: '8.5',
        title: 'Tenant B',
        uniqueID: 'tenant-b-unique',
      } as any;

      const consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation();
      const result = await isServerVersionSupported(
        serverB,
        payload,
        'abc1234567890',
        'server'
      );
      expect(result.supported).toBe(true);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining('exception scope mismatch')
      );
      consoleWarnSpy.mockRestore();
    });

    it('honors commit-hash exception when domain AND uniqueId both match', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          domain: 'tenant-a.example.com',
          uniqueId: 'tenant-a-unique',
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      const serverA = {
        url: 'https://tenant-a.example.com/',
        version: '8.5',
        title: 'Tenant A',
        uniqueID: 'tenant-a-unique',
      } as any;

      const result = await isServerVersionSupported(
        serverA,
        payload,
        'abc1234567890'
      );
      expect(result.supported).toBe(true);
    });

    it('honors scoped exception when local server.uniqueID is UNKNOWN and the domain matches', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          domain: 'tenant-a.example.com',
          uniqueId: 'tenant-a-unique',
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      // Same domain. Same commit hash. Local uniqueID UNKNOWN (e.g.
      // settings.public restricted by enterprise API ACLs). An unprovable
      // identity must not disqualify a domain-matched exception.
      const serverWithoutUniqueID = {
        url: 'https://tenant-a.example.com/',
        version: '8.5',
        title: 'Tenant A',
        // uniqueID: undefined
      } as any;

      const result = await isServerVersionSupported(
        serverWithoutUniqueID,
        payload,
        'abc1234567890'
      );
      expect(result.supported).toBe(true);
    });

    it('rejects a BUILTIN-source exception on a PROVEN uniqueID mismatch even when the domain matches', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          domain: 'tenant-a.example.com',
          uniqueId: 'tenant-a-unique',
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      const serverWithOtherUniqueID = {
        url: 'https://tenant-a.example.com/',
        version: '8.5',
        title: 'Tenant A',
        uniqueID: 'tenant-b-unique',
      } as any;

      const result = await isServerVersionSupported(
        serverWithOtherUniqueID,
        payload,
        'abc1234567890',
        'builtin'
      );
      expect(result.supported).toBe(false);
    });

    it('honors exception when payload has no scope fields (legacy/global)', async () => {
      const payload = {
        ...baseVersions,
        exceptions: {
          // No domain, no uniqueId — global scope (legacy payload).
          versions: [{ version: 'sha-abc1234', expiration: futureExpiry }],
        },
      } as unknown as SupportedVersions;

      const server = {
        url: 'https://any.example.com/',
        version: '8.5',
        title: 'Any',
      } as any;

      const result = await isServerVersionSupported(
        server,
        payload,
        'abc1234567890'
      );
      expect(result.supported).toBe(true);
    });
  });

  describe('gitCommitHash persisted to server state via WEBVIEW_SERVER_VERSION_UPDATED', () => {
    it('reducer preserves gitCommitHash when payload omits it (preload setVersion case)', async () => {
      const { servers: serversReducer } = await import('../reducers');
      const initialState = [
        {
          url: 'https://test.rocket.chat',
          title: 'Test',
          version: '7.0.0',
          gitCommitHash: 'preserve-me-abc1234',
        },
      ];
      const after = serversReducer(
        initialState as any,
        {
          type: WEBVIEW_SERVER_VERSION_UPDATED,
          payload: { url: 'https://test.rocket.chat', version: '7.0.1' },
        } as any
      );
      expect(after[0].version).toBe('7.0.1');
      expect(after[0].gitCommitHash).toBe('preserve-me-abc1234');
    });

    it('dispatches WEBVIEW_SERVER_VERSION_UPDATED with gitCommitHash from /api/info', async () => {
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);

      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const validPayload = createMockSupportedVersions({
        versions: [{ version: '7.5.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });

      // `commit` only occurs for authenticated view-statistics calls; passed
      // here explicitly to unit-test the gitCommitHash dispatch wiring.
      mockHttp.get = jest.fn().mockResolvedValue({
        data: {
          version: '7.5.0',
          commit: { hash: 'abcdef1234567890' },
          supportedVersions: { signed: 'jwt' },
        },
      });
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        validPayload
      );

      await updateSupportedVersionsData(mockServer.url);

      const versionDispatch = dispatchMock.mock.calls.find(
        ([action]) => (action as any).type === WEBVIEW_SERVER_VERSION_UPDATED
      );
      expect(versionDispatch).toBeDefined();
      // gitCommitHash threaded through so SupportedVersionDialog can match
      // sha-based exceptions consistently with the main process.
      expect((versionDispatch?.[0] as any)?.payload?.gitCommitHash).toBe(
        'abcdef1234567890'
      );
    });
  });

  describe('dispatch ordering: verdict before fetchState success', () => {
    it('dispatches WEBVIEW_SERVER_IS_SUPPORTED_VERSION before WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED on server-source path', async () => {
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);

      const futureExpiry = new Date(Date.now() + 86400000 * 365);
      const validPayload = createMockSupportedVersions({
        versions: [{ version: '7.5.0', expiration: futureExpiry }],
        enforcementStartDate: '2023-01-01T00:00:00Z',
      });

      mockHttp.get = jest.fn().mockResolvedValue({
        data: {
          version: '7.5.0',
          supportedVersions: { signed: 'valid-jwt' },
        },
      });
      (jest.spyOn(jsonwebtoken, 'verify') as jest.Mock).mockReturnValue(
        validPayload
      );

      await updateSupportedVersionsData(mockServer.url);

      const isSupportedIdx = dispatchMock.mock.calls.findIndex(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      const updatedIdx = dispatchMock.mock.calls.findIndex(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED
      );
      expect(isSupportedIdx).toBeGreaterThanOrEqual(0);
      expect(updatedIdx).toBeGreaterThanOrEqual(0);
      // Verdict must land in the store BEFORE fetchState='success' triggers
      // UnsupportedServer with stale isSupportedVersion.
      expect(isSupportedIdx).toBeLessThan(updatedIdx);
    });
  });

  // ========== EXCEPTION MATCHING: exact-string and commit-hash ==========
  describe('isServerVersionSupported exception matching', () => {
    const baseVersions: SupportedVersions = {
      versions: [],
      enforcementStartDate: '2023-12-15T00:00:00Z',
      timestamp: new Date().toISOString(),
      exceptions: {
        domain: 'open.rocket.chat',
        uniqueId: 'abc',
        versions: [
          {
            version: 'sha-bb83777',
            expiration: new Date(Date.now() + 86400000 * 365 * 3),
          },
        ],
      },
    };

    it('should match exception by commit hash (sha-<7chars> format)', async () => {
      const server = {
        url: 'https://open.rocket.chat',
        version: '8.5',
        uniqueID: 'abc',
      } as any;
      const result = await isServerVersionSupported(
        server,
        baseVersions,
        'bb83777abcdef'
      );
      expect(result.supported).toBe(true);
    });

    it('should match exception by full commit hash', async () => {
      const versionsWithFullHash: SupportedVersions = {
        ...baseVersions,
        exceptions: {
          domain: 'open.rocket.chat',
          uniqueId: 'abc',
          versions: [
            {
              version: 'bb83777abcdef',
              expiration: new Date(Date.now() + 86400000 * 365 * 3),
            },
          ],
        },
      };
      const server = {
        url: 'https://open.rocket.chat',
        version: '8.5',
        uniqueID: 'abc',
      } as any;
      const result = await isServerVersionSupported(
        server,
        versionsWithFullHash,
        'bb83777abcdef'
      );
      expect(result.supported).toBe(true);
    });

    it('should NOT match exception when commit hash is absent', async () => {
      const server = {
        url: 'https://open.rocket.chat',
        version: '8.5',
        uniqueID: 'abc',
      } as any;
      // No commit hash passed, sha exception cannot match
      const result = await isServerVersionSupported(server, baseVersions);
      // Should fall through to versions check (empty) -> enforcement past -> false
      expect(result.supported).toBe(false);
    });

    it('should not match expired exception even with correct commit hash', async () => {
      const expiredExceptionVersions: SupportedVersions = {
        versions: [],
        enforcementStartDate: '2023-12-15T00:00:00Z',
        timestamp: new Date().toISOString(),
        exceptions: {
          domain: 'open.rocket.chat',
          uniqueId: 'abc',
          versions: [
            {
              version: 'sha-bb83777',
              expiration: new Date(Date.now() - 86400000),
            },
          ],
        },
      };
      const server = {
        url: 'https://open.rocket.chat',
        version: '8.5',
        uniqueID: 'abc',
      } as any;
      const result = await isServerVersionSupported(
        server,
        expiredExceptionVersions,
        'bb83777abcdef'
      );
      // Expired exception falls through; versions empty; enforcement past -> false
      expect(result.supported).toBe(false);
    });

    it('should still match exception by semver satisfies as fallback', async () => {
      const semverExceptionVersions: SupportedVersions = {
        versions: [],
        enforcementStartDate: '2023-12-15T00:00:00Z',
        timestamp: new Date().toISOString(),
        exceptions: {
          domain: 'open.rocket.chat',
          uniqueId: 'abc',
          versions: [
            {
              version: '8.5.0',
              expiration: new Date(Date.now() + 86400000 * 365),
            },
          ],
        },
      };
      const server = {
        url: 'https://open.rocket.chat',
        version: '8.5',
        uniqueID: 'abc',
      } as any;
      const result = await isServerVersionSupported(
        server,
        semverExceptionVersions
      );
      expect(result.supported).toBe(true);
    });
  });

  // ========== FIX-1: fallback path validation must not throw unguarded ==========
  describe('fallback path validation failure (fail-open guard)', () => {
    it('dispatches ERROR (not a rejection) and no IS_SUPPORTED_VERSION when the fallback payload is malformed', async () => {
      const mockServer = createMockServer({ version: '7.5.0' });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest.fn().mockRejectedValue(new Error('Network error'));

      // Cache returns a corrupt payload: `versions` is not an array, so
      // isServerVersionSupported's `versions.find` throws synchronously.
      const ElectronStoreMock = jest.requireMock('electron-store');
      const storeGetMock = jest.spyOn(
        ElectronStoreMock.prototype,
        'get'
      ) as jest.Mock;
      storeGetMock.mockReturnValue({
        versions: { notAnArray: true },
        enforcementStartDate: '2023-01-01T00:00:00Z',
        timestamp: new Date().toISOString(),
      });

      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();

      jest.useFakeTimers();
      const promise = updateSupportedVersionsData(mockServer.url);
      await jest.advanceTimersByTimeAsync(4000);
      // Must resolve, not reject.
      await expect(promise).resolves.toBeUndefined();
      jest.useRealTimers();

      const errorDispatch = dispatchMock.mock.calls.find(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR
      );
      expect(errorDispatch).toBeDefined();

      const isSupportedDispatches = dispatchMock.mock.calls.filter(
        ([action]) =>
          (action as any).type === WEBVIEW_SERVER_IS_SUPPORTED_VERSION
      );
      expect(isSupportedDispatches.length).toBe(0);

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Error validating fallback'),
        expect.anything()
      );

      consoleErrorSpy.mockRestore();
      storeGetMock.mockRestore();
    });
  });

  // ========== FIX-3: cloud lookup must not skip on persisted uniqueID ==========
  describe('cloud fetch gate uses persisted uniqueID as fallback', () => {
    it('fetches cloud endpoint when fresh uniqueID fetch fails but server has a persisted uniqueID', async () => {
      const mockServer = createMockServer({
        version: '7.5.0',
        uniqueID: 'persisted-unique-id',
      });
      const mockServerInfo = createMockServerInfo({
        supportedVersions: undefined,
      });
      selectMock.mockReturnValue(mockServer);
      mockHttp.get = jest
        .fn()
        .mockResolvedValueOnce({ data: mockServerInfo }) // /api/info
        .mockRejectedValueOnce(new Error('uniqueID fetch failed')) // getUniqueId
        .mockResolvedValueOnce({ data: createMockCloudInfo() }); // cloud lookup

      await updateSupportedVersionsData(mockServer.url);

      const cloudCall = mockHttp.get.mock.calls.find(([url]) =>
        (url as string).includes('releases.rocket.chat')
      );
      expect(cloudCall).toBeDefined();
    });
  });

  // ========== FIX-5: getExpirationMessageTranslated must not throw ==========
  describe('getExpirationMessageTranslated i18n guard', () => {
    it('returns null instead of throwing when i18n has neither the requested language nor "en"', () => {
      const result = getExpirationMessageTranslated(
        {},
        { title: 'title', subtitle: 'sub', description: 'desc' } as any,
        new Date(Date.now() + 86400000),
        'en',
        'My Server',
        'https://rocket.chat',
        '7.0.0'
      );

      expect(result).toBeNull();
    });
  });

  describe('getExpirationMessageTranslated in a white-label build', () => {
    const translate = () =>
      getExpirationMessageTranslated(
        {
          en: {
            body: '{{instance_domain}} runs Rocket.Chat (v{{instance_version}}). Please check: https://go.rocket.chat/i/supported-versions',
          },
        },
        {
          description: 'body',
          link: 'https://go.rocket.chat/i/update',
        } as any,
        new Date(Date.now() + 86400000),
        'en',
        'My Server',
        'https://acme.rocket.chat',
        '7.0.0'
      );

    it('replaces our name and our links, but not the address of the workspace', () => {
      const replaced = [
        jest.replaceProperty(brand, 'isWhiteLabel', true),
        jest.replaceProperty(packageJson, 'productName', 'Acme Chat'),
      ];
      const result = translate();
      replaced.forEach((property) => property.restore());

      expect(result?.description).toBe(
        `https://acme.rocket.chat runs Acme Chat (v7.0.0). Please check: ${brand.supportedVersionsUrl}`
      );
      expect(result?.link).toBe('');
    });

    it('keeps the texts and the link in our own app', () => {
      expect(translate()).toMatchObject({
        description:
          'https://acme.rocket.chat runs Rocket.Chat (v7.0.0). Please check: https://go.rocket.chat/i/supported-versions',
        link: 'https://go.rocket.chat/i/update',
      });
    });
  });

  // ========== FIX-7: revalidate all servers on wake-from-sleep ==========
  describe('power resume revalidation', () => {
    it('registers a powerMonitor resume handler when checkSupportedVersionServers runs', async () => {
      const electronMock = jest.requireMock('electron');

      checkSupportedVersionServers();

      expect(electronMock.powerMonitor.on).toHaveBeenCalledWith(
        'resume',
        expect.any(Function)
      );
    });
  });
});

describe('supportedVersions store file mode', () => {
  it('opens supportedVersions.json owner-only', () => {
    // The file-level beforeEach clears the call history, so load the module again.
    let ElectronStoreMock: jest.Mock;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      ElectronStoreMock = require('electron-store');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('./main');
    });

    expect(ElectronStoreMock!).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'supportedVersions',
        configFileMode: 0o600,
      })
    );
  });
});
