---
id: AGENT-QA-001
title: Developer Mode off shows no agent, To-do or dictation
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, workspace_signed_in]
test_links: []
expected_result: With Developer Mode off, no agent, To-do or dictation control shows in the app, and turning it on shows them.
---

# Developer Mode off shows no agent, To-do or dictation

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: `Agent` button, workspace menu, message right-click menu, `Agent` and `Dictation` sections of App settings.
- User-visible risk: A user who did not ask for experimental features sees them.
- Hypothesis: Each entry point of the agent, the To-do list and dictation needs Developer Mode.
- Smallest useful proof: Local UI check with Developer Mode off and on.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the menu bar, click `Help`. If `Developer Mode` has a check mark, click it to turn it off. |  | `Developer Mode` has no check mark. | Read the state of the `Developer Mode` menu item, and turn it off. |
| 2 | Look at the top bar of the main window. |  | No `Agent` button (stars icon) shows. | Check that no button has the title `Agent`. |
| 3 | Open a room and right-click the text of a message. | A room with messages | The menu has no `Send to agent` and no `Add to To-do`. | Open the message menu and read its items. |
| 4 | Click `View`, then `Workspace switcher`, then `Titlebar`. Click the workspace name in the middle of the top bar. |  | The menu shows the workspaces, `App settings` and `Downloads`. It has no `Agent` item. | Open the workspace menu and read its items. |
| 5 | Press Command+, (macOS) or Ctrl+, (Windows, Linux). Read the left list of the `App settings` window. |  | The list has no `Agent` and no `Dictation`. | Read the list of sections. |
| 6 | In the search field above that list, type the word. | `agent`, then `dictation` | No result opens an agent or dictation setting. | Search both words and read the results. |
| 7 | Go back to the main window. Click `Help`, then `Developer Mode`. |  | The `Agent` button shows in the top bar at once. `Send to agent` and `Add to To-do` show in the message menu. `Agent` shows in the workspace menu and in the `App settings` list. | Turn Developer Mode on, and check the four places again. |
| 8 | On a Mac with Apple silicon or on Windows x64, look for `Dictation` in the `App settings` list. |  | `Dictation` shows with the tag `Experimental`. | Read the list of sections. |
| 9 | Click the `Agent` button so that the panel opens. Then click `Help` and `Developer Mode` again. |  | The panel closes, and the `Agent` button goes away. No restart is necessary. | Turn Developer Mode off while the panel is open. |

## Evidence

- Screenshot of the top bar, the message menu and the `App settings` list with Developer Mode off.

## Failure Signals

- An agent, To-do or dictation control shows with Developer Mode off.
- The panel stays open after step 9.
- A control needs a restart to show or go away.
