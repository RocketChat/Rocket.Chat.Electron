import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Session } from 'electron';
import { ipcMain, powerMonitor, session } from 'electron';
import ElectronStore from 'electron-store';
import jwt from 'jsonwebtoken';
import moment from 'moment';
import { coerce, gt, satisfies } from 'semver';
import semverGte from 'semver/functions/gte';

import { productName } from '../../../package.json';
import {
  ownerOnlyFileMode,
  tightenExistingFile,
} from '../../app/main/ownerOnlyFile';
import brand from '../../brand.json';
import { loggers } from '../../logging/scopes';
import { serializeCertificate } from '../../navigation/serializeCertificate';
import { dispatch, listen, select } from '../../store';
import {
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
  WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
  WEBVIEW_SERVER_VERSION_UPDATED,
  WEBVIEW_READY,
  WEBVIEW_SERVER_UNIQUE_ID_UPDATED,
  WEBVIEW_SERVER_RELOADED,
  SUPPORTED_VERSION_DIALOG_DISMISS,
  WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
  WEBVIEW_GIT_COMMIT_HASH_CHANGED,
} from '../../ui/actions';
import * as urls from '../../urls';
import { redactServerUrl } from '../common';
import type { Server } from '../common';
import type {
  CloudInfo,
  Dictionary,
  Message,
  ServerInfo,
  SupportedVersions,
} from './types';

const publicKey = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvZ/T/RHOr6+yo/iMLUlf
agMiMLFxQR/5Qtc85ykMBvKZqbBGb9zU68VB9n54alrbZG5FdcHkSJXgJIBXF2bk
TGTfBi58JmltZirSWzvXoXnT4ieGNZv+BqnP9zzj9HXOVhVncbRmJPEIJOZfL9AQ
beix3rPgZx3ZepAaoMQnz11dZKDGzkMN75WkTdf324X3DeFgLVmjsYuAcLl/AJMA
uPKSSt0XOQUsfrT7rEqXIrj8rIJcWxIHICMRrwfjw2Qh+3pfIrh7XSzxlW4zCKBN
RpavrrCnpOFRfkC5T9eMKLgyapjufOtbjuzu25N3urBsg6oRFNzsGXWp1C7DwUO2
kwIDAQAB
-----END PUBLIC KEY-----`;

const decodeSupportedVersions = (token: string) =>
  jwt.verify(token, publicKey, { algorithms: ['RS256'] }) as SupportedVersions;

const supportedVersionsStore = new ElectronStore<{
  [key: string]: SupportedVersions;
}>({
  name: 'supportedVersions',
  configFileMode: ownerOnlyFileMode,
});
tightenExistingFile(supportedVersionsStore.path, loggers.servers);

let builtinSupportedVersions: SupportedVersions | undefined;

const getBuiltinSupportedVersions = async (): Promise<
  SupportedVersions | undefined
> => {
  if (builtinSupportedVersions) return builtinSupportedVersions;

  try {
    const filePath = join(__dirname, 'supportedVersions.jwt');
    const encodedToken = await readFile(filePath, 'utf8');
    builtinSupportedVersions = decodeSupportedVersions(encodedToken);
    return builtinSupportedVersions;
  } catch (e) {
    console.error('Error loading supportedVersions.jwt', e);
    return undefined;
  }
};

// Requests go through an Electron session, not a Node HTTP client: the
// session applies the same proxy settings and OS certificate store as the
// webview. A Node client reads the http_proxy/https_proxy variables instead,
// so it failed behind a proxy that the webview did not use, and the check fell
// back to stale builtin data that blocked a supported server.
//
// The app 'certificate-error' event, where the user trusts a certificate,
// fires only for webContents loads. So each check session has a verify proc
// that accepts the certificate the user trusted for the server host. Chromium
// caches each verification result per session, and no API clears that cache.
// So each trust state of a server gets its own in-memory session: trusting or
// removing a certificate starts the next check with an empty cache. The
// webview sessions keep their default verification.
const CERT_OK = 0;
const CERT_REVOKED = -206; // net_error_list.h
const ACCEPT_CERTIFICATE = 0;
const USE_CHROMIUM_RESULT = -3;

const checkSessions = new Map<string, Session>();

const getCheckSession = (serverUrl: string): Session => {
  const { host, hostname, origin } = new URL(serverUrl);
  const readTrusted = (): string | undefined => {
    const trustedCertificates = select(
      ({ trustedCertificates }) => trustedCertificates
    );
    return typeof trustedCertificates?.[host] === 'string'
      ? trustedCertificates[host]
      : undefined;
  };
  const trusted = readTrusted();
  // The session holds no credentials (requests omit cookies and build the
  // Authorization header each time), so the key is the origin without them.
  const partition = `supported-versions:${createHash('sha256')
    .update(`${origin}\n${trusted ?? ''}`)
    .digest('hex')}`;

  const existing = checkSessions.get(partition);
  if (existing) return existing;

  const checkSession = session.fromPartition(partition);
  checkSession.setCertificateVerifyProc(
    ({ hostname: requestHostname, certificate, errorCode }, callback) => {
      // A request that started before the user removed the trust can verify
      // after it. Accept only while the store still holds this certificate.
      const accept =
        trusted !== undefined &&
        readTrusted() === trusted &&
        errorCode !== CERT_OK &&
        errorCode !== CERT_REVOKED &&
        requestHostname === hostname &&
        serializeCertificate(certificate) === trusted;
      callback(accept ? ACCEPT_CERTIFICATE : USE_CHROMIUM_RESULT);
    }
  );
  checkSessions.set(partition, checkSession);
  return checkSession;
};

//
// fetch() rejects a URL with `user:pass@`, so the credentials of a server
// behind basic auth go in an Authorization header, and only to that server's
// origin. `credentials: 'omit'` keeps the partition's cookies out of these
// requests, as with the former Node client.
//
// session.fetch() keeps an explicit Authorization header on a cross-origin
// redirect, so a request that carries credentials does not follow redirects.
// `redirect: 'manual'` cannot replace it: session.fetch() rejects with
// "Redirect was cancelled" instead of returning the 3xx response.
// The URL parser keeps a bare '%' in userinfo as written (for example the
// password `100%sure`), and decodeURIComponent throws on it. Keep such text
// as written.
const decodeUserInfo = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

const fetchJson = async <T>(serverUrl: string, url: string): Promise<T> => {
  const target = new URL(url);
  const server = new URL(serverUrl);
  target.username = '';
  target.password = '';
  const headers = new Headers();
  if (server.username && target.origin === server.origin) {
    const credentials = `${decodeUserInfo(server.username)}:${decodeUserInfo(server.password)}`;
    headers.set(
      'Authorization',
      `Basic ${Buffer.from(credentials).toString('base64')}`
    );
  }
  const response = await getCheckSession(serverUrl).fetch(target.href, {
    headers,
    credentials: 'omit',
    redirect: headers.has('Authorization') ? 'error' : 'follow',
  });
  if (!response.ok) {
    // describeRequestError reads the status, because the message must not carry the URL.
    throw Object.assign(
      new Error(`${response.status} ${response.statusText}`),
      { response: { status: response.status } }
    );
  }
  return (await response.json()) as T;
};

const logRequestError =
  (description: string) =>
  (error: unknown): undefined => {
    console.error(`Couldn't load ${description}:`, error);
    return undefined;
  };

