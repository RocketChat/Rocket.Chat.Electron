---
id: BUG-QA-001
title: Login on web works when a page script cancels beforeunload
platforms: [windows, macos, linux]
priority: smoke
qase:
  suite: Beforeunload guard
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, disposable_workspace_admin, cancelling_custom_scripts, test-links-html]
test_links: []
expected_result: With a cancelling Custom Script on the login page, Login on web signs the desktop app in and shows the workspace home.
---

# Login On Web With A Cancelling Handler

## Review Basis

- Comparison range: `dev` (`fb1638d9a`) to `fix/deeplink-ignore-beforeunload`
  (`a1168c9eb`). Merged to `dev` in #3668 (`c460eca95`).
- Changed surface: Main process. `setupIgnoreBeforeUnload()` in
  `src/navigation/ignoreBeforeUnload.ts`, and the `loadURL` call in
  `navigateServerView` (`src/deepLinks/main.ts`).
- User-visible risk: The user signs in on the web, the browser hands the
  session back to the desktop app, and nothing happens. The desktop app stays
  on the login page.
- Hypothesis: With a cancelling handler in `Custom script for logged out
  users`, the `rocketchat://auth` link navigates the workspace and the user
  lands on `/home`, signed in.
- Smallest useful proof: OS-level repro with the real web client and a real
  Custom Script on a disposable workspace.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Set both Custom Scripts as the pack README describes (Administration > Workspace > Settings > Layout > Custom Scripts), then click **Save changes**. | The cancelling script from the README. | Both fields show the script. | Set `Custom_Script_Logged_Out` and `Custom_Script_Logged_In` through the REST settings API. |
| 2 | Quit the desktop app if it is open. In the logs folder (path in the pack README), move `main.log` and `main.old.log`, if they exist, to another folder. Start the desktop app. In the left vertical server list, click the workspace icon. The main area shows the workspace login page with the username and password fields. | Workspace URL. | The login page is visible. | Quit the app, move both log files away and start the app. Wait until the webview URL starts with the workspace origin and `window.__buGuard === 'on'`. |
| 3 | Click once anywhere on the empty area of the login page, outside the input fields. | None. | Nothing changes. This click gives the page the user activation that lets its handler cancel. | Run `Runtime.evaluate` with `userGesture: true` in the webview. |
| 4 | Open `test-links.html` in a browser. Fill in the workspace URL, the test user's ID and auth token, then click **Open Login on web URL**. If the browser asks to open Rocket.Chat, click **Open** (or **Allow**). | The output of the `curl` command on the page. | The browser hands a `rocketchat://auth` link to the desktop app. | Open the generated URL, or start the app again with the `rocketchat://auth?host=...&token=...&userId=...` link as an argument. |
| 5 | In the desktop app, a dialog titled `Sign in from a link` opens. Check that it names your workspace, then click **Sign in**. | None. | The dialog closes. | Accept the native dialog with **Sign in**. The default button is **Cancel**. |
| 6 | Look at the desktop app window. | None. | Within a few seconds the workspace shows the home page of the test user (`/home`). The test user name shows in the sidebar. No dialog asks to leave or stay on the page. | Read `location.pathname` in the webview: `/home`. Read `Meteor.userId()` or the presence of `localStorage['Meteor.loginToken']`. |
| 7 | Search the new `main.log`, and `main.old.log` if it exists, for `Ignored a beforeunload handler`. | None. | At least one line with `type: 'webview'` and only the workspace origin. The line has no token and no query string. | Grep the log for the line and for the auth token. The token must not appear. |

## Evidence

- Screenshot of the workspace home after step 6.
- The `Ignored a beforeunload handler` line from `main.log`.

## Failure Signals

- The desktop app stays on the login page after step 5.
- `main.log` shows `ERR_ABORTED (-3)` or `Deep link navigation failed` for the
  auth link.
- A Leave/Stay dialog appears.
- `main.log` has the auth token, `resumeToken=` or `credentialToken=`.
