---
name: dev-app-verify
description: Build, run, drive and screenshot the Rocket.Chat Desktop dev app through its main-process inspector. By default it runs a background instance whose windows never appear or take focus, so the user keeps working. It pairs with a local Docker test server (scripts/background.sh, scripts/test-server.sh). Use the scripts/cdp.mjs CLI. It evaluates in the main process or in a server webview, adds a server, logs in, clicks, types and reloads a webview. It also triggers menu items (Simulate Download/Update), captures screenshots and quits cleanly. Use whenever a UI change needs runtime or visual verification that component tests cannot see (paint, clipping, colors, animation, layout). Also reproduces a field report on a real workspace with the packaged app over CDP (scratch profile, REST-token login, iframes inside webviews).
---

# Verify UI in the running dev app

`yarn start` starts Electron with `--inspect=9339`. This is the
main-process Node inspector. The app has **no renderer CDP port**. Every step
below drives the app through that socket: real menus, real Redux, real paint.

This skill drives the local macOS dev machine. Its commands (`pkill`, `/tmp`
paths) are macOS-specific by design. It has no Windows variants.

## When to use

- A UI change needs visual proof. Component tests cannot see paint. A clipped
  SVG passes every DOM assertion.
- You need to run the simulate flows (`Simulate Download` /
  `Simulate Update Flow`) and screenshot them at specific progress points.
- You need computed styles, bounding boxes, or DOM structure from the live
  renderer.

## Set up a clean checkout

You need macOS, Node 22 or later, Yarn (the repo pins its version) and, for
the local test server, Docker. Run every command of this skill from the
repository root:

```sh
yarn install
yarn build     # writes app/. Run it again after each source change.
```

Then start the background instance below. A new git worktree needs both
commands too: `app/` and `node_modules/` are not in git.

## Choose the lane: the user keeps the machine

The user works on this machine while you check. Pick the first lane that can
show the change:

1. **Background instance** (default). Everything the app draws itself: the
   root window, the workspace, the agent panel, settings, modals and menus
   made of Fuselage. Real clicks and keys work through
   `webContents.sendInputEvent`, also in a hidden window.
2. **mOSdat VMs**: the look and behavior on Windows and Linux.
3. **Foreground**: what only macOS draws (native menus, the tray menu,
   notifications, native dialogs, the Dock badge, focus behavior, global
   shortcuts, drag and drop). Collect these checks, ask the user for a free
   machine, and run them together only after the user says go.

### Background instance

`scripts/background.sh` starts the built app (`app/`) with
`scripts/background.cjs` preloaded:

- Its windows never appear, and the app never becomes the active app. It has
  no Dock icon. `show`, `focus`, `moveTop`, `maximize` and `setFullScreen` do
  nothing, and each `window.open()` window stays hidden.
- It shows no tray icon and no notification banner. The app still gets the
  `show` event of each notification. Check the tray and notifications in the
  foreground lane.
- Native dialogs do not open, also the open and save panels. Each one prints
  `[background] dialog answered:` with its text to
  `<profile>/background.log`, and gets its cancel answer. An error at load
  prints `[background] error box:`. Check dialogs in the foreground lane.
- It can start the `app/` of another checkout: run its Electron with
  `-r <this checkout>/skills/dev-app-verify/scripts/background.cjs`.
- It uses its own profile, so it runs next to the user's `yarn start` and
  writes nothing to the real profiles or logs. The app logs are in
  `<profile>/logs/`, and the process output is in `<profile>/background.log`.
- Throttling is off, so each capture shows the current frame.

```sh
CDP() { node skills/dev-app-verify/scripts/cdp.mjs --port 9340 "$@"; }
export DEV_APP_USER=verify-admin DEV_APP_PASSWORD=verify-admin-pass
skills/dev-app-verify/scripts/test-server.sh &&   # see "Local test server"
  skills/dev-app-verify/scripts/background.sh 9340 /tmp/rc-verify-profile &&
  CDP add-server http://localhost:3300 &&
  CDP login localhost:3300 &&
  CDP click webview:localhost:3300 'a[href*="/direct/"]' &&
  CDP click webview:localhost:3300 'textarea[name=msg]' &&
  CDP type webview:localhost:3300 $'hello\n' &&   # the line break presses Enter
  CDP capture app/index.html /tmp/root.png &&      # then read the PNG
  CDP quit                                       # before the next launch
```

`background.sh` returns when the app is ready, and the app keeps running. It
exits 1 and prints the end of the log when the app does not start. Keep the
`&&` after it: port 9340 can belong to another instance, and the next commands
would drive that one. Your next shell call can be a new shell: define `CDP`
again there.

Do not start a second `yarn start` for checks. It always uses inspector port 9339,
and its restarts take focus. Use `yarn build` and `background.sh`.