const getCacheKey = (serverUrl: string): string =>
  `supportedVersions:${serverUrl}`;

// Missing/malformed timestamps sort as the oldest possible value, so a source
// with no usable timestamp never wins a freshness comparison it shouldn't.
const parseTimestamp = (value?: string): number => {
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? 0 : time;
};

// Orders the cache and builtin fallback sources by `timestamp` — freshest
// first — instead of always trusting the cache: a persisted cache entry can
// predate the app's own bundled builtin data (e.g. right after an app
// update ships a refreshed builtin list), in which case trusting the stale
// cache indefinitely blocks servers the new builtin already recognizes as
// supported. Both sources are included when both exist; the caller tries
// each in order and only falls through to the second when the first fails
// to support the server (see validateFallbackAndDispatch).
const buildFallbackCandidates = (
  cachedVersions: SupportedVersions | undefined,
  builtinVersions: SupportedVersions | undefined
): { versions: SupportedVersions; source: 'cloud' | 'builtin' }[] => {
  if (!cachedVersions && !builtinVersions) return [];
  if (!builtinVersions) return [{ versions: cachedVersions!, source: 'cloud' }];
  if (!cachedVersions)
    return [{ versions: builtinVersions, source: 'builtin' }];

  const useBuiltinOverCache =
    parseTimestamp(builtinVersions.timestamp) >
    parseTimestamp(cachedVersions.timestamp);
  const first: { versions: SupportedVersions; source: 'cloud' | 'builtin' } =
    useBuiltinOverCache
      ? { versions: builtinVersions, source: 'builtin' }
      : { versions: cachedVersions, source: 'cloud' };
  const second: { versions: SupportedVersions; source: 'cloud' | 'builtin' } =
    useBuiltinOverCache
      ? { versions: cachedVersions, source: 'cloud' }
      : { versions: builtinVersions, source: 'builtin' };
  return [first, second];
};

const loadFromCache = (serverUrl: string): SupportedVersions | undefined => {
  try {
    const cached = supportedVersionsStore.get(getCacheKey(serverUrl));
    if (!cached) return undefined;
    return cached as SupportedVersions;
  } catch (error) {
    console.warn(
      `Error loading cache for ${redactServerUrl(serverUrl)}:`,
      error
    );
    return undefined;
  }
};

const saveToCache = (serverUrl: string, data: SupportedVersions): void => {
  try {
    supportedVersionsStore.set(getCacheKey(serverUrl), data);
  } catch (error) {
    console.warn(
      `Error saving cache for ${redactServerUrl(serverUrl)}:`,
      error
    );
  }
};

