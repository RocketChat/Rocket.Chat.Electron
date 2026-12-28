---
id: BUG-QA-003
title: Reload and Force reload work when a page script cancels beforeunload
platforms: [windows, macos, linux]
priority: smoke
qase:
  suite: Beforeunload guard
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, signed_in_workspace, cancelling_custom_scripts]
test_links: []
expected_result: With a cancelling Custom Script, View > Reload and both Force reload choices reload the workspace.
---

# Reload And Force Reload With A Cancelling Handler

## Review Basis

- Comparison range: `dev` (`fb1638d9a`) to `fix/deeplink-ignore-beforeunload`
  (`a1168c9eb`). Merged to `dev` in #3668 (`c460eca95`).
- Changed surface: Main process. The View menu calls `reload()`, and the
  Force reload dialog calls `reloadAfterStorageWipe()`, which no longer adds
  its own override. The global listener covers both.
- User-visible risk: Reload does nothing, or Force reload clears the storage
  and then leaves the old page on screen.
- Hypothesis: With a cancelling handler, each reload loads a new document.
- Smallest useful proof: OS-level repro with the real web client and a real
  Custom Script.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Make sure that both Custom Scripts have the script from the pack README and the desktop app shows the workspace signed in. Click once on an empty area of the workspace page. | Signed-in test user. | Nothing changes. | Mark the document: `window.__qaTok = Math.random()` with `userGesture: true`. |
| 2 | In the menu bar, open **View** and click **Reload** (shortcut Cmd+R on macOS, Ctrl+R on Windows and Linux). On Windows and Linux, if the menu bar is hidden, press Alt to show it. | None. | The workspace reloads: the page goes blank or shows the loading screen for a moment, then comes back signed in. | Check that `window.__qaTok` is gone after the reload. |
| 3 | Click once on an empty area of the workspace page. Open **View** and click **Force reload**. | None. | A dialog titled `Keep your login session?` opens with the buttons `Keep login session`, `Delete login session` and `Cancel`. | Trigger the `reloadClearingCache` menu item. |
| 4 | Click **Keep login session**. | None. | The dialog shows `Please wait` and closes. The workspace reloads, and the test user stays signed in. | Wait for a new document and a signed-in state. |
| 5 | Click once on an empty area of the workspace page. Open **View**, click **Force reload**, then click **Delete login session**. | None. | The workspace reloads and shows the login page. The test user is signed out. | Wait for a new document and the login page. |
| 6 | Sign in again with the test user (username and password on the login page). | Test user credentials. | The workspace home shows. | Sign in through the form or Login on web. |

## Evidence

- Screenshot after steps 2, 4 and 5.
- At least one `Ignored a beforeunload handler` line in `main.log`. The app
  does not repeat the same line when no other line is between.

## Failure Signals

- Reload does nothing.
- After **Keep login session** or **Delete login session**, the dialog closes
  and the old page stays on screen.
- After **Delete login session**, the page still shows the signed-in user.