### Local test server

Put test data on the local server, not on a shared workspace. Use
open.rocket.chat only when a check needs a real workspace.

```sh
skills/dev-app-verify/scripts/test-server.sh   # returns when the server answers
```

It starts Docker Desktop when Docker is not running, and hides the window that
Docker Desktop opens in front of the user.

Stop it when you finish. The data stays for the next run:

```sh
docker compose -f skills/dev-app-verify/test-server/compose.yml stop
```

It serves Rocket.Chat 8.9.2 on http://localhost:3300 with the admin
`verify-admin` / `verify-admin-pass`. Set `RC_IMAGE` for another version. A
proxy adds the client IP, because 8.x refuses a socket login without it and
the web client then stays on its loading screen.

## Packaged build on a real workspace

To reproduce a field report against a real workspace, use the packaged app
with a scratch profile and `--remote-debugging-port`. The dev build is not
needed for that. Follow `skills/dev-app-verify/packaged-repro.md`. It uses
the `targets`, `eval` and `frame` commands of `scripts/cdp.mjs`.

## Before connecting: the three pitfalls

1. **Watcher restarts kill everything.** The rollup watcher restarts the
   whole app when ANY bundle rebuilds, including after a subagent's last
   file save. Before a timing-sensitive run, wait until the `yarn start` log
   shows no `bundles src/` or `Restarting main process` lines for 12–15s. A
   builder's "finished" report can arrive before its final saves reach the
   watcher.
2. **Occluded windows lie.** macOS stops painting occluded windows, and
   `capturePage` returns the last painted frame with no error. Screenshots
   freeze while the DOM moves. Use the `capture` command: it turns throttling
   off and fails when no new frame paints. Never call `show()`, `focus()` or
   `moveTop()` to get a frame: they bring the app in front of the user's work.
3. **Singleton wedges.** If the inspector port refuses connections while an
   Electron process exists, two instances raced the SingletonLock.
   - Background instance: run `CDP quit`. If the port still does not answer,
     stop the instance by its profile folder, which no other process has:
     `pkill -f -- '--user-data-dir=/tmp/rc-verify-profile'`. Then start
     `background.sh` again. Never kill by port or by worktree: port 9340 can
     belong to another program, and the user's `yarn start`, `tsc` and Jest
     run in the worktree too.
   - The user's `yarn start` (foreground lane only, after the user agrees):
     run `pkill -9 -f "<worktree-name>"`, wait, then start a single fresh
     `yarn start` (cold boot ≈ 30s).

## The script: `scripts/cdp.mjs`

Use `skills/dev-app-verify/scripts/cdp.mjs` for every inspector call. Do not
write your own inspector helper. The script is plain Node ESM with no
dependencies. It needs Node 22 or later (global `fetch` and `WebSocket`).
Run it from the repository root:

```sh
CDP() { node skills/dev-app-verify/scripts/cdp.mjs --port 9340 "$@"; }
CDP --help
```

The examples below use this `CDP` function, so they drive the background
instance on port 9340. Port 9339 is the user's own `yarn start` app. Pass
`--port 9339` only in the foreground lane, after the user agrees: `quit` or a
menu click there changes the app that the user works in.

| Command                                    | What it does                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------- |
| `main '<expr>'`                            | Evaluates in the main process and prints the result as JSON.                          |
| `webview <url-part> '<expr>'`              | Runs JS in the page of the one server webview whose URL includes `<url-part>`.        |
| `add-server <url>`                         | Opens the add-server view, fills the form, submits it, and waits for the new webview. |
| `login <url-part>`                         | Logs in on that webview with `DEV_APP_USER` and `DEV_APP_PASSWORD`.                   |
| `reload-webview <url-part>`                | Reloads that webview from the root window.                                            |
| `capture <target> <file.png>`              | Saves a PNG of a window or a webview, and fails when no new frame paints.             |
| `click <target> <selector>`                | Real mouse click in the middle of an element. Waits for the element.                  |
| `type <target> <text>`                     | Real key presses into the focused text field. A line break presses Enter.             |
| `quit`                                     | Calls `app.quit()` and waits until the port closes and the process exits.             |
| `targets`                                  | Packaged app: lists the CDP targets (type, URL, id).                                  |
| `eval <target> '<expr>'`                   | Packaged app: evaluates in one page, webview or iframe target.                        |
| `frame <target> <frame-url-part> '<expr>'` | Packaged app: evaluates in an iframe of that target.                                  |

Options and exit codes:

- `--port <n>` sets the CDP port. The default is 9339 for the dev app
  commands and 9222 for `targets`, `eval` and `frame`.