const withRetries = async <T>(
  fetchFn: () => Promise<T | undefined>,
  maxAttempts: number = 3,
  delayMs: number = 2000
): Promise<T | undefined> => {
  const attempt = async (attemptNumber: number): Promise<T | undefined> => {
    try {
      const result = await fetchFn();
      if (result !== undefined) {
        return result;
      }
    } catch (error) {
      // Log but continue to next attempt
      if (attemptNumber === maxAttempts) {
        // Last attempt failed
        return undefined;
      }
    }

    // If we haven't exhausted attempts, wait then try again
    if (attemptNumber < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return attempt(attemptNumber + 1);
    }

    return undefined;
  };

  return attempt(1);
};

const getCloudInfo = async (
  url: string,
  uniqueId: string
): Promise<CloudInfo | undefined> => {
  const domain = new URL(url).hostname;
  return fetchJson<CloudInfo>(
    url,
    urls.supportedVersions({ domain, uniqueId })
  );
};

const getServerInfo = (url: string): Promise<ServerInfo> =>
  fetchJson<ServerInfo>(url, urls.server(url).info);

// An axios error keeps the request config, and its URL can hold the
// workspace credentials. Log only the status or the error code.
const describeRequestError = (error: unknown): string => {
  if (typeof error !== 'object' || error === null) {
    return 'unknown error';
  }
  const { response, code, name } = error as {
    response?: { status?: unknown };
    code?: unknown;
    name?: unknown;
  };
  if (typeof response?.status === 'number') {
    return `HTTP ${response.status}`;
  }
  if (typeof code === 'string') {
    return code;
  }
  return typeof name === 'string' ? name : 'unknown error';
};

const getUniqueId = async (
  url: string,
  version: string
): Promise<string | null> => {
  const validVersion = coerce(version?.trim() || '0.0.0')?.version || '0.0.0';

  const serverUrl = semverGte(validVersion, '7.0.0')
    ? urls.server(url).uniqueId
    : urls.server(url).setting('uniqueID');

  try {
    const data = await fetchJson<{ settings: { value: string }[] }>(
      url,
      serverUrl
    );
    const value = data?.settings?.[0]?.value;

    if (!value) {
      console.warn(`No unique ID found for server ${redactServerUrl(url)}`);
      return null;
    }

    return value;
  } catch (error) {
    console.warn(
      `Error fetching unique ID for server ${redactServerUrl(url)}: ${describeRequestError(error)}`
    );
    return null;
  }
};

const messageMatchesUserRoles = (
  message: Message,
  userRoles?: string[]
): boolean => {
  // No targeting set on the message → show to everyone (default behavior).
  if (!message.roles?.length) {
    return true;
  }
  // Targeting set but we don't know the user's roles → don't show, to honor
  // the intent of restricting the message.
  if (!userRoles?.length) {
    return false;
  }
  return message.roles.some((role) => userRoles.includes(role));
};

const getExpirationMessage = ({
  messages,
  expiration,
  userRoles,
}: {
  messages?: Message[];
  expiration?: Date;
  userRoles?: string[];
}): Message | undefined => {
  if (
    !messages?.length ||
    !expiration ||
    expiration < new Date() ||
    moment(expiration).diff(new Date(), 'days') < 0
  ) {
    return;
  }
  const eligibleMessages = messages.filter((message) =>
    messageMatchesUserRoles(message, userRoles)
  );
  const sortedMessages = eligibleMessages.sort(
    (a, b) => a.remainingDays - b.remainingDays
  );
  const message = sortedMessages.find(
    ({ remainingDays }) =>
      moment(expiration).diff(new Date(), 'hours') <= remainingDays * 24
  );
  return message;
};

const isVersionExceptionForServer = (
  exceptionVersion: string,
  server: Server,
  serverVersionTilde: string
): boolean => {
  if (satisfies(coerce(exceptionVersion)?.version ?? '', serverVersionTilde)) {
    return true;
  }

  const trimmedExceptionVersion = exceptionVersion.trim();
  if (!trimmedExceptionVersion.toLowerCase().startsWith('sha-')) {
    return false;
  }

  const normalizedExceptionVersion = trimmedExceptionVersion
    .replace(/^sha-/i, '')
    .toLowerCase();
  if (!normalizedExceptionVersion) {
    return false;
  }

  const gitCommitHash = server.gitCommitHash?.trim();
  if (!gitCommitHash) {
    return false;
  }

  const normalizedGitCommitHash = gitCommitHash
    .trim()
    .replace(/^sha-/i, '')
    .toLowerCase();

  return normalizedGitCommitHash.startsWith(normalizedExceptionVersion);
};

export const getExpirationMessageTranslated = (
  i18n: Dictionary | undefined,
  message: Message,
  expiration: Date,
  language: string,
  serverName: Server['title'],
  serverUrl: Server['url'],
  serverVersion: Server['version']
) => {
  const applyParams = (message: string, params: Record<string, unknown>) => {
    const keys = Object.keys(params);
    const regex = new RegExp(`{{(${keys.join('|')})}}`, 'g');
    return message.replace(regex, (_, p1) => params[p1] as string);
  };

  const params = {
    instance_version: serverVersion,
    instance_ws_name: serverName,
    instance_domain: serverUrl,
    remaining_days: moment(expiration).diff(new Date(), 'days'),
    ...message?.params,
  };

  if (!message || !i18n) {
    return null;
  }

  const i18nLang = i18n[language] ?? i18n.en;
  if (!i18nLang) {
    return null;
  }

  // These texts come from our release server, so the build of a white-label app
  // cannot replace the name and the links in them.
  const applyBrand = (text: string) =>
    brand.isWhiteLabel
      ? text
          .replace(/Rocket\.Chat/g, () => productName)
          .replace(
            /https:\/\/[\w.-]*\brocket\.chat\S*/g,
            () => urls.docs.supportedVersions
          )
      : text;

  const getTranslation = (key: string) =>
    key && i18nLang[key]
      ? applyParams(applyBrand(i18nLang[key]), params)
      : undefined;

  const translatedMessage = {
    title: getTranslation(message.title),
    subtitle: getTranslation(message.subtitle),
    description: getTranslation(message.description),
    link: brand.isWhiteLabel ? '' : message.link,
  };

  return translatedMessage;
};

