---
name: ui-preview-live-test
description: Test the web UI build of a Rocket.Chat core PR (or develop) live in the packaged Rocket.Chat Desktop, through "Load a web UI build". It runs on macOS or on a Windows VM. It covers a disposable server, a scratch profile, Developer Mode and a REST-token login. It also covers the E2EE password, the native dialog that CDP cannot see, encrypted test rooms and screenshots. Use it to test a core PR in the desktop app, or to check a published UI build on Windows. Use it also for an E2EE flow that needs the desktop bridge. Triggers include "test the custom UI", "validate the PR UI build in the desktop", "load PR <n> in the desktop and check", "run it in windows with the UI preview".
---

# Test a core web UI build in the packaged desktop app

"Load a web UI build" is in App settings > Appearance, with Developer Mode on.
It replaces the web client of one workspace with a build of a core PR or of
develop. The app shipped it in 4.18.0. This runbook drives it in a packaged app with a
scratch profile over CDP. The run touches no real profile and no real server.

Run the commands from the repository root. Each script prints its usage with
`--help`. `scripts/preview.mjs` drives the app. It runs its expressions
through `skills/dev-app-verify/scripts/cdp.mjs`. `scripts/rest.mjs` calls the
server. `scripts/windows-desktop.ps1` and `scripts/macos-answer-dialog.sh` do
the steps that need the desktop session.

## Read first: the traps that cost runs

- **The dialog is native.** Apply opens a "Load UI preview" message
  box that CDP cannot see. Until someone answers it, the settings row shows
  "Downloading and applying…", `main.log` has no line, and no bundle folder
  appears. That is the open dialog, not a slow download. Answer it with step 7.
- **A restart ends the UI build.** The app keeps the override in memory only.
  After a restart, the workspace runs the server's own UI. Apply the build
  again.
- **E2EE needs a secure context.** E2EE does not start on a plain-http LAN
  address, and it shows no error. Open the server as `http://localhost:<port>`
  (forward the port to a VM) or over HTTPS.
- **A JSON file with a byte order mark breaks the app's settings.** On
  Windows, PowerShell 5.1 `-Encoding utf8` writes one. The app then resets
  `config.json` and loses Developer Mode and the server list. The scripts write
  JSON with no byte order mark. Do not edit `config.json` by hand.
- **A keyboard quit can fail on Windows.** Ctrl+Q sent to the window left the
  app running. A second start with the same profile then only focuses the old
  instance, which keeps its old state. Stop the app with
  `windows-desktop.ps1 -Action stop`, which forces the stop.
- **A locked macOS screen hides everything.** `screencapture`, System Events
  and `Page.captureScreenshot` see no windows behind the lock screen or a
  sleeping display. Do the dialog and screenshot steps on an open screen.
- **The search for test messages matches word starts.** In local search, `m5`
  also finds `m50` to `m59`. Give each message that you look for a word that
  no other word starts with.
- **A malformed encrypted message breaks jumps near it.** The core web client
  shows an empty message list for a link to a message near it. Keep such
  messages out of rooms that you use for jump checks.

## 1. Make a disposable server

Use a server of the version that the build expects. For a core PR build, use
develop. The server needs an admin user with two-factor authentication off.
Keep every secret in a private scratch folder:

```sh
SCRATCH="$(mktemp -d)"
REST="node skills/ui-preview-live-test/scripts/rest.mjs $SCRATCH/creds.json"
PREVIEW="node skills/ui-preview-live-test/scripts/preview.mjs --port 9222"
```

Write `$SCRATCH/creds.json` with mode 600:
`{"server": "http://localhost:<port>", "admin": ["<admin>", "<password>"], "u1": ["qa-u1", "<password>"], "u2": ["qa-u2", "<password>"]}`.
Make random passwords. Never print them.

```sh
$REST admin POST settings/E2E_Enable '{"value":true}'
$REST admin POST users.create '{"username":"qa-u1","email":"qa-u1@example.test","name":"qa-u1","password":"<password>","verified":true,"requirePasswordChange":false}'
```

Make `qa-u2` the same way. `rest.mjs` keeps each login token in
`token-<user>.json` next to `creds.json`.

## 2. Reach the server and the app

- macOS, same machine: the server is `http://localhost:<port>`. The CDP
  port is the one that you give the app.
