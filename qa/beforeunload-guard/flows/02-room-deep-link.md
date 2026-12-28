---
id: BUG-QA-002
title: Room deep link opens the room when a page script cancels beforeunload
platforms: [windows, macos, linux]
priority: smoke
qase:
  suite: Beforeunload guard
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, signed_in_workspace, cancelling_custom_scripts, test-links-html]
test_links: []
expected_result: With a cancelling Custom Script, a rocketchat://room link opens the room in the desktop app.
---

# Room Deep Link With A Cancelling Handler

## Review Basis

- Comparison range: `dev` (`fb1638d9a`) to `fix/deeplink-ignore-beforeunload`
  (`a1168c9eb`). Merged to `dev` in #3668 (`c460eca95`).
- Changed surface: Main process. `navigateServerView` (`src/deepLinks/main.ts`)
  calls `loadURL`, which the global listener now lets through.
- User-visible risk: A link to a room, from email or another app, does nothing
  in the desktop app.
- Hypothesis: With a cancelling handler in `Custom script for logged in users`,
  `rocketchat://room?host=...&path=channel%2Fgeneral` opens `#general`.
- Smallest useful proof: OS-level repro with the real web client and a real
  Custom Script.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Make sure that both Custom Scripts have the script from the pack README. The desktop app must show the workspace signed in, on any page except `#general`. | Signed-in test user. | The workspace home or another room is visible. | Check that `window.__buGuard === 'on'` and `location.pathname !== '/channel/general'`. |
| 2 | Click once on an empty area of the workspace page, for example the room header. | None. | Nothing changes. | Run `Runtime.evaluate` with `userGesture: true` in the webview. |
| 3 | In `test-links.html`, fill in the workspace URL and click **Open #general in the desktop app**. If the browser asks to open Rocket.Chat, click **Open**. | `rocketchat://room?host=<workspace>&path=channel%2Fgeneral` | The browser hands the link to the desktop app. | Launch the app again with the room link as an argument. |
| 4 | Look at the desktop app window. | None. | The `#general` channel opens. The room name `general` shows in the room header. | Read `location.pathname`: `/channel/general`. |

## Evidence

- Screenshot of `#general` open in the desktop app.

## Failure Signals

- The desktop app comes to the front but stays on the previous page.
- `main.log` shows `Deep link navigation failed { origin, code: 'ERR_ABORTED' }`.