export const isServerVersionSupported = async (
  server: Server,
  supportedVersionsData?: SupportedVersions,
  serverCommitHash?: string,
  payloadSource?: 'server' | 'cloud' | 'builtin'
): Promise<{
  supported: boolean;
  message?: Message | undefined;
  i18n?: Dictionary | undefined;
  expiration?: Date | undefined;
}> => {
  const builtInSupportedVersions = await getBuiltinSupportedVersions();

  const versions = supportedVersionsData?.versions;
  const exceptions = supportedVersionsData?.exceptions;
  const serverVersion = server.version;
  if (!serverVersion) return { supported: true };
  if (!versions) return { supported: true };

  const serverVersionTilde = `~${serverVersion
    .split('.')
    .slice(0, 2)
    .join('.')}`;

  if (!supportedVersionsData) return { supported: true };

  // A valid, unexpired exception must never be rejected on a scope
  // technicality. Server, cloud, and cache payloads are inherently
  // self-scoped (fetched from/for THIS server), so for them a domain/uniqueId
  // mismatch is logged for diagnostics but the exception is still honored.
  // The bundled builtin payload is the only source that could carry another
  // tenant's exceptions, so it alone keeps the strict scope requirement.
  // An UNKNOWN local uniqueID (e.g. settings.public restricted by enterprise
  // API ACLs) is never treated as a mismatch: this gate is client-side UX
  // enforcement, not a security boundary.
  let exceptionScopeMismatch = false;
  if (exceptions) {
    let hostname: string | undefined;
    try {
      hostname = new URL(server.url).hostname;
    } catch {
      hostname = undefined;
    }
    // DNS names are case-insensitive; URL.hostname is already lowercased.
    if (exceptions.domain && exceptions.domain.toLowerCase() !== hostname) {
      exceptionScopeMismatch = true;
    }
    if (
      exceptions.uniqueId &&
      server.uniqueID &&
      exceptions.uniqueId !== server.uniqueID
    ) {
      exceptionScopeMismatch = true;
    }
  }
  const exceptionScopeMatches =
    !exceptionScopeMismatch || payloadSource !== 'builtin';
  if (exceptionScopeMismatch && exceptionScopeMatches) {
    console.warn(
      `Supported-versions exception scope mismatch for ${redactServerUrl(server.url)} ` +
        `(payload domain: ${exceptions?.domain}, uniqueId: ${exceptions?.uniqueId}; ` +
        `local uniqueID: ${server.uniqueID}) — honoring exception from ` +
        `${payloadSource ?? 'unspecified'} source anyway`
    );
  }

  // Match against the freshly-fetched commit hash when available, falling
  // back to the persisted server.gitCommitHash.
  const serverForExceptionMatch: Server = serverCommitHash
    ? { ...server, gitCommitHash: serverCommitHash }
    : server;

  // Try exact-string and raw commit-hash match first, then semver/sha matching
  const exception = exceptionScopeMatches
    ? exceptions?.versions?.find(
        ({ version }) =>
          version === serverVersion ||
          (serverCommitHash && version === serverCommitHash) ||
          isVersionExceptionForServer(
            version,
            serverForExceptionMatch,
            serverVersionTilde
          )
      )
    : undefined;

  if (exception) {
    if (new Date(exception.expiration) > new Date()) {
      const messages =
        exception?.messages ||
        exceptions?.messages ||
        builtInSupportedVersions?.messages;
      const selectedExpirationMessage = getExpirationMessage({
        messages,
        expiration: exception.expiration,
        userRoles: server.userRoles,
      }) as Message;

      return {
        supported: true,
        message: selectedExpirationMessage,
        i18n: selectedExpirationMessage
          ? supportedVersionsData?.i18n
          : undefined,
        expiration: exception.expiration,
      };
    }
  }

  const supportedVersion = versions.find(({ version }) =>
    satisfies(coerce(version)?.version ?? '', serverVersionTilde)
  );

  if (supportedVersion) {
    if (new Date(supportedVersion.expiration) > new Date()) {
      const messages =
        supportedVersionsData?.messages || builtInSupportedVersions?.messages;

      const selectedExpirationMessage = getExpirationMessage({
        messages,
        expiration: supportedVersion.expiration,
        userRoles: server.userRoles,
      }) as Message;

      return {
        supported: true,
        message: selectedExpirationMessage,
        i18n: selectedExpirationMessage
          ? supportedVersionsData?.i18n
          : undefined,
        expiration: supportedVersion.expiration,
      };
    }
  }

  // Only block when the payload proves enforcement is active. A missing or
  // malformed enforcementStartDate is incomplete data, and an uncertain
  // verdict must not block — keep the server usable until a payload with a
  // valid enforcement date proves otherwise.
  const rawEnforcementStartDate = supportedVersionsData?.enforcementStartDate;
  const enforcementStartDate = rawEnforcementStartDate
    ? new Date(rawEnforcementStartDate)
    : undefined;
  if (!enforcementStartDate || Number.isNaN(enforcementStartDate.getTime())) {
    return { supported: true };
  }
  if (enforcementStartDate > new Date()) {
    const selectedExpirationMessage = getExpirationMessage({
      messages: supportedVersionsData.messages,
      expiration: enforcementStartDate,
      userRoles: server.userRoles,
    }) as Message;

    return {
      supported: true,
      message: selectedExpirationMessage,
      i18n: selectedExpirationMessage ? supportedVersionsData?.i18n : undefined,
      expiration: enforcementStartDate,
    };
  }
  return { supported: false };
};