- Windows VM: forward the server port to the VM, and the VM's CDP port back to
  this machine. The VM then opens the server as `http://localhost:<port>`.

  ```sh
  ssh -o ExitOnForwardFailure=yes -f -N \
    -R <port>:127.0.0.1:<port> -L 19222:127.0.0.1:9222 <user>@<vm>
  ```

  Then use `--port 19222` with `preview.mjs` and `cdp.mjs`.

## 3. Start the app with a scratch profile

- macOS: follow steps 2 to 6 of `skills/dev-app-verify/packaged-repro.md`.
  Its `servers.json` holds `{"QA": "http://localhost:<port>"}`. Keep the app
  pid for step 7.
- Windows: copy `scripts/windows-desktop.ps1` to the VM, for example to
  `C:\Users\Public\`. Run it over SSH. It starts itself again in the desktop
  session, refuses a CDP port that another app already holds, and waits for
  the port:

  ```sh
  ssh <user>@<vm> "powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\Public\windows-desktop.ps1 -Action start -UserDataDir C:\rcqa\p1 -Server http://localhost:<port>"
  ```

Use a new profile folder for each run. The app reads `servers.json` only when
the profile has no servers.

## 4. Turn on Developer Mode

`$PREVIEW dev-mode` must print `{"isDeveloperModeEnabled":true}`. The change
needs no restart.

## 5. Log in

```sh
$PREVIEW login http://localhost:<port> "$SCRATCH/creds.json" u1
```

Wait about 15 s for the reload. For E2EE, save the password that the web
client makes at the first login, and close its dialog:
`$PREVIEW e2ee-password http://localhost:<port> "$SCRATCH/e2ee-u1.txt"`.

## 6. Make test data

Make rooms with REST. Send encrypted messages through the composer, because
only the web client encrypts:

```sh
$REST u1 POST groups.create '{"name":"qa-a","members":["qa-u2"],"extraData":{"encrypted":true}}'
node skills/dev-app-verify/scripts/cdp.mjs --port 9222 eval localhost:<port> "location.href = '/group/qa-a'"
$PREVIEW send http://localhost:<port> "qa-a kiwi1" "qa-a kiwi2"
```

Check that the messages arrived encrypted: in
`MAX=100000 $REST u1 GET "groups.history?roomName=qa-a&count=5"`, each
message has `"t":"e2e"` and a `content` field.

## 7. Load the web UI build

```sh
$PREVIEW apply http://localhost:<port> <PR-number|develop>
```

Answer the dialog within a few seconds:

- Windows: `-Action answer -Button 'Load UI'` (or `Cancel`). The script finds
  the dialog through UI Automation and prints its text before it clicks.
- macOS: `skills/ui-preview-live-test/scripts/macos-answer-dialog.sh <pid> 'Load UI'`.
  The terminal needs the Accessibility permission.
- Linux: take a screenshot of the screen and click the button (for example
  with `xdotool`). The focus is on Cancel.

Then `$PREVIEW wait` prints the result, for example
`{"status":"applied","label":"PR #43785 @ 239a919 (ghcr.io/...)"}`. Compare
the short commit with the PR head:
`gh pr view <n> -R RocketChat/Rocket.Chat --json headRefOid`. A label with an
older commit means that the CI job has not yet published the new build.

## 8. Check the feature

- Take screenshots of the workspace:
  `$PREVIEW screenshot localhost:<port> "$SCRATCH/<name>.png"`. Read each one.
- On Windows, `-Action screenshot -Out C:\Users\Public\<name>.png` takes the
  whole screen, native dialogs included. Copy it back with `scp`.
- Is it a bug of the PR or of core? Click View > Restore server UI and repeat
  the step on the server's own UI. When it fails in the same way, the cause is
  in core.

## 9. Clean up

1. Stop the app: `-Action stop -UserDataDir <folder>` on Windows. On macOS,
   stop the pid. Then delete the profile folder.
2. Close the SSH forwards.
3. Delete the scratch folder, with its credentials, tokens and E2EE password.
4. Delete the disposable server.

## Report

For each check, give pass or fail with the screenshot that shows it. Give the
desktop version, the OS, the server version and the build label from step 7.
Name each check that you did not run.
