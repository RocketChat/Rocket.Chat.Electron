---
id: AGENT-QA-002
title: An administrator lock turns the agent off
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, workspace_signed_in, write_access_to_user_data_folder]
test_links: []
expected_result: With isDeveloperModeEnabled set to false in overridden-settings.json, no user can use the agent or dictation, also when Developer Mode was on before.
---

# An administrator lock turns the agent off

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: `isDeveloperModeEnabled` in `overridden-settings.json`, and each place that checks Developer Mode.
- User-visible risk: An administrator locks the feature, and the agent still reads the workspace.
- Hypothesis: The lock wins over the value that the user saved before.
- Smallest useful proof: Local check with a saved value of on and a lock of off.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Click `Help`, then `Developer Mode`, so that it has a check mark. Check that the `Agent` button (stars icon) shows in the top bar. |  | The value on is saved, and the button shows. | Turn Developer Mode on. |
| 2 | Quit the app. On Windows and Linux, use `File`, then `Quit Rocket.Chat`, because the close button can keep the app in the tray. |  | No app process stays. | Quit the app and check the process list. |
| 3 | In the user data folder, create the file with the text in the next column. If the file exists, add only the key. | File `overridden-settings.json`, text `{ "isDeveloperModeEnabled": false }`. Folder: `%APPDATA%\Rocket.Chat\` on Windows, `~/Library/Application Support/Rocket.Chat/` on macOS, `~/.config/Rocket.Chat/` on Linux | The file is valid JSON. | Write the file and parse it. |
| 4 | Start the app and click `Help`. |  | `Developer Mode` has no check mark and is grey. A click does nothing. | Read the state of the menu item. |
| 5 | Look at the top bar. Right-click a message in a room. |  | No `Agent` button shows. The menu has no `Send to agent` and no `Add to To-do`. | Check the button and the menu. |
| 6 | Press Command+, (macOS) or Ctrl+, (Windows, Linux) and read the left list. |  | The list has no `Agent` and no `Dictation`. | Read the list of sections. |
| 7 | On a Mac with Apple silicon or on Windows x64, if dictation was on before with a downloaded model, click in the message field of a room and press the shortcut. | Command+Shift+Space on macOS, Ctrl+Shift+Space on Windows | No `Listening…` label shows. | Press the shortcut in the message field. |
| 8 | Quit the app, delete the key from the file, and start the app. |  | `Developer Mode` works again and has the state from step 1. | Remove the lock and read the menu item. |

## Evidence

- Screenshot of the top bar and of the open `Help` menu after step 5.
- The text of `overridden-settings.json`.

## Failure Signals

- The `Agent` button shows in step 5 while the `Developer Mode` item is locked.
- A scheduled task, a watch or a scheduled message runs while the lock is on.
- `Developer Mode` can be turned on with the lock.
