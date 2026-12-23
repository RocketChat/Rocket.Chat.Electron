#!/usr/bin/env node
// Call the REST API of a test server as one of the users in a credentials
// file. Plain Node ESM with no dependencies: needs Node 22+.
// Runbook: skills/ui-preview-live-test/SKILL.md.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const USAGE = `Usage: node skills/ui-preview-live-test/scripts/rest.mjs <creds.json> <user> <METHOD> <api-path> ['<json-body>']
       node skills/ui-preview-live-test/scripts/rest.mjs <creds.json> <user> token

<creds.json> holds {"server": "<url>", "<user>": ["<username>", "<password>"], ...}.
<api-path> is relative to /api/v1/, for example settings/E2E_Enable.
Prints the HTTP status and the body (the first MAX characters, default 600).
The login token goes to token-<user>.json next to <creds.json>, with mode 600.`;

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const login = async (creds, user) => {
  const [username, password] = creds[user] ?? [];
  if (!username) {
    throw new Error(`No user "${user}" in the credentials file`);
  }
  const response = await fetch(new URL('/api/v1/login', creds.server), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: username, password }),
  });
  const body = await response.json();
  if (body.status !== 'success') {
    throw new Error(`Login of ${user} failed: ${JSON.stringify(body)}`);
  }
  return { userId: body.data.userId, authToken: body.data.authToken };
};

// Returns { server, userId, authToken } and keeps the token for later calls.
export const getToken = async (credsFile, user, { fresh = false } = {}) => {
  const creds = readJson(credsFile);
  const tokenFile = path.join(path.dirname(credsFile), `token-${user}.json`);
  if (!fresh && fs.existsSync(tokenFile)) {
    return { server: creds.server, ...readJson(tokenFile) };
  }
  const token = await login(creds, user);
  fs.writeFileSync(tokenFile, JSON.stringify(token), { mode: 0o600 });
  return { server: creds.server, ...token };
};

const call = async (token, method, apiPath, body) =>
  fetch(new URL(`/api/v1/${apiPath}`, token.server), {
    method,
    headers: {
      'content-type': 'application/json',
      'X-Auth-Token': token.authToken,
      'X-User-Id': token.userId,
    },
    body,
  });

const main = async (argv) => {
  const [credsFile, user, method, apiPath, body] = argv;
  if (!credsFile || !user || !method || (method !== 'token' && !apiPath)) {
    console.error(USAGE);
    process.exit(2);
  }
  let token = await getToken(credsFile, user);
  if (method === 'token') {
    console.log('ok', token.userId);
    return;
  }
  let response = await call(token, method.toUpperCase(), apiPath, body);
  // A server reset or a logout makes the kept token stale: log in again once.
  if (response.status === 401) {
    token = await getToken(credsFile, user, { fresh: true });
    response = await call(token, method.toUpperCase(), apiPath, body);
  }
  const text = await response.text();
  console.log(response.status, text.slice(0, Number(process.env.MAX || 600)));
  process.exitCode = response.ok ? 0 : 1;
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
