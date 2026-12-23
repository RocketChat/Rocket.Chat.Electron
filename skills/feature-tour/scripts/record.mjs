#!/usr/bin/env node
// Runs a tour of features in the running dev app (`yarn start`) on macOS, with real mouse and
// keyboard input. It records a captioned video, or with --guide a step-by-step guide with a
// screenshot for each caption. A tour file holds the scenes.
// Runbook: skills/feature-tour/SKILL.md. Usage: --help.
//
// The scenes and the waits run one after another, by design.
/* eslint-disable no-await-in-loop */
import { execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../..');
const CDP = path.join(repo, 'skills/dev-app-verify/scripts/cdp.mjs');
const WORK = path.join(repo, '.localdev/feature-tour');
const HID_SOURCE = path.join(here, 'hid.swift');
const HID = path.join(WORK, 'hid');
const FRONT_WAIT = 20;
// The window stays clear of the top-right corner, where macOS shows banners from other apps.
const WINDOW = { x: 16, y: 40, width: 1320, height: 860 };
const CAPTION_HEIGHT = 84;

const ENGINE_OPTIONS = {
  server: {
    type: 'string',
    required: true,
    description: 'The workspace to show, for example chat.example.com.',
  },
  scenes: {
    type: 'string',
    description:
      "The scenes to run, in this order. Default: all, in the tour's order.",
  },
  dry: {
    type: 'boolean',
    default: false,
    description: 'Run the scenes with no recording. Save the start frame.',
  },
  guide: {
    type: 'boolean',
    default: false,
    description:
      'Make a step-by-step guide, not a video: a screenshot for each caption, as Markdown, HTML and PDF.',
  },
  speed: {
    type: 'string',
    default: '6',
    description: 'Play each t.fast() wait this many times faster.',
  },
  out: {
    type: 'string',
    description:
      'The video file. Default: .localdev/feature-tour/<tour>-<time>.mp4.',
  },
};

const usage = (tourOptions = {}) => {
  const lines = (options) =>
    Object.entries(options)
      .map(
        ([name, { type, description = '' }]) =>
          `  --${name}${type === 'string' ? ' <value>' : ''}`.padEnd(26) +
          description
      )
      .join('\n');
  return `Usage: node skills/feature-tour/scripts/record.mjs <tour.mjs> --server <host> [options]

${lines(ENGINE_OPTIONS)}
${Object.keys(tourOptions).length ? `\nTour options:\n${lines(tourOptions)}\n` : ''}
Exit codes: 0 done, 1 a scene failed, 2 usage error, 3 the app left the front, 130 Ctrl+C. After 3 and 130, the recording is deleted.`;
};
const fail = (message, tourOptions) => {
  console.error(`record: ${message}\n\n${usage(tourOptions)}`);
  process.exit(2);
};

// The tour file comes first, because its options join the engine options.
const [tourArg, ...rest] = process.argv.slice(2);
if (tourArg === '--help' || tourArg === '-h') {
  console.log(usage());
  process.exit(0);
}
if (!tourArg || tourArg.startsWith('-')) fail('Name the tour file first.');
let tour;
try {
  tour = await import(pathToFileURL(path.resolve(tourArg)).href);
} catch (error) {
  fail(`Cannot load the tour ${tourArg}: ${error.message}`);
}
if (!tour.scenes) fail(`${tourArg} exports no scenes.`);
const tourOptions = tour.options ?? {};
if (rest.includes('--help') || rest.includes('-h')) {
  console.log(usage(tourOptions));
  process.exit(0);
}
const allOptions = { ...ENGINE_OPTIONS, ...tourOptions };
let opt;
try {
  opt = parseArgs({
    args: rest,
    options: Object.fromEntries(
      Object.entries(allOptions).map(
        ([name, { required, description, ...spec }]) => [name, spec]
      )
    ),
  }).values;
} catch (error) {
  fail(error.message, tourOptions);
}
for (const [name, { required }] of Object.entries(allOptions)) {
  if (required && opt[name] === undefined)
    fail(`--${name} is required.`, tourOptions);
}
const names = opt.scenes
  ? opt.scenes.split(',').map((name) => name.trim())
  : Object.keys(tour.scenes);
for (const name of names) {
  if (typeof tour.scenes[name] !== 'function') {
    fail(
      `Unknown scene "${name}". The tour has: ${Object.keys(tour.scenes).join(', ')}.`,
      tourOptions
    );
  }
}
const SERVER = opt.server;
const tourName = path.basename(tourArg, path.extname(tourArg));
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const out = path.resolve(
  opt.out ?? path.join(WORK, `${tourName}-${stamp}.mp4`)
);
const base = out.replace(/\.mp4$/, '');

const has = (command, args) => {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
if (!opt.dry && !opt.guide && !has('ffmpeg', ['-version']))
  fail('ffmpeg is missing. Install it with: brew install ffmpeg');
mkdirSync(WORK, { recursive: true });
mkdirSync(path.dirname(out), { recursive: true });
if (!existsSync(HID) || statSync(HID).mtimeMs < statSync(HID_SOURCE).mtimeMs) {
  if (!has('swiftc', ['--version']))
    fail('swiftc is missing. Install it with: xcode-select --install');
  execFileSync('swiftc', ['-O', HID_SOURCE, '-o', HID], { stdio: 'inherit' });
}
// Files from an earlier run with the same name would read as results of this run.
for (const file of readdirSync(path.dirname(out))) {
  const prefix = `${path.basename(base)}-`;
  if (
    file.startsWith(prefix) &&
    /^(fail-.+|sheet-\d+|guide-\d+|start)\.png$|^guide\.(md|html|pdf)$/.test(
      file.slice(prefix.length)
    )
  ) {
    rmSync(path.join(path.dirname(out), file));
  }
}

// Runs code in the dev app's main process. `win` is the main window and `wc` its webContents.
const main = (body) => {
  const code = `const win = electron.BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().endsWith('/app/index.html'));
if (!win) throw new Error('The main window is not found. Is yarn start running?');
const wc = win.webContents;
const settingsWindow = () => electron.BrowserWindow.getAllWindows().find((w) => w !== win && !w.isDestroyed() && /settings/i.test(w.webContents.getURL()));
const workspacePage = () => electron.webContents.getAllWebContents().find((c) => c.getType() === 'webview' && c.getURL().includes(${JSON.stringify(SERVER)}));
${body}`;
  const text = execFileSync(
    'node',
    [CDP, '--timeout', '600000', 'main', code],
    {
      encoding: 'utf8',
    }
  ).trim();
  return text && text !== 'undefined' ? JSON.parse(text) : undefined;
};

// Helpers in scope for every renderer script: wait for an element, find a button by its label.
const HELPERS = `
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
const waitFor = async (find, what, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    const el = find();
    if (el) return el;
  }
  throw new Error('not found: ' + what);
};
const byLabel = (label) => [...document.querySelectorAll('button')].find((b) => visible(b) && (b.getAttribute('aria-label') === label || b.title === label));
const byText = (selector, text) => [...document.querySelectorAll(selector)].filter(visible).find((e) => e.textContent.trim() === text);
`;
const script = (body) => `(async () => {${HELPERS}\n${body}\n})()`;

// Runs code in a renderer: the main window ('main'), the Settings window ('settings') or the workspace page ('page').
const run = (where, body) =>
  main(`
const target = ${JSON.stringify(where)} === 'settings' ? settingsWindow()?.webContents : ${JSON.stringify(where)} === 'page' ? workspacePage() : wc;
if (!target) throw new Error('There is no ${where} renderer.');
return target.executeJavaScript(${JSON.stringify(script(body))});`);
const ui = (body) => run('main', body);

// The screen point of an element, from an expression that finds it.
const at = (
  where,
  find,
  { scroll = false, fx = 0.5, fy = 0.5, dx = 0, dy = 0, timeout = 15000 } = {}
) =>
  main(`
const body = ${JSON.stringify(`const el = await waitFor(() => { const e = (${find}); const r = e?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? e : null; }, ${JSON.stringify(find.slice(0, 90))}, ${timeout});
${scroll ? "el.scrollIntoView({ block: 'center' }); await sleep(500);" : ''}
// A link that wraps has one box per line, and the middle of all of them can fall between the lines.
const b = el.getClientRects()[0] ?? el.getBoundingClientRect();
if (!globalThis.__demoPresses) { globalThis.__demoPresses = 0; addEventListener('pointerdown', () => globalThis.__demoPresses++, true); }
return { x: b.x + b.width * ${fx} + ${dx}, y: b.y + b.height * ${fy} + ${dy}, presses: globalThis.__demoPresses };`)};
const where = ${JSON.stringify(where)};
const host = where === 'settings' ? settingsWindow() : win;
if (!host) throw new Error('There is no ' + where + ' window.');
const helpers = ${JSON.stringify(HELPERS)};
const inPage = (contents, code) => contents.executeJavaScript('(async () => {' + helpers + code + '})()');
let p;
let offset = { x: 0, y: 0 };
if (where === 'page') {
  p = await inPage(workspacePage(), body);
  offset = await inPage(wc, ${JSON.stringify(`const v = [...document.querySelectorAll('webview')].find((v) => visible(v) && (v.getAttribute('src') || '').includes(${JSON.stringify(SERVER)})); const b = v.getBoundingClientRect(); return { x: b.x, y: b.y };`)});
} else {
  p = await inPage(host.webContents, body);
}
const cb = host.getContentBounds();
const point = { x: Math.round(cb.x + offset.x + p.x), y: Math.round(cb.y + offset.y + p.y), presses: p.presses };
// A point on the edge of the window or outside it would click the app behind the window.
if (point.x < cb.x + 6 || point.y < cb.y + 6 || point.x > cb.x + cb.width - 6 || point.y > cb.y + cb.height - 6)
  throw new Error('The point is outside the window: ' + JSON.stringify(point));
return point;`);

let PID = 0;
let lostFront = false;
const hid = (...args) => {
  try {
    execFileSync(HID, ['--pid', String(PID), ...args.map(String)], {
      stdio: 'inherit',
    });
  } catch (error) {
    // Exit 3: another app is in front, so the whole tour stops.
    if (error.status === 3) lostFront = true;
    throw error;
  }
};
// A screenshot is kept only when the app is in front before and after it.
const capture = (area, file) => {
  hid('check');
  execFileSync('screencapture', ['-x', '-R', area, file]);
  try {
    hid('check');
  } catch (error) {
    rmSync(file, { force: true });
    throw error;
  }
};
const move = (where, find, o) => {
  const p = at(where, find, o);
  hid('move', p.x, p.y);
  return p;
};
const step = (message) => console.log(`[demo] ${message}`);
// macOS can drop a posted press, for example when it only activates the window. A press that reached
// no element did nothing, so the engine sends it one more time.
const press = (command, where, find, o) => {
  const p = at(where, find, o);
  hid(command, p.x, p.y);
  if (run(where, 'return globalThis.__demoPresses') === p.presses) {
    step(
      `the ${command} at ${p.x},${p.y} did not reach the app: send it again`
    );
    hid(command, p.x, p.y);
  }
  return p;
};
const click = (where, find, o) => press('click', where, find, o);
const rclick = (where, find, o) => press('rclick', where, find, o);
const key = (...keys) => hid('key', ...keys);
const type = (text) => hid('text', text);
const label = (text) => `byLabel(${JSON.stringify(text)})`;
// True when the element exists, on screen or not. A scene scrolls it into view before it points at it.
const exists = (find, where = 'main') => run(where, `return !!(${find});`);

// The caption band is a window of the app, as wide as the main window and just under it.
// The recording takes in both, so each caption spans the video and covers no part of the app.
const setCaption = (text) =>
  main(`
const band = globalThis.__demoCaption;
if (band && !band.isDestroyed()) await band.webContents.executeJavaScript(${JSON.stringify(
    `document.getElementById('t').textContent = ${JSON.stringify(text)};`
  )});`);
// The window and caption band on screen, and when the scenes started.
let rect = null;
let recordStart = 0;

// A guide step shows the app at the last long pause of its caption: there the video lingers on
// the result, before the scene cleans up. A caption with no long pause shows its end.
const guideSteps = [];
let currentScene = null;
let pendingStep = null;
let pendingShot = null;
const shoot = () => {
  const [x, y, w, h] = rect.split(',').map(Number);
  const file = `${base}-guide-${String(guideSteps.length + 1).padStart(2, '0')}.png`;
  capture([x, y, w, h - CAPTION_HEIGHT].join(','), file);
  return file;
};
const shootStep = async () => {
  if (!pendingStep) return;
  if (!pendingShot) {
    await sleep(400);
    pendingShot = shoot();
  }
  guideSteps.push({ ...pendingStep, file: pendingShot });
  pendingStep = null;
  pendingShot = null;
};
const pause = async (ms) => {
  await sleep(ms);
  if (opt.guide && pendingStep && ms > 1000) pendingShot = shoot();
};
const caption = async (text) => {
  if (opt.guide && recordStart) {
    await shootStep();
    // The step belongs to the scene that set its caption, not to the scene that shoots it.
    pendingStep = text ? { text, scene: currentScene } : null;
  }
  return setCaption(text);
};
const CAPTION_PAGE = `<!doctype html><meta charset="utf-8"><style>
html, body { margin: 0; height: 100%; background: #111827; overflow: hidden; }
body { display: flex; align-items: center; justify-content: center; padding: 0 32px; box-sizing: border-box; }
#t { color: #fff; font: 700 30px/1.25 -apple-system, sans-serif; text-align: center; }
</style><div id="t"></div>`;

// A slow wait, such as an answer from a server, plays faster in the video.
const segments = [];
const fast = async (wait) => {
  const from = Date.now();
  try {
    return await wait();
  } finally {
    segments.push({
      from: (from - recordStart) / 1000,
      to: (Date.now() - recordStart) / 1000,
    });
  }
};

// Native menus open from the main process. Wait until one shows before pressing its keys.
const waitForMenu = () =>
  main(`
for (let i = 0; i < 60 && !globalThis.__demoMenuOpen; i++) await new Promise((r) => setTimeout(r, 100));
if (!globalThis.__demoMenuOpen) throw new Error('The menu did not open.');
await new Promise((r) => setTimeout(r, 350));`);
// A native menu opens with the item under the pointer highlighted, so a count of Down keys can
// pick the wrong item. The first letters of an item's label select that item.
const pickMenuItem = async (prefix) => {
  waitForMenu();
  type(prefix);
  await sleep(300);
  key('return');
};

// The engine keeps the user's clipboard and puts it back after the tour.
const clipboard = {
  clear: () =>
    main(`globalThis.__demoClipboard ??= { text: electron.clipboard.readText(), html: electron.clipboard.readHTML(), image: electron.clipboard.readImage() };
electron.clipboard.clear();`),
  read: () => main('return electron.clipboard.readText();'),
};

const t = {
  opt,
  scenes: names,
  // Each run has its own id, so a scene does not pick an item that an earlier run made.
  runId: new Date().toTimeString().slice(0, 5),
  main,
  run,
  ui,
  at,
  move,
  click,
  rclick,
  hid,
  key,
  type,
  label,
  exists,
  step,
  caption,
  fast,
  sleep: pause,
  waitForMenu,
  pickMenuItem,
  clipboard,
};

// Each run has its own temporary recording, so a cleanup never deletes a file of the user.
const mov = path.join(WORK, `${tourName}-${stamp}-${process.pid}.mov`);
let recorder = null;
let recorderClosed = null;
let recorderDone = false;
// Ctrl+C also stops the helper that runs. The tour then ends, and the app is restored.
let interrupted = false;
process.on('SIGINT', () => {
  interrupted = true;
});
let failure = null;
try {
  PID = main('return process.pid;');
} catch (error) {
  console.error(`[demo] ${error.message}`);
  process.exit(1);
}
// Nothing changes in the app before it is in front.
step(`waiting for the app: bring it to the front in ${FRONT_WAIT} seconds`);
try {
  hid('wait', FRONT_WAIT);
} catch {
  console.error('[demo] The app is not in front. Nothing changed. Run again.');
  process.exit(interrupted ? 130 : 3);
}
try {
  // --- Prepare (not recorded).
  step(`app pid ${PID}; tour ${tourName}; scenes: ${names.join(' ')}`);
  // The workspace starts at its home page, so no room from before the tour shows.
  main(`
const page = workspacePage();
if (!page) throw new Error('There is no view of ' + ${JSON.stringify(SERVER)} + '. Add the workspace and log in first.');
if (!new URL(page.getURL()).pathname.startsWith('/home')) {
  await page.executeJavaScript("location.assign('/home')");
  for (let i = 0; i < 150; i++) {
    await new Promise((r) => setTimeout(r, 200));
    if (!page.isLoading() && (await page.executeJavaScript("!!document.querySelector('.rcx-sidebar')"))) break;
  }
  await new Promise((r) => setTimeout(r, 2500));
}`);
  main(`
settingsWindow()?.close();
globalThis.__demoBounds ??= win.getBounds();
win.setBounds(${JSON.stringify(WINDOW)});
globalThis.__demoCaption?.destroy();
const band = new electron.BrowserWindow({ x: ${WINDOW.x}, y: ${WINDOW.y + WINDOW.height}, width: ${WINDOW.width}, height: ${CAPTION_HEIGHT}, frame: false, focusable: false, resizable: false, movable: false, hasShadow: false, show: false, skipTaskbar: true, backgroundColor: '#111827', webPreferences: { sandbox: true, javascript: true } });
globalThis.__demoCaption = band;
await band.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(${JSON.stringify(CAPTION_PAGE)}));
band.setAlwaysOnTop(true, 'floating');
band.showInactive();
// A notification of the app can show a private message.
globalThis.__demoShow ??= electron.Notification.prototype.show;
electron.Notification.prototype.show = function () {};
globalThis.__demoPopup ??= electron.Menu.prototype.popup;
globalThis.__demoMenuOpen = false;
electron.Menu.prototype.popup = function (...popupArgs) {
  this.once('menu-will-show', () => { globalThis.__demoMenuOpen = true; });
  this.once('menu-will-close', () => { globalThis.__demoMenuOpen = false; });
  return globalThis.__demoPopup.apply(this, popupArgs);
};
// A profile can have the message context menu off.
const contextMenuItem = electron.Menu.getApplicationMenu()?.getMenuItemById('enableContextMenu');
if (contextMenuItem && !contextMenuItem.checked && contextMenuItem.enabled) {
  contextMenuItem.click();
  globalThis.__demoContextMenu = true;
}
// The room list of each workspace shows private room names.
globalThis.__demoCss = [];
for (const page of electron.webContents.getAllWebContents().filter((c) => c.getType() === 'webview')) {
  globalThis.__demoCss.push([page.id, await page.insertCSS('.rcx-sidebar { filter: blur(8px) !important; }')]);
}`);
  // A store action selects the workspace in every navigation layout, also with no tabs on screen.
  ui(`
const { ipcRenderer } = require('electron');
const { servers } = await ipcRenderer.invoke('redux/get-initial-state');
const server = servers.find(({ url }) => url.includes(${JSON.stringify(`://${SERVER}`)}));
if (!server) throw new Error('not found: ' + ${JSON.stringify(`the workspace ${SERVER}`)});
await ipcRenderer.invoke('redux/action-dispatched', { type: 'side-bar/server-selected', payload: server.url });
await sleep(800);`);
  await tour.prepare?.(t);
  if (interrupted) throw new Error('Stopped with Ctrl+C.');
  hid('check');
  rect = main(`
win.show(); win.moveTop(); win.focus(); electron.app.focus({ steal: true });
await new Promise((r) => setTimeout(r, 800));
const b = win.getBounds();
return [b.x, b.y, b.width, b.height + ${CAPTION_HEIGHT}].join(',');`);
  hid('activate');
  await sleep(1000);
  const [x, y, w, h] = rect.split(',').map(Number);
  hid('move', x + w * 0.35, y + h * 0.5);

  if (opt.guide) {
    step(`guide ${rect}`);
  } else if (opt.dry) {
    await caption('The caption band spans the width of the video');
    await sleep(300);
    capture(rect, `${base}-start.png`);
    step(`start frame: ${base}-start.png`);
  } else {
    // --- Record.
    step(`record ${rect} -> ${mov}`);
    recorder = spawn(
      'screencapture',
      ['-v', '-C', '-k', '-x', '-R', rect, mov],
      {
        stdio: ['pipe', 'inherit', 'inherit'],
      }
    );
    recorderClosed = new Promise((resolve) => {
      const done = () => {
        recorderDone = true;
        resolve();
      };
      recorder.once('close', done);
      recorder.once('error', done);
    });
    // The watcher stops the recording when another app comes to the front.
    const watcher = spawn(
      HID,
      ['--pid', String(PID), 'watch', String(recorder.pid)],
      { stdio: 'inherit' }
    );
    watcher.on('exit', (code) => {
      // Any other end than the end of the recorder leaves the recording without a guard.
      if (code !== 0) lostFront = true;
    });
    watcher.on('error', () => {
      lostFront = true;
    });
    await sleep(1500);
  }
  recordStart = Date.now();
  // A failed scene closes any open menu, and the tour goes on, so one run shows the rest.
  for (const name of names) {
    step(`scene ${name}`);
    currentScene = name;
    try {
      await tour.scenes[name](t);
    } catch (error) {
      failure = error;
      // A guide leaves out the step that failed.
      pendingStep = null;
      pendingShot = null;
      const message = String(error.message);
      console.error(
        `[demo] scene ${name} failed: ${message.split('\n').find((l) => /^(cdp|hid):/.test(l)) ?? message.split('\n')[0].slice(0, 200)}`
      );
      if (interrupted || lostFront) break;
      try {
        capture(rect, `${base}-fail-${name}.png`);
      } catch {
        // The screenshot only helps to find the cause.
      }
      try {
        key('escape');
      } catch {
        // No menu is open, or the app is not in front: the next check stops the tour.
      }
    }
    if (interrupted || lostFront || recorderDone) break;
  }
  if (opt.guide && !interrupted && !lostFront) await shootStep();
} catch (error) {
  failure = error;
  console.error(`[demo] ${error.message}`);
} finally {
  if (recorder) {
    step('stop recording');
    if (recorderDone && !lostFront && !interrupted) {
      failure ??= new Error('The recorder ended early, so the video is cut.');
      console.error(`[demo] ${failure.message}`);
    }
    if (!recorderDone) recorder.kill('SIGINT');
    await recorderClosed;
  }
  step('restore the app');
  // An aborted guide step gets no screenshot.
  pendingStep = null;
  pendingShot = null;
  try {
    await setCaption('');
  } catch (error) {
    console.error(`[demo] caption: ${error.message}`);
  }
  try {
    await tour.restore?.(t);
  } catch (error) {
    console.error(`[demo] tour restore: ${error.message}`);
  }
  try {
    main(`
settingsWindow()?.close();
for (const [id, key] of globalThis.__demoCss ?? []) await electron.webContents.fromId(id)?.removeInsertedCSS(key).catch(() => {});
if (globalThis.__demoShow) electron.Notification.prototype.show = globalThis.__demoShow;
if (globalThis.__demoPopup) electron.Menu.prototype.popup = globalThis.__demoPopup;
if (globalThis.__demoContextMenu) electron.Menu.getApplicationMenu()?.getMenuItemById('enableContextMenu')?.click();
if (globalThis.__demoClipboard) {
  const { text, html, image } = globalThis.__demoClipboard;
  if (text || html || !image.isEmpty()) electron.clipboard.write({ text, html, ...(image.isEmpty() ? {} : { image }) });
  else electron.clipboard.clear();
}
if (globalThis.__demoBounds) win.setBounds(globalThis.__demoBounds);
globalThis.__demoCaption?.destroy();
for (const name of ['__demoCaption', '__demoBounds', '__demoShow', '__demoPopup', '__demoMenuOpen', '__demoContextMenu', '__demoClipboard', '__demoCss']) delete globalThis[name];`);
  } catch (error) {
    console.error(`[demo] restore: ${error.message}`);
  }
}

if (interrupted) {
  rmSync(mov, { force: true });
  console.error(
    '[demo] Stopped with Ctrl+C. The app is restored, and the recording is deleted.'
  );
  process.exit(130);
}
if (lostFront) {
  // The recording can show another app, so it is not kept.
  rmSync(mov, { force: true });
  console.error(
    '[demo] The app left the front. The tour stopped, and a recording is deleted. Run again.'
  );
  process.exit(3);
}
if (recorder) {
  if (!existsSync(mov)) throw new Error(`screencapture wrote no file: ${mov}`);
  // The t.fast() waits play faster. The rest plays at normal speed.
  const speed = Number(opt.speed);
  const parts = [];
  let cursor = 0;
  for (const { from, to } of segments) {
    if (from > cursor) parts.push([cursor, from, 1]);
    parts.push([from, to, speed]);
    cursor = to;
  }
  parts.push([cursor, null, 1]);
  const streams = parts.map(
    ([a, b, s], i) =>
      `[0:v]trim=start=${a.toFixed(2)}${b === null ? '' : `:end=${b.toFixed(2)}`},setpts=(PTS-STARTPTS)/${s},scale=1280:-2[v${i}]`
  );
  const filter = `${streams.join(';')};${parts.map((_, i) => `[v${i}]`).join('')}concat=n=${parts.length}:v=1:a=0[out]`;
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      mov,
      '-filter_complex',
      filter,
      '-map',
      '[out]',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '22',
      '-movflags',
      '+faststart',
      out,
    ],
    { stdio: 'inherit' }
  );
  rmSync(mov);
  // Contact sheets, one frame each 3 seconds, for the privacy review before anyone sees the video.
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-loglevel',
      'error',
      '-i',
      out,
      '-vf',
      'fps=1/3,scale=640:-2,tile=4x4',
      `${base}-sheet-%02d.png`,
    ],
    {
      stdio: 'inherit',
    }
  );
  step(`done: ${out}`);
  step(`review these before you share the video: ${base}-sheet-*.png`);
}
if (opt.guide && guideSteps.length) {
  // The tour can give the guide a title, text before and after the steps, a heading for the
  // steps of each scene, and a note under a step. The text parts are HTML.
  const {
    title = tourName,
    intro = '',
    outro = '',
    sections = {},
    notes = {},
  } = tour.guide ?? {};
  const escape = (text) =>
    text.replace(
      /[&<>"]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]
    );
  const parts = [];
  let section = null;
  guideSteps.forEach(({ text, file, scene }, i) => {
    if (sections[scene] && sections[scene] !== section) {
      section = sections[scene];
      parts.push({ heading: section });
    }
    parts.push({
      n: i + 1,
      text,
      image: path.basename(file),
      note: notes[text],
    });
  });
  const md = `${base}-guide.md`;
  writeFileSync(
    md,
    `# ${title}\n\n${intro ? `${intro}\n\n` : ''}${parts
      .map((part) =>
        part.heading
          ? `## ${part.heading}\n`
          : `${part.n}. ${part.text}\n\n   ![${part.text}](${part.image})\n${part.note ? `\n   ${part.note}\n` : ''}`
      )
      .join('\n')}${outro ? `\n${outro}\n` : ''}`
  );
  const html = `${base}-guide.html`;
  writeFileSync(
    html,
    `<!doctype html><html><head><meta charset="utf-8"><title>${escape(title)}</title><style>
@page { size: A4; margin: 14mm; }
body { font: 11pt/1.45 -apple-system, "Helvetica Neue", sans-serif; color: #1f2329; max-width: 900px; margin: 0 auto; }
h1 { font-size: 20pt; margin: 0 0 6pt; }
h2 { font-size: 14pt; margin: 18pt 0 6pt; border-bottom: 1px solid #e4e7ea; padding-bottom: 3pt; }
.step { break-inside: avoid; margin: 0 0 12pt; }
.step h3 { font-size: 11pt; margin: 0 0 4pt; display: flex; gap: 8pt; align-items: baseline; }
.step h3 span { background: #156ff5; color: #fff; border-radius: 10pt; min-width: 16pt; text-align: center; font-size: 9pt; padding: 1pt 4pt; }
.step img { width: 100%; border: 1px solid #e4e7ea; border-radius: 4pt; }
.note { font-size: 9.5pt; color: #6c727a; margin: 3pt 0 0; }
</style></head><body><h1>${escape(title)}</h1>${intro}${parts
      .map((part) =>
        part.heading
          ? `<h2>${escape(part.heading)}</h2>`
          : `<section class="step"><h3><span>${part.n}</span>${escape(part.text)}</h3><img src="${part.image}" alt="${escape(part.text)}">${part.note ? `<p class="note">${part.note}</p>` : ''}</section>`
      )
      .join('')}${outro}</body></html>`
  );
  // The dev app prints the page, so the PDF needs no other browser.
  const pdf = `${base}-guide.pdf`;
  try {
    main(`
const page = new electron.BrowserWindow({ show: false });
try {
  await page.loadFile(${JSON.stringify(html)});
  const data = await page.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
  require('node:fs').writeFileSync(${JSON.stringify(pdf)}, data);
} finally {
  page.destroy();
}`);
    step(`guide: ${pdf}`);
  } catch (error) {
    console.error(`[demo] the PDF failed: ${error.message}`);
  }
  step(`guide: ${md} and ${html}`);
  step(
    `review each screenshot before you share the guide: ${base}-guide-*.png`
  );
}
if (failure) process.exitCode = 1;
