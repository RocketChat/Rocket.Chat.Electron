---
id: BUG-QA-005
title: The app quits when a page script cancels beforeunload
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
expected_result: With a cancelling Custom Script, the app quits within a few seconds from the menu.
---

# Quit With A Cancelling Handler

## Review Basis

- Comparison range: `dev` (`fb1638d9a`) to `fix/deeplink-ignore-beforeunload`
  (`a1168c9eb`). Merged to `dev` in #3668 (`c460eca95`).
- Changed surface: Main process. The global listener applies to every
  webContents, also windows that hold a remote page.
- User-visible risk: The app does not quit, so an update cannot install. A
  page in a workspace does not block quit, but a remote page in its own window
  does when no listener ignores it.
- Hypothesis: The app quits with a cancelling handler in the workspace.
- Smallest useful proof: OS-level repro. A standalone Electron 43.8.1 probe
  showed the window case.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Make sure that both Custom Scripts have the script from the pack README and the desktop app shows the workspace signed in. Click once on an empty area of the workspace page. | Signed-in test user. | Nothing changes. | Give the webview a user gesture. |
| 2 | Quit the app. macOS: in the menu bar, click **Rocket.Chat** and then **Quit Rocket.Chat** (Cmd+Q). Windows and Linux: press Alt to show the menu bar if it is hidden, open **File** and click **Quit Rocket.Chat** (Ctrl+Q). | None. | The window closes. | Trigger the `quit` menu item. |
| 3 | Check that the app process is gone: the Dock icon disappears on macOS, and the tray icon disappears on Windows and Linux. | None. | The app exits within 15 seconds. No dialog appears. | Poll the process list for 15 seconds. |

## Evidence

- Note how many seconds the app took to exit.

## Failure Signals

- The app stays open, or a Leave/Stay dialog appears.
- The process is still running after 15 seconds.
