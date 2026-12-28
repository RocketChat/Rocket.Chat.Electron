---
id: E2EESEARCH-QA-004
title: Turning the opt-in off, Force reload and Clear local search index delete the index
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: E2EE local search
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [e2eesearch_qa_001_passed]
test_links: []
expected_result: Turning the opt-in off leaves no indexed encrypted message of the workspace and keeps the room list, so turning it on again indexes the same rooms. Force reload with the search box checked leaves no indexed encrypted message and an empty room list, so search finds no encrypted message until the user opts in and adds a room again. Clear local search index removes the index of every workspace that is not open, and the open workspace builds its index again at once for the rooms in its list.
---

# Turning The Opt-In Off, Force Reload And Clear Local Search Index

## Review Basis

- Comparison range: `dev` to `feat/e2ee-search-mvp1`, with web UI build 43785.
- Changed surface: The opt-in switch, the `Keep your login session?` dialog
  that `Force reload` opens, and the `Clear local search index` button.
- User-visible risk: Decrypted message text stays on the computer after the
  user asked to delete it.
- Hypothesis: All three paths delete the index. Turning the opt-in off keeps
  the list of rooms, so turning it on again indexes the same rooms. The search
  box of the dialog applies only to `Delete login session`.
- Smallest useful proof: Local UI repro with the message count of
  `Local search index`.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Make sure that the room from E2EESEARCH-QA-001 is indexed. If flows 002 or 003 removed it from the room list, open the room, open the Search messages panel and click `Index this room`, then search for its word. Press Command+, on macOS or Ctrl+, on Windows and Linux to open `App settings`, and click `Local search` in the left list. Click the switch `Index my encrypted messages on this computer` to turn it off. |  | The switch turns gray. `Local search index` no longer shows this workspace. | Turn the opt-in off. |
| 2 | In the room's Search messages panel, search for the word from E2EESEARCH-QA-001. | Known word | No encrypted result. | Search. |
| 3 | Turn the opt-in on again. If the panel shows `This room is not indexed`, click `Index this room`. Search for the word again. | Known word | The box shows `This room is indexed` and the result shows. The app keeps the room list when the opt-in is off, so the room can be indexed again with no click. | Turn the opt-in on and search. |
| 4 | Right-click the workspace tab (or the workspace icon in the left server list) and click `Force reload`. In the dialog `Keep your login session?`, check the box `Also turn off the local search of encrypted messages for this workspace, and delete its index`, then click `Delete login session`. Sign in again and unlock E2EE. | Account password, E2EE password | The workspace reloads at the sign-in page. After sign-in, in `App settings` > `Local search`, the switch is off, the room list is empty and `Local search index` does not show this workspace. | Run Force reload with the box checked and Delete login session. |
| 5 | Turn the opt-in on and click `Index this room` in the panel. Confirm that the word is found. Then run `Force reload` again, leave the search box unchecked, and click `Keep login session`. | Known word | After the reload, the switch is still on, the room is still indexed and the word is found. | Run Force reload without the box and keep the session. |
| 6 | In `App settings` > `Local search`, click `Clear local search index`. In the dialog `Clear the local search index?`, click `Clear index`. |  | Every workspace that is not open leaves `Local search index`. The open workspace builds its index again at once for the rooms in its list, so its count can go back to the same number in a few seconds. | Clear the index and read the stats. |

## Evidence

- Screenshot of `Local search index` after steps 1, 4 and 6.
- Screenshot of the `Keep your login session?` dialog with the search box
  checked.

## Failure Signals

- Encrypted results still show after the opt-in is off.
- `Delete login session` with the box checked leaves the switch on or the
  index on disk.
- `Keep login session` turns the switch off or deletes the index.
- A workspace that is not open still shows in `Local search index` after
  `Clear index`.

## Notes

- The `Local search index` section reads its numbers again every 5 seconds.
  Wait 5 seconds before you read a count.
- The search box of the dialog does nothing with `Keep login session`. This is
  intended: the local search data stays as long as the login session stays.
