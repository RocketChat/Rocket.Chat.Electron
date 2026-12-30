// Runs the built app (app/) hidden, with stub workspaces on this computer, and
// measures what a user waits for. Run `yarn build` first. The app gets its own
// temporary profile, opens no window and shows no notification.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const BACKGROUND = path.join(
  ROOT,
  'skills/dev-app-verify/scripts/background.cjs'
);
const PROBE = path.join(import.meta.dirname, 'app-probe.cjs');

const STARTS = 7;
const BROKEN_SECONDS = 9;
const LIMIT_SECONDS = 100;
const ONLY_LIMIT_SECONDS = 45;

const seconds = () => performance.now() / 1000;

// A stop of the script must not leave a hidden app or its profile behind.
const children = new Set();
const profiles = new Set();
let isStopping = false;
const removeProfile = (profile) => {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  profiles.delete(profile);
};
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    isStopping = true;
    children.forEach((child) => child.kill('SIGKILL'));
    // The helper processes of the app write until they notice its end.
    await wait(500);
    profiles.forEach(removeProfile);
    process.exit(1);
  });
}

const withProfile = async (run) => {
  if (!existsSync(path.join(ROOT, 'app/main.js'))) {
    throw new Error('run `yarn build` first');
  }
  const profile = mkdtempSync(path.join(os.tmpdir(), 'rc-goals-'));
  profiles.add(profile);
  try {
    return await run(profile);
  } finally {
    await wait(500);
    removeProfile(profile);
  }
};

const startApp = (profile, onOutput, { preloads = [], env = {} } = {}) => {
  if (isStopping) {
    throw new Error('stopped');
  }
  const electron = createRequire(path.join(ROOT, 'package.json'))('electron');
  const child = spawn(
    electron,
    [
      ...[BACKGROUND, ...preloads].flatMap((file) => ['-r', file]),
      '.',
      `--user-data-dir=${profile}`,
    ],
    { cwd: ROOT, env: { ...process.env, ...env } }
  );
  children.add(child);
  child.once('exit', () => children.delete(child));
  child.once('error', (error) => {
    children.delete(child);
    console.error(`the app did not start: ${error.message}`);
  });
  child.stdout.on('data', (data) => onOutput(String(data)));
  child.stderr.on('data', (data) => onOutput(String(data)));
  return async () => {
    if (children.has(child)) {
      child.kill('SIGKILL');
      await once(child, 'exit');
    }
  };
};

// Seconds from the launch to the end of the app's own start sequence.
export const measureStartup = () =>
  withProfile(async (profile) => {
    const values = [];
    // The first start creates the profile, so it does not count.
    for (let i = 0; i <= STARTS; i++) {
      const start = seconds();
      let stop;
      const isReady = new Promise((resolve) => {
        let output = '';
        stop = startApp(profile, (data) => {
          output += data;
          if (output.includes('Application initialization completed')) {
            resolve(true);
          }
        });
      });
      const limit = new AbortController();
      const ready = await Promise.race([
        isReady,
        wait(30_000, false, { signal: limit.signal }),
      ]);
      limit.abort();
      const value = seconds() - start;
      await stop();
      if (!ready) {
        throw new Error('the app did not start in 30 seconds');
      }
      if (i > 0) {
        values.push(value);
      }
    }
    return values;
  });

const html = (response, body) => {
  response.setHeader('content-type', 'text/html');
  response.end(`<title>stub</title>${body}`);
};
const script = (code) => `<script>${code}</script>`;
// The web client fires this event when it is ready.
const BOOT = script(
  `setTimeout(() => window.dispatchEvent(new CustomEvent('startup')), 200)`
);
// The wait of the user ends when the page is ready, not when it is requested.
const healthy = (response) =>
  html(
    response,
    BOOT + script(`addEventListener('startup', () => fetch('/ready'))`)
  );

// Each workspace is broken for the first seconds and then healthy again. With a
// new profile, the app loads each workspace a second time after about 0.6
// seconds to clear an old cache, so a fault must last longer than that.
const WORKSPACES = {
  'page crashes': {},
  'page hangs': {
    // A reload can replace the page before it hangs, so the page tells when.
    reportsFault: true,
    broken: (response) =>
      html(
        response,
        BOOT +
          script(
            `setTimeout(() => fetch('/fault').then(() => { for (;;); }), 1500)`
          )
      ),
  },
  'web client does not start': { broken: (response) => html(response, '') },
  'server error 502': {
    broken: (response) => {
      response.statusCode = 502;
      response.end('Bad Gateway');
    },
  },
  'server does not answer': { broken: () => undefined },
};

// Each of these gets its own app, because one workspace is the usual case. They
// run before the app with many workspaces: next to it, the fault often hides.
const ONLY_WORKSPACE = [1, 2, 3].map((n) => ({
  [`only server is down at start (${n})`]: { isDown: true },
}));

// These workspaces are slow and healthy. The app must not give up on them, so
// each one must report to its server from the page that the user waits for.
const REPORT = `fetch('/alive')`;
const HEALTHY = {
  'server answers after 45 seconds': {
    delay: 45_000,
    page: (response) => html(response, BOOT + script(REPORT)),
  },
  'page is busy for 40 seconds': {
    delay: 0,
    page: (response) =>
      html(
        response,
        BOOT +
          script(`setTimeout(() => {
            if (sessionStorage.done) return;
            sessionStorage.done = 1;
            const end = Date.now() + 40000;
            while (Date.now() < end);
            ${REPORT};
          }, 4000)`)
      ),
  },
};