const dispatchVersionUpdated = (url: string) => (info: ServerInfo) => {
  dispatch({
    type: WEBVIEW_SERVER_VERSION_UPDATED,
    payload: {
      url,
      version: info.version,
      gitCommitHash: info.commit?.hash,
    },
  });

  if (info.commit?.hash) {
    dispatch({
      type: WEBVIEW_GIT_COMMIT_HASH_CHANGED,
      payload: {
        url,
        gitCommitHash: info.commit.hash,
      },
    });
  }

  return info;
};

const dispatchUniqueIdUpdated = (url: string) => (uniqueID: string | null) => {
  if (uniqueID) {
    dispatch({
      type: WEBVIEW_SERVER_UNIQUE_ID_UPDATED,
      payload: {
        url,
        uniqueID,
      },
    });
  }

  return uniqueID;
};

const dispatchSupportedVersionsUpdated = (
  url: string,
  supportedVersions: SupportedVersions,
  { source }: { source: 'server' | 'cloud' | 'builtin' }
): void => {
  dispatch({
    type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_UPDATED,
    payload: {
      url,
      supportedVersions,
      source,
    },
  });
};

// When a supported-versions payload carries a uniqueId-scoped exceptions
// block, the scope check requires server.uniqueID to equal
// exceptions.uniqueId. The server-signed fast path returns before the general
// getUniqueId call, and /api/info does not include uniqueId, so a missing or
// stale persisted uniqueID would permanently disqualify the tenant's own
// exceptions. Resolve it from the server before validating (and persist it
// for future runs, including offline cache validation).
const withExceptionScopeUniqueId = async (
  serverView: Server,
  supportedVersionsData: SupportedVersions | undefined,
  versionForUniqueId: string
): Promise<Server> => {
  const exceptionsUniqueId = supportedVersionsData?.exceptions?.uniqueId;
  if (!exceptionsUniqueId || serverView.uniqueID === exceptionsUniqueId) {
    return serverView;
  }
  const freshUniqueId = await getUniqueId(serverView.url, versionForUniqueId)
    .then(dispatchUniqueIdUpdated(serverView.url))
    .catch(logRequestError('unique ID'));
  return freshUniqueId
    ? { ...serverView, uniqueID: freshUniqueId }
    : serverView;
};

// Supported-versions data is a snapshot: the builtin payload is from the
// app's build, the cache is from the last successful fetch, and the server or
// cloud payload can lag behind a release. A server release that came out
// after the snapshot is not in it, so there "not listed" means "unknown", not
// "unsupported", and an unknown verdict must not block.
//
// The rule is narrow on purpose, so it cannot unblock a server that the data
// does judge:
// - a prerelease (`9.1.0-develop`) counts as its base version, but only when
//   no candidate lists any entry for its minor: a listed prerelease entry,
//   even an expired one, is data that judges the build;
// - only a minor newer than the newest stable entry of EVERY candidate, so a
//   version that one candidate knows (and rejects) stays blocked;
// - no candidate may hold an exception for this server: an exception that
//   matches but did not grant support has expired, so the data rejects it;
// - fallback data (no fresh data reachable): at most one major ahead of that
//   entry, so an implausible version stays blocked;
// - fresh server or cloud data: only the next release after that entry (the
//   next minor, or the next major's .0), because fresh data lags only until
//   the release is added.
// Build metadata (after '+') can hold a hyphen, so it does not make a
// version a prerelease.
const isPrereleaseVersion = (version: string): boolean =>
  version.split('+')[0].includes('-');

