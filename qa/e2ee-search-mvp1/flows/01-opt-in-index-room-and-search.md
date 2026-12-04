---
id: E2EESEARCH-QA-001
title: Opt in, index an encrypted room and find its messages
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: E2EE local search
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires:
  [
    installed_branch_build,
    e2ee_workspace_signed_in,
    developer_mode_on,
    ui_preview_43785_applied,
    e2ee_unlocked,
  ]
test_links: []
expected_result: After the opt-in and Index this room, a word from an encrypted message of that room shows as a highlighted result in the Search messages panel.
---

# Opt In, Index An Encrypted Room And Find Its Messages

## Review Basis

- Comparison range: `dev` to `feat/e2ee-search-mvp1`, with web UI build 43785.
- Changed surface: `Local search` section of App settings, the
  `RocketChatDesktop.e2eeSearch` bridge, the encrypted index worker, and the
  Search messages panel of the web UI.
- User-visible risk: The search of an encrypted room finds nothing, or the
  index starts without the user's opt-in.
- Hypothesis: The app indexes nothing until the user turns the opt-in on and
  adds the room. After that, the panel finds encrypted messages of the room.
- Smallest useful proof: Local UI repro on a real encrypted room.

## Steps

| Step | Action                                                                                                                                                                                                                               | Test data                    | Expected result                                                                                                                                                                                               | Agent action                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1    | Open an encrypted room from the left room list (a lock or key icon shows next to its name). Read one message and pick an uncommon word from it.                                                                                      | Encrypted room with messages | The messages show as normal text, not as "This message is end-to-end encrypted".                                                                                                                              | Open the room and record one word of a decrypted message.            |
| 2    | Open the Search messages panel: at the right end of the room header, click the magnifier icon, or click the three-dot kebab button and then `Search messages`. Type the word.                                                        | Word from step 1             | Before the opt-in, the encrypted message is not in the results.                                                                                                                                               | Type the word in the panel input with placeholder `Search messages`. |
| 3    | Press Command+, (macOS) or Ctrl+, (Windows, Linux). In the left list of the `App settings` window, click `Local search`. Under the workspace name, click the switch `Index my encrypted messages on this computer` so it turns blue. |                              | The switch is on. The `Indexed rooms` list shows. Its text is `This computer indexes no rooms of this workspace.`                                                                                             | Turn on the opt-in in the Settings window.                           |
| 4    | Go back to the main window. In the Search messages panel of the room, find the box `This room is not indexed` below the search field and click `Index this room`.                                                                    |                              | The box changes to `This room is indexed`, with a green check icon.                                                                                                                                           | Click the `Index this room` button.                                  |
| 5    | Clear the search field, then type the word from step 1 again.                                                                                                                                                                        | Word from step 1             | The encrypted message shows in the results, with the word highlighted in yellow. The hint below the field reads `Encrypted messages are searched on this device. The search text also goes to the server, …`. | Count the highlighted results.                                       |
| 6    | In `App settings` > `Local search`, look at `Indexed rooms` and at `Local search index` lower on the page.                                                                                                                           |                              | The room shows with its name and `All messages are indexed` or `Indexed since <date>. Older messages are still being indexed.` `Local search index` shows a message count above 0 and `Encrypted on disk`.    | Capture the Settings window.                                         |

## Evidence

- Screenshot of the Search messages panel with a highlighted encrypted result.
- Screenshot of the `Local search` section after step 6.

## Failure Signals

- The room is indexed before the opt-in or before `Index this room`.
- The search shows no encrypted result after step 5.
- `Local search index` shows `Memory only, not saved to disk` on macOS.
- An error box `The search index of this device could not open.` shows in the panel.