// A page that shows one message and opens one call. The avatar server never
// answers, and the call server refuses the connection.
const messagePage = (response, closedPort) =>
  html(
    response,
    BOOT +
      script(`setTimeout(() => {
        if (sessionStorage.done) return;
        sessionStorage.done = 1;
        const { origin } = location;
        fetch('/sent').then(() => {
          RocketChatDesktop.createNotification({ title: 'stub', icon: origin + '/silent/avatar' });
          RocketChatDesktop.openInternalVideoChatWindow('http://127.0.0.1:${closedPort}/call', { providerName: 'jitsi' });
        });
      }, 4000)`)
  );

const listen = async (server, port = 0) => {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  // An error before the end must not keep the script alive.
  server.unref();
  return server.address().port;
};

const runApp = (workspaces, healthyWorkspaces, goals, limit) =>
  withProfile(async (profile) => {
    const servers = [];
    const urls = {};
    const waits = {};
    const healthyAt = {};
    // The app must meet each fault, or a normal load counts as a recovery.
    const unseen = new Set(Object.keys(workspaces));
    const lost = new Set(Object.keys(healthyWorkspaces));
    let sentAt;
    const start = seconds();

    const serve = async (name, onPage, delay = 0) => {
      const server = createServer(async (request, response) => {
        const { pathname } = new URL(request.url, 'http://stub');
        if (pathname === '/alive') {
          lost.delete(name);
          response.end();
          return;
        }
        if (pathname === '/fault') {
          unseen.delete(name);
          response.end();
          return;
        }
        if (pathname === '/ready') {
          if (healthyAt[name] && waits[name] === Infinity) {
            waits[name] = seconds() - healthyAt[name];
          }
          response.end();
          return;
        }
        if (delay) {
          await wait(delay, undefined, { ref: false });
        }
        if (request.method === 'HEAD') {
          response.end();
        } else if (pathname === '/') {
          onPage(response);
        } else if (pathname === '/sent') {
          sentAt = seconds();
          response.end();
        } else if (pathname === '/api/info') {
          response.setHeader('content-type', 'application/json');
          response.end('{"version":"8.10.0","success":true}');
        } else if (!pathname.startsWith('/silent/')) {
          response.statusCode = 404;
          response.end();
        }
      });
      servers.push(server);
      const port = await listen(server);
      urls[name] = `http://127.0.0.1:${port}/`;
      return { server, port };
    };

    for (const [name, workspace] of Object.entries(workspaces)) {
      const { broken, isDown, reportsFault } = workspace;
      waits[name] = Infinity;
      const { server, port } = await serve(name, (response) => {
        if (broken && seconds() - start < BROKEN_SECONDS) {
          if (!reportsFault) {
            unseen.delete(name);
          }
          broken(response);
          return;
        }
        healthy(response);
      });
      if (broken) {
        healthyAt[name] = start + BROKEN_SECONDS;
      }
      if (isDown) {
        server.close();
        setTimeout(async () => {
          await listen(server, port);
          healthyAt[name] = seconds();
        }, BROKEN_SECONDS * 1000);
      }
    }
    for (const [name, { delay, page }] of Object.entries(healthyWorkspaces)) {
      await serve(name, page, delay);
    }
    const closed = createServer();
    const closedPort = await listen(closed);
    closed.close();
    const hasMessages = workspaces === WORKSPACES;
    if (hasMessages) {
      await serve('messages', (response) => messagePage(response, closedPort));
    }
    waits.notification = Infinity;
    waits.call = Infinity;
    const isWaiting = () =>
      (goals.has('notifications') && waits.notification === Infinity) ||
      (goals.has('calls') && waits.call === Infinity) ||
      (goals.has('workspace') &&
        (lost.size > 0 ||
          Object.keys(workspaces).some((name) => waits[name] === Infinity)));

    writeFileSync(path.join(profile, 'servers.json'), JSON.stringify(urls));
    writeFileSync(
      path.join(profile, 'overridden-settings.json'),
      JSON.stringify({ isInternalVideoChatWindowEnabled: true })
    );

    const stop = startApp(
      profile,
      (data) => {
        for (const [, event, url] of data.matchAll(
          /^@goal (\S+)(?: (\S+))?/gm
        )) {
          if (event === 'load-failed') {
            unseen.delete(Object.keys(urls).find((name) => urls[name] === url));
          } else if (event === 'crash') {
            unseen.delete('page crashes');
            healthyAt['page crashes'] = seconds();
          } else if (event === 'notification') {
            waits.notification = seconds() - sentAt;
          } else if (event === 'call-error') {
            waits.call = seconds() - sentAt;
          }
        }
      },
      {
        preloads: [PROBE],
        env: { RC_GOAL_CRASH_URL: urls['page crashes'] ?? 'none' },
      }
    );
    try {
      while (seconds() - start < limit && isWaiting()) {
        await wait(500);
      }
    } finally {
      await stop();
      servers.forEach((server) => {
        server.close();
        server.closeAllConnections();
      });
    }
    if (hasMessages && !sentAt) {
      throw new Error('the stub workspaces did not load');
    }
    if (goals.has('workspace') && unseen.size) {
      throw new Error(`the app did not meet: ${[...unseen].join(', ')}`);
    }
    const { notification, call, ...faults } = waits;
    return { notification, call, workspaces: faults, lost: [...lost] };
  });

// Seconds that the user waits after each failure, or Infinity, and the healthy
// workspaces that did not load. `goals` names the results to wait for.
export const measureFailures = async (goals) => {
  const others = await Promise.all(
    (goals.has('workspace') ? ONLY_WORKSPACE : []).map((workspace) =>
      runApp(workspace, {}, new Set(['workspace']), ONLY_LIMIT_SECONDS)
    )
  );
  const result = await runApp(WORKSPACES, HEALTHY, goals, LIMIT_SECONDS);
  return {
    ...result,
    workspaces: Object.assign(
      result.workspaces,
      ...others.map(({ workspaces }) => workspaces)
    ),
  };
};
