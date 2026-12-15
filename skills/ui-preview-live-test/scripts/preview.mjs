#!/usr/bin/env node
// Load a core web UI build into a packaged Rocket.Chat Desktop and prepare a
// test user, through the CDP port of an app started with
// --remote-debugging-port. Plain Node ESM with no dependencies: needs Node 22+.
// Runbook: skills/ui-preview-live-test/SKILL.md.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getToken } from './rest.mjs';

const USAGE = `Usage: node skills/ui-preview-live-test/scripts/preview.mjs [--port <n>] <command> [args]

  dev-mode                      Turn on Developer Mode. "Load a web UI build"
                                needs it. Prints the saved value.
  apply <server-url> <build>    Start "Load a web UI build" on that workspace.
                                <build> is develop, a core PR number or a bundle
                                URL. The app then shows a native confirm dialog
                                that CDP cannot see: answer it (SKILL.md).
  wait [seconds]                Wait for the result of apply (default 300 s).
                                Prints the result: applied with its label,
                                cancelled or failed.
  login <server-url> <creds.json> <user>
                                Log the workspace in as <user> with a REST token,
                                and reload it.
  e2ee-password <server-url> <out-file>
                                Save the new E2EE password that the web client
                                shows after the first login (mode 600), and
                                close its dialog.
  send <server-url> <text>...   Send each text through the composer of the open
                                room, so that the web client encrypts it.
  screenshot <url-part> <out.png>
                                Save a PNG of the page, webview or window whose
                                URL contains <url-part>.

Options:
  --port <n>   CDP port of the app (default 9222).`;

const CDP = fileURLToPath(
  new URL('../../dev-app-verify/scripts/cdp.mjs', import.meta.url)
);
const ROOT_WINDOW = '/app/index.html';

const fail = (message, exitCode = 1) => {
  console.error(message);
  process.exit(exitCode);
};

const js = (value) => JSON.stringify(value);