const isNewerThanSupportedVersionsData = async (
  server: Server,
  candidates: {
    versions: SupportedVersions;
    source: 'server' | 'cloud' | 'builtin';
  }[],
  serverCommitHash: string | undefined,
  { nextReleaseOnly }: { nextReleaseOnly: boolean }
): Promise<boolean> => {
  const trimmed = server.version?.trim();
  if (!trimmed) return false;
  const serverVersion = coerce(trimmed);
  if (!serverVersion || candidates.length === 0) return false;
  const serverMinor = `${serverVersion.major}.${serverVersion.minor}.0`;
  const isPrerelease = isPrereleaseVersion(trimmed);

  const isNewerThanStableEntries = candidates.every(({ versions }) => {
    const listsServerMinor = (versions.versions ?? []).some(({ version }) => {
      const listed = typeof version === 'string' ? coerce(version) : null;
      return (
        listed?.major === serverVersion.major &&
        listed?.minor === serverVersion.minor
      );
    });
    if (isPrerelease && listsServerMinor) return false;

    const newestStable = (versions.versions ?? [])
      .filter(
        ({ version }) =>
          typeof version === 'string' && !isPrereleaseVersion(version)
      )
      .map(({ version }) => coerce(version))
      .reduce<ReturnType<typeof coerce>>(
        (newest, version) =>
          version && (!newest || gt(version, newest)) ? version : newest,
        null
      );
    if (!newestStable) return false;
    if (nextReleaseOnly) {
      return (
        (serverVersion.major === newestStable.major &&
          serverVersion.minor === newestStable.minor + 1) ||
        (serverVersion.major === newestStable.major + 1 &&
          serverVersion.minor === 0)
      );
    }
    return (
      gt(serverMinor, `${newestStable.major}.${newestStable.minor}.0`) &&
      serverVersion.major <= newestStable.major + 1
    );
  });
  if (!isNewerThanStableEntries) return false;

  const hasException = await Promise.all(
    candidates.map(({ versions, source }) =>
      hasExceptionForServer(server, versions, serverCommitHash, source)
    )
  );
  return !hasException.includes(true);
};

// Fresh server or cloud data can lag behind a release: the next release after
// its newest stable entry is not blocked until the data lists it.
const withNextReleaseAllowed = async (
  verdict: Awaited<ReturnType<typeof isServerVersionSupported>>,
  server: Server,
  versions: SupportedVersions,
  source: 'server' | 'cloud',
  serverCommitHash: string | undefined
): Promise<Awaited<ReturnType<typeof isServerVersionSupported>>> => {
  if (verdict.supported) return verdict;
  const isNextRelease = await isNewerThanSupportedVersionsData(
    server,
    [{ versions, source }],
    serverCommitHash,
    { nextReleaseOnly: true }
  );
  if (!isNextRelease) return verdict;
  console.warn(
    `Server ${redactServerUrl(server.url)} version ${server.version} is the next release after ` +
      `the ${source} supported-versions data, which does not list it yet. ` +
      `Not blocking it until the data lists it.`
  );
  return { supported: true };
};

// Whether the payload holds an exception that matches this server, under the
// matching and scope rules of isServerVersionSupported. It asks
// isServerVersionSupported itself, with no regular versions, every exception
// unexpired and enforcement active: then only a matching exception in scope
// can return `supported`. The rules stay in one place.
const hasExceptionForServer = async (
  server: Server,
  supportedVersions: SupportedVersions,
  serverCommitHash: string | undefined,
  source: 'server' | 'cloud' | 'builtin'
): Promise<boolean> => {
  const { exceptions } = supportedVersions;
  if (!exceptions?.versions?.length) return false;
  const neverExpires = new Date('9999-12-31T23:59:59Z');
  // Without a fresh commit hash, do not match against the persisted one. The
  // server version is newer than the data, so the persisted hash can belong
  // to the build before an upgrade, and an expired exception for that build
  // must not block the new one.
  const { supported } = await isServerVersionSupported(
    serverCommitHash ? server : { ...server, gitCommitHash: undefined },
    {
      ...supportedVersions,
      versions: [],
      exceptions: {
        ...exceptions,
        versions: exceptions.versions.map((exception) => ({
          ...exception,
          expiration: neverExpires,
        })),
      },
      enforcementStartDate: new Date(0).toISOString(),
    },
    serverCommitHash,
    source
  );
  return supported;
};

