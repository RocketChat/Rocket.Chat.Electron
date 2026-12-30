// Preload for a dev app that runs while the user keeps working: its windows
// never appear, it never becomes the active app, and it stays off the real
// development profile. Runbook: skills/dev-app-verify/SKILL.md, "Background
// instance". Load it with `electron -r <this file> . --user-data-dir=<dir>`.
const EventEmitter = require('node:events');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const electron = require('electron');

const { app } = electron;

// The app replaces console.log and drops these lines at its default log level.
const print = (line) => {
  const profile = app.getPath('userData');
  // "Reset app data" removes the folder.
  fs.mkdirSync(profile, { recursive: true });
  fs.appendFileSync(
    path.join(profile, 'background.log'),
    `[background] ${line}\n`
  );
};

// A native dialog of a hidden app blocks the main process where nobody sees
// it, also the alert of an error at load, so the dialogs are patched first.
// Each dialog prints its text and gets its cancel answer. Check dialogs in
// the foreground lane.
// Some dialogs set no cancelId, and the app translates its buttons, so the
// cancel button is found by the "cancel" and "no" labels of every language.
const i18nDir = path.join(__dirname, '..', '..', '..', 'src', 'i18n');
const cancelLabels = new Set(['cancel', 'no']);
for (const file of fs.readdirSync(i18nDir)) {
  if (file.endsWith('.i18n.json')) {
    const { dialog = {} } = JSON.parse(
      fs.readFileSync(path.join(i18nDir, file), 'utf8')
    );
    for (const { cancel, no } of Object.values(dialog)) {
      [cancel, no]
        .filter(Boolean)
        .forEach((label) => cancelLabels.add(label.toLowerCase()));
    }
  }
}
const answerOf = (args) => {
  // The call is (options) or (window, options).
  const options = args.at(-1) ?? {};
  print(
    `dialog answered: ${options.title ?? ''} ${options.message ?? ''} ${options.detail ?? ''}`
  );
  // Electron's own default: the first "Cancel" or "No" button, else 0.
  const cancelIndex = (options.buttons ?? []).findIndex((label) =>
    cancelLabels.has(String(label).replace(/&/g, '').toLowerCase())
  );
  const response = options.cancelId ?? Math.max(0, cancelIndex);
  return { response, checkboxChecked: false };
};
electron.dialog.showMessageBox = async (...args) => answerOf(args);
electron.dialog.showMessageBoxSync = (...args) => answerOf(args).response;
electron.dialog.showErrorBox = (title, content) =>
  print(`error box: ${title} ${content}`);
electron.dialog.showOpenDialog = async (...args) => {
  answerOf(args);
  return { canceled: true, filePaths: [] };
};
electron.dialog.showSaveDialog = async (...args) => {
  answerOf(args);
  return { canceled: true, filePath: '' };
};

// The app relaunches itself without this preload and profile. That would start
// a visible app on the real development profile, so a relaunch repeats the
// arguments of the first launch and adds the new ones, such as --disable-gpu.
// The environment keeps the first arguments: a one-time --reset-app-data must
// not come back in the next relaunch.
process.env.RC_VERIFY_ARGS ??= JSON.stringify(
  process.argv.slice(1).filter((arg) => arg !== '--reset-app-data')
);
const launchArgs = JSON.parse(process.env.RC_VERIFY_ARGS);
const relaunch = app.relaunch.bind(app);
app.relaunch = ({ args = [] } = {}) =>
  relaunch({
    args: [...launchArgs, ...args.filter((arg) => !launchArgs.includes(arg))],
  });

// setUserDataDirectory() moves a development build to the real dev profile
// and takes its single-instance lock. Keep the --user-data-dir profile.
const setPath = app.setPath.bind(app);
app.setPath = (name, value) => {
  if (name !== 'userData') {
    setPath(name, value);
  }
};
// The logs of the user's app are in ~/Library/Logs/<app name>. Keep this
// instance's logs in its profile.
const logsDir = path.join(app.getPath('userData'), 'logs');
app.setAppLogsPath(logsDir);

// A window created with `show: true` appears from native code, so the
// constructor gets `show: false`. The electron exports are read-only getters,
// so the app receives a proxy of the module. The class keeps the name
// BrowserWindow: getAllWindows() and fromWebContents() check the name.
const HiddenBrowserWindow = class BrowserWindow extends electron.BrowserWindow {
  constructor(options = {}) {
    super({ ...options, show: false });
  }
};

const doNothing = () => undefined;
// maximize() and setFullScreen() also put a hidden window on screen.
for (const name of [
  'show',
  'showInactive',
  'focus',
  'moveTop',
  'maximize',
  'setFullScreen',
]) {
  electron.BrowserWindow.prototype[name] = doNothing;
}
app.focus = doNothing;
if (app.dock) {
  app.dock.show = () => Promise.resolve();
  app.dock.bounce = () => -1;
}

// The app that opens rocketchat: and tel: links is a setting of the user's
// computer, so a hidden run must not claim it.
app.setAsDefaultProtocolClient = () => true;

// A tray icon would appear in the user's menu bar. The app gets a stand-in
// that accepts each call: the app reads no return value from its tray.
const HiddenTray = class Tray extends EventEmitter {
  constructor() {
    super();
    return new Proxy(this, {
      get: (target, key) =>
        key in target ? Reflect.get(target, key) : () => undefined,
    });
  }
};

// A notification banner would appear on the user's screen. The app still gets
// the 'show' event. Check notifications in the foreground lane.
electron.Notification.prototype.show = function showNothing() {
  setImmediate(() => this.emit('show'));
};

const replaced = { BrowserWindow: HiddenBrowserWindow, Tray: HiddenTray };
const patched = new Proxy(electron, {
  get: (target, key) =>
    key in replaced ? replaced[key] : Reflect.get(target, key),
});
const load = Module._load;
Module._load = function loadElectron(request, ...rest) {
  const loaded = load.call(this, request, ...rest);
  if (request === 'electron-log') {
    // electron-log builds its own default path and ignores setAppLogsPath().
    loaded.transports.file.resolvePathFn = (variables) =>
      path.join(logsDir, variables.fileName);
  }
  return request === 'electron' ? patched : loaded;
};

// 'prohibited' means no Dock icon, no menu bar, and no activation, even if
// some code calls activate. Set it before and after the app finishes launching.
const keepInBackground = () => {
  if (process.platform === 'darwin') {
    app.setActivationPolicy('prohibited');
  }
};
keepInBackground();
app.on('will-finish-launching', keepInBackground);
app.whenReady().then(keepInBackground);

// A hidden or covered window stops painting, and a capture then returns an
// old frame with no error.
app.on('web-contents-created', (_event, contents) => {
  contents.setBackgroundThrottling(false);
  // Electron builds a window.open() window from its own BrowserWindow, not
  // from the proxy, so each 'allow' answer gets show: false. The first call
  // keeps the default answer, 'allow', for contents with no handler.
  const setHandler = contents.setWindowOpenHandler.bind(contents);
  contents.setWindowOpenHandler = (handler) =>
    setHandler((details) => {
      const answer = handler(details);
      return answer?.action === 'allow'
        ? {
            ...answer,
            overrideBrowserWindowOptions: {
              ...answer.overrideBrowserWindowOptions,
              show: false,
            },
          }
        : answer;
    });
  contents.setWindowOpenHandler(() => ({ action: 'allow' }));
});

print(`userData=${app.getPath('userData')} pid=${process.pid}`);