// Runs the expression in the target through cdp.mjs and returns its value.
const evaluate = (port, target, expression, timeoutMs = 30000) => {
  try {
    const out = execFileSync(
      process.execPath,
      [
        CDP,
        '--port',
        String(port),
        '--timeout',
        String(timeoutMs),
        'eval',
        target,
        '--',
        expression,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return JSON.parse(out);
  } catch (error) {
    fail(String(error.stderr || error.message).trim());
  }
};

// The webview of a workspace: its URL has the host of the server URL.
const workspaceTarget = (serverUrl) => new URL(serverUrl).host;

const commands = {
  'dev-mode': (port) =>
    evaluate(
      port,
      ROOT_WINDOW,
      `const { ipcRenderer } = require('electron');
await ipcRenderer.invoke('redux/action-dispatched', { type: 'settings/set-is-developer-mode-enabled-changed', payload: true });
return { isDeveloperModeEnabled: (await ipcRenderer.invoke('redux/get-initial-state')).isDeveloperModeEnabled };`
    ),

  // Does not await the result: the call waits for the user to answer the dialog.
  'apply': (port, serverUrl, build) =>
    evaluate(
      port,
      ROOT_WINDOW,
      `const { ipcRenderer } = require('electron');
const { servers, isDeveloperModeEnabled } = await ipcRenderer.invoke('redux/get-initial-state');
if (!isDeveloperModeEnabled) throw new Error('Developer Mode is off: run dev-mode first');
const trim = (url) => url.replace(/\\/+$/, '');
const server = servers.find((s) => trim(s.url) === trim(${js(serverUrl)}));
if (!server) throw new Error('No workspace has that URL. Workspaces: ' + servers.map((s) => s.url).join(', '));
window.__uiPreviewApply = { status: 'waiting', since: Date.now() };
ipcRenderer.invoke('ui-preview/apply', server.url, ${js(build)}).then(
  (result) => { window.__uiPreviewApply = result; },
  (error) => { window.__uiPreviewApply = { status: 'failed', message: String(error) }; }
);
return 'The confirm dialog is open on ' + server.url + '. Answer it, then run: wait';`
    ),

  // Polls from Node: a background window throttles the timers of its own page.
  'wait': async (port, seconds = '300') => {
    const end = Date.now() + Number(seconds) * 1000;
    for (;;) {
      const result = evaluate(
        port,
        ROOT_WINDOW,
        'window.__uiPreviewApply ?? null'
      );
      if (!result) {
        fail('No apply ran in this window');
      }
      if (result.status !== 'waiting') {
        return result;
      }
      if (Date.now() > end) {
        fail(
          `Still waiting after ${seconds} s. The native confirm dialog is probably still open: take a screenshot of the desktop and answer it.`
        );
      }
      // The poll waits for the dialog one step at a time, by design.
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  },

  'login': async (port, serverUrl, credsFile, user) => {
    const token = await getToken(credsFile, user);
    const { origin } = new URL(serverUrl);
    return evaluate(
      port,
      workspaceTarget(serverUrl),
      `if (location.origin !== ${js(origin)}) throw new Error('The webview is on ' + location.origin);
localStorage.setItem('Meteor.loginToken', ${js(token.authToken)});
localStorage.setItem('Meteor.userId', ${js(token.userId)});
localStorage.setItem('Meteor.loginTokenExpires', new Date(Date.now() + 30 * 864e5).toString());
setTimeout(() => location.reload(), 100);
return 'Token written. The workspace reloads.';`
    );
  },

  'e2ee-password': (port, serverUrl, outFile) => {
    const password = evaluate(
      port,
      workspaceTarget(serverUrl),
      `const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const banner = [...document.querySelectorAll('button, [role=button], a, div')]
  .filter((el) => /Save your new E2EE password/.test(el.textContent)).pop();
if (!banner) throw new Error('No "Save your new E2EE password" banner. Is E2E_Enable on, and is the user logged in for the first time?');
banner.click();
await sleep(2000);
const text = document.querySelector('.rcx-modal')?.innerText ?? '';
const password = text.split('Your E2EE password is:')[1]?.split('\\n').map((line) => line.trim()).find(Boolean);
if (!password) throw new Error('The dialog shows no password: ' + text.slice(0, 200));
[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'I saved my password')?.click();
return password;`
    );
    fs.writeFileSync(outFile, `${password}\n`, { mode: 0o600 });
    return `Saved the E2EE password to ${outFile}`;
  },

  'send': (port, serverUrl, ...texts) =>
    evaluate(
      port,
      workspaceTarget(serverUrl),
      `const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
let sent = 0;
for (const text of ${js(texts)}) {
  const composer = document.querySelector('textarea[name=msg]');
  if (!composer) throw new Error('No composer: open a room first. Sent ' + sent);
  composer.focus();
  setValue.call(composer, text);
  composer.dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(60);
  composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
  sent++;
  await sleep(350);
}
return 'Sent ' + sent;`,
      texts.length * 500 + 30000
    ),

  // cdp.mjs returns JSON values only, so the screenshot opens its own socket.
  'screenshot': async (port, part, outFile) => {
    const targets = await (
      await fetch(`http://127.0.0.1:${port}/json/list`)
    ).json();
    const target = targets.find(
      (t) => ['page', 'webview'].includes(t.type) && t.url.includes(part)
    );
    if (!target) {
      fail(`No page or webview URL contains "${part}"`);
    }
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    socket.send(
      JSON.stringify({
        id: 1,
        method: 'Page.captureScreenshot',
        params: { format: 'png' },
      })
    );
    // A sleeping or locked display paints no frames, so the capture never answers.
    const data = await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('No frame in 20 s: is the display asleep?')),
        20000
      );
      socket.onmessage = ({ data: raw }) => {
        const message = JSON.parse(raw);
        if (message.id !== 1) return;
        clearTimeout(timer);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result.data);
      };
    });
    socket.close();
    fs.writeFileSync(outFile, Buffer.from(data, 'base64'));
    return outFile;
  },
};

const ARITY = {
  'dev-mode': 0,
  'apply': 2,
  'wait': 0,
  'login': 3,
  'e2ee-password': 2,
  'send': 2,
  'screenshot': 2,
};

const main = async (argv) => {
  let port = 9222;
  const args = [...argv];
  if (args[0] === '--port') {
    port = Number(args[1]);
    args.splice(0, 2);
  }
  const [command, ...rest] = args;
  if (!commands[command] || rest.length < ARITY[command]) {
    fail(USAGE, command === '-h' || command === '--help' ? 0 : 2);
  }
  const result = await commands[command](port, ...rest);
  console.log(typeof result === 'string' ? result : JSON.stringify(result));
};

main(process.argv.slice(2)).catch((error) => fail(error.message));