// Validates the fallback (cache/builtin) candidates, in order, and dispatches
// the verdict. isServerVersionSupported can throw on a malformed
// cached/builtin payload (e.g. `versions` not an array). Left unguarded, that
// throw would reject updateSupportedVersionsData before
// WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR is dispatched, leaving
// supportedVersionsFetchState stuck at 'loading' — which suppresses the
// UnsupportedServer block gate (fail-open). On failure, only the error state
// is dispatched; the prior verdict is left untouched.
//
// Blocking on the fallback path is only correct when NO available source
// supports the server: the builtin payload can rescue a server that a stale
// cache wrongly blocks, but the cache is the only fallback source that can
// carry this tenant's own exceptions (the builtin payload never does). So
// candidates are tried in freshness order and the first one that supports
// the server wins; only if every candidate fails to support it do we accept
// the last-checked (freshest) verdict as the block reason.
const validateFallbackAndDispatch = async (
  server: Server,
  serverUrl: string,
  candidates: { versions: SupportedVersions; source: 'cloud' | 'builtin' }[],
  freshCommitHash: string | undefined,
  isStale: () => boolean
): Promise<void> => {
  try {
    // At most two candidates (cache + builtin) are ever passed. Check the
    // freshness-preferred one first; only consult the second if the first
    // fails to support the server, and prefer the second's verdict only
    // when it succeeds where the first didn't.
    let chosen = candidates[0];
    let verdict = await isServerVersionSupported(
      server,
      chosen.versions,
      freshCommitHash,
      chosen.source
    );
    const other = candidates[1];
    if (!verdict.supported && other) {
      const otherVerdict = await isServerVersionSupported(
        server,
        other.versions,
        freshCommitHash,
        other.source
      );
      if (otherVerdict.supported) {
        chosen = other;
        verdict = otherVerdict;
      }
    }
    if (
      !verdict.supported &&
      (await isNewerThanSupportedVersionsData(
        server,
        candidates,
        freshCommitHash,
        { nextReleaseOnly: false }
      ))
    ) {
      console.warn(
        `Server ${redactServerUrl(server.url)} version ${server.version} is newer than the ` +
          `${candidates.map(({ source }) => source).join(' and ')} ` +
          `supported-versions data, and no fresh data is reachable. ` +
          `Not blocking it until fresh data is available.`
      );
      verdict = { supported: true };
    }
    if (isStale()) return;
    // Never write the chosen candidate back to the cache. A cached candidate
    // is already there, and a builtin one would overwrite this tenant's
    // cached exceptions and come back next launch labeled 'cloud'.
    dispatch({
      type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
      payload: {
        url: server.url,
        isSupportedVersion: verdict.supported,
      },
    });
    dispatchSupportedVersionsUpdated(server.url, chosen.versions, {
      source: chosen.source,
    });
  } catch (error) {
    console.error('Error validating fallback supported versions:', error);
  }
  if (isStale()) return;
  dispatch({
    type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
    payload: { url: serverUrl },
  });
};

// Per-URL request generation counter. Each call to updateSupportedVersionsData
// bumps the counter and captures its own generation. Awaited steps inside the
// call check whether their generation is still current before dispatching, so
// an older slower request cannot overwrite a newer request's verdict when the
// listeners (WEBVIEW_READY, WEBVIEW_SERVER_RELOADED, SUPPORTED_VERSION_DIALOG_DISMISS,
// ipc refresh-supported-versions) overlap for the same URL.
const requestGenerations = new Map<string, number>();

