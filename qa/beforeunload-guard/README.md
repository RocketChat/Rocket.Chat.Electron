# Beforeunload Guard QA Pack (DSK-251)

This folder has manual and agent-readable QA flows for the change that
ignores page `beforeunload` handlers in every webContents.

A page can register a `beforeunload` handler that cancels unload. Electron then
cancels the navigation silently: no dialog, nothing happens on screen, and the
log shows only `ERR_ABORTED`. A workspace admin can add such a handler through
a Custom Script. The handler can cancel only after the user clicks once in
the workspace. Then it blocks Login on web, deep links, Reload and Force
reload. It also blocks the storage wipe after a logout and history navigation.
For a page in its own window, it also blocks quit.

The flows prove two things:

- With a cancelling handler, each of those actions works again.
- With no handler, nothing changes and the app logs nothing new.

The steps are intentionally visual and self-contained. They describe screen
region, visible labels, and confirmation states because these flows are meant
for both QA engineers and future visual agents.

## Prerequisites

- A build that includes #3668, on the platform under test.
- A disposable Rocket.Chat workspace (8.5.0 or later) where you are an admin.
  Do not use a production workspace: the flows set Custom Scripts that affect
  every user of the workspace.
- A second, non-admin test user on that workspace. Flow 01 signs in this user
  through Login on web.
- `test-links.html` from this folder, opened in a browser on the same machine.

## Set Up The Cancelling Handler

Sign in to the workspace in a browser as the admin. Open **Administration**
(the avatar menu, then **Administration**, or the `/admin` URL), then
**Workspace** > **Settings** > **Layout**, and expand **Custom Scripts**. Paste
this script into both **Custom script for logged out users** and **Custom
script for logged in users**, then click **Save changes**:

```js
window.__buGuard = 'on';
window.addEventListener('beforeunload', function (event) {
  event.preventDefault();
  event.returnValue = '';
});
```

To check that the script runs, open the DevTools console of the workspace page
in the desktop app (**View** > **Open DevTools**) and type `window.__buGuard`.
The result must be `'on'`.

Clear both fields and save again when you finish. Flow 06 runs with both fields
empty.

## Smoke Order

| Order | Flow | Required on |
| --- | --- | --- |
| 1 | `flows/01-login-on-web.md` | All platforms |
| 2 | `flows/02-room-deep-link.md` | All platforms |
| 3 | `flows/03-reload-and-force-reload.md` | All platforms |
| 4 | `flows/04-server-ends-session.md` | All platforms |
| 5 | `flows/05-quit-with-handler.md` | All platforms |
| 6 | `flows/06-no-handler-regression.md` | All platforms |

## Flow Result Format

Use this format in `results/` or in the PR comment:

```text
Flow ID:
Platform:
Build:
Server version:
Result: Pass | Fail | Blocked
Evidence:
Notes:
```

## Logs

An ignored handler writes this line to the main log. The app writes the same
line only once when it repeats with no other line between:

```text
Ignored a beforeunload handler { type: 'webview', origin: 'https://workspace.example' }
```

The main log is `main.log` in the app's logs folder:

- macOS: `~/Library/Logs/Rocket.Chat/main.log`
- Windows: `%APPDATA%\Rocket.Chat\logs\main.log`
- Linux: `~/.config/Rocket.Chat/logs/main.log`

The line has only the origin. It must never contain a path, a query string or
a token.

## Folder Map

| Path | Purpose |
| --- | --- |
| `test-links.html` | Builds the Login on web URL and the room deep link for your workspace |
| `flows/` | Structured QA flows |
| `exports/` | Generated Qase CSV exports |
| `results/` | Optional local evidence area. Do not commit run-specific evidence |

## Source Of Truth

- Global listener: `src/navigation/ignoreBeforeUnload.ts`, called from
  `src/main.ts`.
- Deep links: `src/deepLinks/main.ts` (`navigateServerView`).
- Storage wipe and reload: `src/servers/cache.ts` and
  `src/servers/reloadAfterStorageWipe.ts`.
- View menu (Reload, Force reload, Back, Forward): `src/ui/main/menuBar.ts`.
- Force reload dialog: `src/ui/components/ClearCacheDialog/index.tsx`, labels
  under `dialog.clearCache` in `src/i18n/en.i18n.json`.