- `--timeout <ms>` sets the time limit of one command. The default is 30000.
- Put `--` before an expression that starts with `--`.
- Exit code 0 is success. Exit code 1 is a failure: an exception, a timeout,
  no matching webview or target, or no inspector. Exit code 2 is a usage error.
- The script prints errors on stderr with a `cdp:` prefix.

`<target>` of `capture`, `click` and `type` is a part of a window URL
(`app/index.html` is the root window) or `webview:<url-part>`.

### `main` and `webview` expressions

- Give an expression (`electron.app.getVersion()`) or a function body that
  uses `return`. `await` works in both forms.
- In `main`, `require` and `electron` are in scope. The script binds
  `require` to `process.mainModule.require`, because bare `require` is
  missing in the inspector scope.
- The result must survive JSON. A `BrowserWindow` or a DOM node does not.
  Return plain values.
- An exception prints its stack and exits 1. A timeout exits 1. The code can
  still run in the app after a timeout.
- `webview` exits 1 when no webview URL or more than one webview URL includes
  `<url-part>`. It then lists every webview URL. An empty entry is a webview
  that has not committed a page yet. For example, its server is down.
- A webview exists only for a server that the app loaded. To load a server,
  select it with its menu item. The menu item id is the server URL:

  ```sh
  CDP main 'electron.Menu.getApplicationMenu().getMenuItemById("https://open.rocket.chat/").click(); return "clicked"'
  ```

- To list the webview URLs:

  ```sh
  CDP main 'electron.webContents.getAllWebContents().filter((wc) => wc.getType() === "webview").map((wc) => wc.getURL())'
  ```

### Root window

The root window is the one `BrowserWindow` that loads `app/index.html`
(`src/ui/main/rootWindow.ts`). The Settings, Downloads, Log Viewer and other
windows load their own `app/*-window.html`, and none of them has a parent.
In a live test, `getAllWindows()` listed the newest window first, and a
parent or title test returned an open Downloads window. Use this exact
expression. Do not re-derive it:

```js
electron.BrowserWindow.getAllWindows().find(
  (w) => !w.isDestroyed() && w.webContents.getURL().includes('/app/index.html')
);
```

Use it only after the app creates the root window. During startup, a hidden
temporary window also loads `app/index.html` until the root window replaces
it.

### Recipes

Trigger a real flow through a menu item id. Assert the gate and the item
before you click. A missing or disabled item does nothing, and the call still
returns `clicked`:

```sh
CDP main '
const menu = electron.Menu.getApplicationMenu();
if (!menu?.getMenuItemById("developerMode")?.checked) throw new Error("developerMode gate is off");
const item = menu.getMenuItemById("simulateDownload");
if (!item) throw new Error("simulateDownload menu item not found");
if (!item.enabled) throw new Error("simulateDownload menu item is disabled");
item.click();
return "clicked";'
```

Read renderer truth from the root window (computed styles before pixels for
diagnosis):

```sh
CDP main '
const w = electron.BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.getURL().includes("/app/index.html"));
return w.webContents.executeJavaScript(`(() => {
  const b = document.querySelector("button[data-downloads-status]");
  return { status: b?.getAttribute("data-downloads-status"), rect: b && b.getBoundingClientRect().toJSON() };
})()`);'
```

Screenshot a window or a webview, then read the PNG. To get a region, crop
the PNG:

```sh
CDP capture app/index.html /tmp/ui_check.png       # root window
CDP capture webview:localhost:3300 /tmp/page.png   # one server page
```

Before you trust a screenshot of a change, make the change visible in the
DOM first (read it with `webview` or `main`), then capture.

Read a server page:

```sh
CDP webview open.rocket.chat '({ title: document.title, readyState: document.readyState })'
```

### `add-server`

- The command clicks the `addNewServer` menu item, fills the URL, and clicks
  Connect. It waits for a new server webview and prints its URL.
- It does not submit when a root `<webview>` partition already includes the
  host of the URL. Each server webview has the partition
  `persist:<server url>`. The command then prints `alreadyAdded`.
- It refuses to submit when the form did not keep the typed URL. An empty
  form adds the default server `https://open.rocket.chat/`.
- A rejected URL exits 1 with the form error text.
- Adding a server writes to the profile of the instance.

### `login`

- Set `DEV_APP_USER` and `DEV_APP_PASSWORD` in the environment. The script
  has no default credentials. It replaces the password with `***` in all
  output.
- The command waits for the login form, fills it, and submits it. Success is
  a login token in the page's `localStorage` and no login form.
- The command does not fill the form when the page changed to a new document
  after it found the form. It checks this in the same page call that fills
  the form.
- When the page already has a token and no form, the command prints
  `alreadyLoggedIn` and submits nothing.