export const updateSupportedVersionsData = async (
  serverUrl: string
): Promise<void> => {
  const server = select(({ servers }) =>
    servers.find((server) => server.url === serverUrl)
  );
  if (!server) return;

  const myGeneration = (requestGenerations.get(serverUrl) ?? 0) + 1;
  requestGenerations.set(serverUrl, myGeneration);
  const isStale = () => requestGenerations.get(serverUrl) !== myGeneration;

  // Dispatch loading state
  dispatch({
    type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_LOADING,
    payload: { url: serverUrl },
  });

  const builtinSupportedVersions = await getBuiltinSupportedVersions();

  // Fetch server info with retries (3x with 2s delays)
  const serverInfoResult = await withRetries(
    () => getServerInfo(server.url),
    3,
    2000
  );

  // Build a server view that reflects the freshly-fetched version, so every
  // downstream support check (server/cloud/cache/builtin) is evaluated
  // against the same authoritative identity. /api/info carries no workspace
  // uniqueId, so the persisted server.uniqueID is used as-is here, and
  // withExceptionScopeUniqueId resolves it on demand when it's missing.
  const serverWithFreshVersion: Server = serverInfoResult
    ? {
        ...server,
        version: serverInfoResult.version,
        uniqueID: server.uniqueID,
      }
    : server;
  const freshCommitHash = serverInfoResult?.commit?.hash;

  let serverEncoded: string | undefined;

  if (isStale()) return;

  if (serverInfoResult) {
    dispatchVersionUpdated(server.url)(serverInfoResult);

    serverEncoded = serverInfoResult.supportedVersions?.signed;

    // Try Server with retries (3x with 2s delays)
    if (serverEncoded) {
      try {
        const serverSupportedVersions = decodeSupportedVersions(serverEncoded);
        if (isStale()) return;
        saveToCache(serverUrl, serverSupportedVersions);
        const serverForValidation = await withExceptionScopeUniqueId(
          serverWithFreshVersion,
          serverSupportedVersions,
          serverInfoResult.version
        );
        if (isStale()) return;
        const supported = await withNextReleaseAllowed(
          await isServerVersionSupported(
            serverForValidation,
            serverSupportedVersions,
            freshCommitHash,
            'server'
          ),
          serverForValidation,
          serverSupportedVersions,
          'server',
          freshCommitHash
        );
        if (isStale()) return;
        // Dispatch verdict BEFORE fetchState='success' so UnsupportedServer
        // never sees a fresh success-state with the stale isSupportedVersion.
        dispatch({
          type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
          payload: {
            url: server.url,
            isSupportedVersion: supported.supported,
          },
        });
        dispatchSupportedVersionsUpdated(server.url, serverSupportedVersions, {
          source: 'server',
        });
        return;
      } catch (error) {
        console.error('Error decoding server supported versions:', error);
        // Clear serverEncoded to allow cloud fallback
        serverEncoded = undefined;
      }
    }
  }

  // Use freshly-fetched version (when available) for endpoint selection, so a
  // pre-7.0.0 persisted version with a fresh 7.0.0+ /api/info response does
  // not hit the legacy settings endpoint.
  const versionForUniqueId = serverInfoResult?.version ?? server.version ?? '';
  const uniqueID = await getUniqueId(server.url, versionForUniqueId)
    .then(dispatchUniqueIdUpdated(server.url))
    .catch(logRequestError('unique ID'));

  if (isStale()) return;

  // After uniqueID is known (or remained from persisted state), thread it into
  // the server view used for downstream support checks so exception scoping
  // (which requires server.uniqueID to match exceptions.uniqueId) operates on
  // fresh identity, not stale persisted state.
  const serverWithFreshIdentity: Server = {
    ...serverWithFreshVersion,
    uniqueID: uniqueID ?? serverWithFreshVersion.uniqueID,
  };

  // Fall back to the persisted uniqueID when the fresh fetch failed, so a
  // prior session's identity still enables the cloud lookup instead of
  // skipping it outright.
  const effectiveUniqueId = uniqueID ?? server.uniqueID;

  // Try Cloud with retries (3x with 2s delays) if unique ID available
  if (!serverEncoded && effectiveUniqueId) {
    const cloudVersionsWithRetry = await withRetries(
      () => getCloudInfo(server.url, effectiveUniqueId),
      3,
      2000
    );

    if (cloudVersionsWithRetry?.signed) {
      try {
        const cloudSupportedVersions = decodeSupportedVersions(
          cloudVersionsWithRetry.signed
        );
        if (isStale()) return;
        saveToCache(serverUrl, cloudSupportedVersions);
        const supported = await withNextReleaseAllowed(
          await isServerVersionSupported(
            serverWithFreshIdentity,
            cloudSupportedVersions,
            freshCommitHash,
            'cloud'
          ),
          serverWithFreshIdentity,
          cloudSupportedVersions,
          'cloud',
          freshCommitHash
        );
        if (isStale()) return;
        dispatch({
          type: WEBVIEW_SERVER_IS_SUPPORTED_VERSION,
          payload: {
            url: server.url,
            isSupportedVersion: supported.supported,
          },
        });
        dispatchSupportedVersionsUpdated(server.url, cloudSupportedVersions, {
          source: 'cloud',
        });
        return;
      } catch (error) {
        console.error('Error decoding cloud supported versions:', error);
      }
    }
  }

  // Neither the server nor the cloud could be reached. Order the two
  // remaining sources by `timestamp` instead of always trusting the cache
  // (see buildFallbackCandidates): both are still tried (see
  // validateFallbackAndDispatch) so the cache's tenant exceptions — which
  // the builtin payload never carries — aren't lost to a fresher builtin
  // that simply doesn't know about them.
  const cachedVersions = loadFromCache(serverUrl);
  const fallbackCandidates = buildFallbackCandidates(
    cachedVersions,
    builtinSupportedVersions
  );

  if (fallbackCandidates.length > 0) {
    if (isStale()) return;
    await validateFallbackAndDispatch(
      serverWithFreshIdentity,
      serverUrl,
      fallbackCandidates,
      freshCommitHash,
      isStale
    );
    return;
  }

  if (isStale()) return;

  // No data available from any source. Preserve any prior definitive verdict
  // (sticky `false` is security-correct: do not fail-open under total
  // dependency failure). Only signal fetch error so UI knows the attempt
  // completed without fresh evidence; UnsupportedServer keeps blocking if
  // the previous determination was unsupported.
  dispatch({
    type: WEBVIEW_SERVER_SUPPORTED_VERSIONS_ERROR,
    payload: { url: serverUrl },
  });
};

const logUpdateError =
  (serverUrl: string) =>
  (error: unknown): void => {
    console.error(
      `Error updating supported versions data for ${redactServerUrl(serverUrl)}:`,
      error
    );
  };

export function checkSupportedVersionServers(): void {
  listen(WEBVIEW_READY, async (action) => {
    updateSupportedVersionsData(action.payload.url).catch(
      logUpdateError(action.payload.url)
    );
  });

  listen(SUPPORTED_VERSION_DIALOG_DISMISS, async (action) => {
    updateSupportedVersionsData(action.payload.url).catch(
      logUpdateError(action.payload.url)
    );
  });

  listen(WEBVIEW_SERVER_RELOADED, async (action) => {
    updateSupportedVersionsData(action.payload.url).catch(
      logUpdateError(action.payload.url)
    );
  });

  ipcMain.handle('refresh-supported-versions', async (_event, serverUrl) => {
    updateSupportedVersionsData(serverUrl).catch(logUpdateError(serverUrl));
  });

  // 'online' only fires on real network transitions, not on wake-from-sleep
  // (e.g. laptop resumes with the same network already connected). Without
  // this, a server's supported-versions verdict can go stale for the entire
  // duration of a sleep period until the next WEBVIEW_READY/reload/dismiss.
  powerMonitor.on('resume', () => {
    const servers = select(({ servers }) => servers);
    servers.forEach((server) => {
      updateSupportedVersionsData(server.url).catch(logUpdateError(server.url));
    });
  });
}
