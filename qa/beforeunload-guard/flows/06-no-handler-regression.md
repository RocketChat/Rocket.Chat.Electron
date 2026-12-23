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
| 1 | Clear both Custom Scripts (Administration > Workspace > Settings > Layout > Custom Scripts) and click **Save changes**. Note the current last line number of `main.log`. | None. | Both fields are empty. | Clear the two settings through the REST API. Record the log length. |
| 2 | Run steps 2 to 5 of flow 01 (Login on web). | Test user token. | The workspace home shows, signed in. | Same as flow 01. |
| 3 | Run steps 2 to 4 of flow 02 (room deep link). | Workspace URL. | `#general` opens. | Same as flow 02. |
| 4 | Run steps 2 to 6 of flow 03 (Reload and Force reload). | None. | Each reload works. | Same as flow 03. |
| 5 | Search the new part of `main.log` for `Ignored a beforeunload handler`. | None. | No line. | Count matching lines after the recorded length: 0. |
| 6 | Run flow 05 (Quit). | None. | The app exits within 15 seconds. | Same as flow 05. |

## Evidence

- The log search result from step 5.

## Failure Signals

- Any step that worked before this change fails now.
- `main.log` has an `Ignored a beforeunload handler` line with no Custom
  Script set.
