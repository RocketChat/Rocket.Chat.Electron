---
id: BUG-QA-006
title: Without a cancelling handler, navigation stays the same and the app logs nothing new
platforms: [windows, macos, linux]
priority: regression
qase:
  suite: Beforeunload guard
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, disposable_workspace_admin, empty_custom_scripts, test-links-html]
test_links: []
expected_result: With both Custom Scripts empty, Login on web, the room link, Reload, Force reload and Quit work and main.log has no Ignored a beforeunload handler line.
---

# No Handler Regression

## Review Basis

- Comparison range: `dev` (`fb1638d9a`) to `fix/deeplink-ignore-beforeunload`
  (`a1168c9eb`). Merged to `dev` in #3668 (`c460eca95`).
- Changed surface: Main process. A `will-prevent-unload` listener on every
  webContents.
- User-visible risk: The new listener changes behavior for the normal case,
  with no cancelling handler.
- Hypothesis: Electron emits `will-prevent-unload` only when a handler asks to
  cancel. With no such handler the listener never runs, so behavior and logs
  do not change.
- Smallest useful proof: OS-level repro with empty Custom Scripts and a log
  check.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Sign in to the workspace in a browser as the admin. Open **Administration** > **Workspace** > **Settings** > **Layout**, expand **Custom Scripts**, clear both fields and click **Save changes**. | Admin account. | Both fields are empty. | Clear `Custom_Script_Logged_Out` and `Custom_Script_Logged_In` through the REST settings API. |
| 2 | Quit the desktop app if it is open. In the logs folder (path in the pack README), move `main.log` and `main.old.log`, if they exist, to another folder. Start the desktop app and click the workspace icon. | None. | The workspace opens in a new page, without the old handler. A new `main.log` exists. | Quit the app, move both log files away and start the app. Check that `window.__buGuard` is `undefined`. |
| 3 | If a user is signed in, click the avatar at the top left of the workspace and click **Logout**. | None. | The workspace login page shows. | If `localStorage['Meteor.loginToken']` exists, click the avatar and then **Logout**. Wait for the login page. |
| 4 | Click once on an empty area of the login page. Open `test-links.html` in a browser, fill in the workspace URL, the test user's ID and auth token, then click **Open Login on web URL**. If the browser asks to open Rocket.Chat, click **Open** (or **Allow**). | The output of the `curl` command on the page. | The desktop app opens a dialog titled `Sign in from a link`. | Open the generated URL, or start the app again with the `rocketchat://auth?host=...&token=...&userId=...` link as an argument. |
| 5 | Check that the dialog names your workspace, then click **Sign in**. | None. | The workspace home shows, signed in as the test user. | Accept the native dialog. Read `location.pathname`: `/home`. |
| 6 | Click once on an empty area of the workspace page. In `test-links.html`, click **Open #general in the desktop app**. | Workspace URL. | The `#general` channel opens in the desktop app. | Read `location.pathname`: `/channel/general`. |
| 7 | Click once on an empty area of the workspace page. Open **View** and click **Reload**. | None. | The workspace loads again and stays signed in. | Set `window.__qaTok` before the reload. Check that it is gone after. |
| 8 | Open **View**, click **Force reload**, then click **Keep login session** in the dialog. | None. | The workspace loads again and stays signed in. | Wait for a new document and a signed-in state. |
| 9 | Open **View**, click **Force reload**, then click **Delete login session** in the dialog. | None. | The workspace loads again and shows the login page. | Wait for a new document and the login page. |
| 10 | Quit the app. macOS: click **Rocket.Chat** > **Quit Rocket.Chat** (Cmd+Q). Windows and Linux: open **File** and click **Quit Rocket.Chat** (Ctrl+Q). | None. | The app process ends within 15 seconds. | Trigger the `quit` menu item. Poll the process list for 15 seconds. |
| 11 | After the app is closed, search the new `main.log`, and `main.old.log` if it exists, for `Ignored a beforeunload handler`. | None. | No line. | Count the matching lines in both files: 0. |

## Evidence

- The log search result from step 11.

## Failure Signals

- Any step that worked before this change fails now.
- `main.log` has an `Ignored a beforeunload handler` line with no Custom
  Script set.