- The command does not answer a two-factor prompt. It exits 1 and prints the
  dialog text. Use a user without two-factor authentication.
- "Logged in" does not mean painted. A capture right after `login` can show an
  empty page. Run `click` first, because it waits for its element, or poll the
  page with `webview`.
- Use a dedicated test user for each run. A helper that calls `users.logout`
  on a shared admin removes all of that user's tokens on the server. The
  stored resume token then fails, and the web client removes its login keys.
  That looks exactly like a desktop session bug.

### `click` and `type`

- Prefer them to `element.click()` in a `webview` expression. They send real
  input events, so they also prove that a user can reach the element.
- `click` exits 1 when no element matches before the timeout, or when another
  element covers it. The error shows the covering element.
- `type` exits 1 when no text field has the focus. Click the field first.

### `reload-webview`

- Do NOT send CDP `Page.reload` to a webview target. That reloads the root
  window and rebuilds the webview. It also causes "Server view became
  unresponsive" stalls.
- The command calls `<webview>.reload()` on the matching element of the root
  renderer. It finds the element by `getWebContentsId()`.
- It waits until the page has a new `performance.timeOrigin` and stops
  loading. It exits 1 when the root window `performance.timeOrigin` changed.
- "Reloaded" means the document finished loading. The web client can still
  be booting. Poll the page with `webview` for the state that you need.
- To read Redux state from the root renderer, walk the root React fiber for
  `memoizedProps.store`.

### `quit`

- The command calls `app.quit()` and closes its inspector socket at once. The
  app waits for open debugger sessions before it exits.
- It then waits until the port closes and the main process exits. It kills
  nothing.
- Dev-mode quit can hang, for example while another inspector client stays
  connected. The command then exits 1 and tells you what is still open.
- A quit that hangs at 0% CPU in `fse_instance_destroy` (`fsevents.node`) →
  `napi_release_threadsafe_function` → `uv_mutex_lock` comes from the
  `chokidar` reload watchers that older branches start in
  `src/app/main/dev.ts`. On 2026-12-09 the quit hung there in 3 of 3 runs,
  and in 0 of 3 runs without the watchers. The `yarn start` runner restarts
  the app after each rebuild, so the app does not need the watchers. To find
  the hang, run `sample <pid> 2` and find `fse_instance_destroy` in the main
  thread. The runner sends SIGKILL 2.5 s after its own quit request, so a
  normal restart hides this hang.
- Do NOT kill the app while it quits. Quit takes 0.5–16 s. A kill can tear the
  last record of the Local Storage leveldb log. After that, leveldb silently
  drops every later write, and each new login token is lost. The sign is
  `Corruption: checksum mismatch` in the profile's Local Storage
  `leveldb/LOG`. Discard such a profile.
- The `yarn start` watcher keeps running after a quit. Its next rebuild
  starts a new app.

## Gotchas

- In the main-process inspector sandbox, bare `require` may be missing. Use
  `process.mainModule.require('electron')`. The `main` command does this for
  you.
- To drive a Developer-menu toggle, call
  `Menu.getApplicationMenu().getMenuItemById('<id>').click()`. The ids are
  `developerMode`, `simulateUpdate`, `simulateDownload` and
  `simulateDisconnected`.
- The `Tray` instance is module-scoped and CDP cannot reach it. To open the
  tray menu, use a real click. `osascript`/System Events clicks need
  Accessibility permission for the terminal app (error -25211 otherwise).
  `screencapture -x` + `sips -c` crops need no permission and show the icon
  itself.
- `yarn start` relaunches Electron once per bundle for ~60 s. Wait for
  `waiting for changes` before you take screenshots.

## Useful recipes

- **Real download with known size** (slow mirror, good for watching the
  ring): first grab a cancel handle, then call
  `wc.downloadURL('https://proof.ovh.net/files/1Gb.dat')` on a webview's
  webContents (`wc.session.once('will-download', (e, item) => { globalThis.__t = item; })`).
  When done, cancel with `globalThis.__t.cancel()`.
- **DOM truth beats screenshots for diagnosis.** `getBoundingClientRect` of
  svg children against their svg viewport catches clipping that looks like
  "missing artwork". `getComputedStyle(...).stroke/opacity/transition`
  catches token and animation regressions.

## Dev profile

- `yarn start` uses the `Rocket.Chat (development)` userData profile. The
  background instance uses the profile folder that you pass. The persisted
  settings live in that profile's `config.json`. They include the
  servers, the selected server, the theme and
  `navigationLayout: 'tabs' | 'sidebar' | 'hidden'`.
- To switch the layout under test, edit the file and restart. TopBar layouts
  render only with `sidebar` or `hidden`.
- `add-server`, `login` and a server selection change the profile. In the
  foreground lane, restore the selected server when you finish.
