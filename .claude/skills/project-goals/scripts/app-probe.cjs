// Runs inside the app that app.mjs starts. It crashes the page of one stub
// workspace and prints what the user would see, one "@goal" line per event.
const electron = require('electron');

const { app, webContents } = electron;
const print = (...words) =>
  process.stdout.write(`\n@goal ${words.join(' ')}\n`);

// A stub page must never reach the user's browser.
electron.shell.openExternal = async () => undefined;

const { show } = electron.Notification.prototype;
electron.Notification.prototype.show = function showAndPrint() {
  print('notification');
  return show.call(this);
};

let hasCrashed = false;
app.on('web-contents-created', (_event, contents) => {
  contents.on('did-fail-load', (_failure, _code, _text, url, isMainFrame) => {
    if (isMainFrame) {
      print('load-failed', url);
    }
  });
  contents.on('did-finish-load', () => {
    if (
      !hasCrashed &&
      contents.getType() === 'webview' &&
      contents.getURL().startsWith(process.env.RC_GOAL_CRASH_URL)
    ) {
      hasCrashed = true;
      setTimeout(() => {
        print('crash');
        contents.forcefullyCrashRenderer();
      }, 2000);
    }
  });
});

const isErrorShown = `document.getElementById('error-overlay-root')?.classList.contains('show')`;
const timer = setInterval(async () => {
  const callWindow = webContents
    .getAllWebContents()
    .find((contents) => contents.getURL().includes('video-call-window.html'));
  if (await callWindow?.executeJavaScript(isErrorShown).catch(() => false)) {
    clearInterval(timer);
    print('call-error');
  }
}, 500);
