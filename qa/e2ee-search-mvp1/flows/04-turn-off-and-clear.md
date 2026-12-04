---
id: E2EESEARCH-QA-004
title: Turning the opt-in off, Clear Cache and Clear local search index delete the index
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
expected_result: Each of the three delete paths leaves no indexed encrypted message on the computer, and search finds no encrypted message until the user opts in and adds a room again.
---

# Turning The Opt-In Off, Clear Cache And Clear Local Search Index

## Review Basis

- Comparison range: `dev` to `feat/e2ee-search-mvp1`, with web UI build 43785.
- Changed surface: The opt-in switch, the `Clear Cache` dialog of the
  workspace, and the `Clear local search index` button.
- User-visible risk: Decrypted message text stays on the computer after the
  user asked to delete it.
- Hypothesis: All three paths delete the index. Clear Cache turns the opt-in
  off only when its search box is checked.
- Smallest useful proof: Local UI repro with the message count of
  `Local search index`.

## Steps

| Step | Action                                                                                                                                                                                                                                                                                       | Test data  | Expected result                                                                                                                                                                        | Agent action                                 |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1    | Make sure one room is indexed (E2EESEARCH-QA-001). In `App settings` > `Local search`, click the switch `Index my encrypted messages on this computer` to turn it off.                                                                                                                       |            | The switch turns gray. `Local search index` no longer counts messages for this workspace.                                                                                              | Turn the opt-in off.                         |
| 2    | In the room's Search messages panel, search for the word from E2EESEARCH-QA-001.                                                                                                                                                                                                             | Known word | No encrypted result.                                                                                                                                                                   | Search.                                      |
| 3    | Turn the opt-in on again and click `Index this room` in the panel. Confirm that the word is found again.                                                                                                                                                                                     |            | The result shows.                                                                                                                                                                      | Re-index the room.                           |
| 4    | Right-click the workspace icon in the left server list (or open its menu) and click `Clear Cache`. In the dialog `Keep your login session?`, check the box `Also turn off the local search of encrypted messages for this workspace, and delete its index`, then click `Keep login session`. |            | The workspace reloads. In `App settings` > `Local search`, the switch is off and the workspace has no indexed messages.                                                                | Run Clear Cache with the search box checked. |
| 5    | Repeat step 3. Then run `Clear Cache` again, leave the search box unchecked, and click `Keep login session`.                                                                                                                                                                                 |            | After the reload, the switch is still on and the room is still indexed.                                                                                                                | Run Clear Cache without the box.             |
| 6    | In `App settings` > `Local search`, click `Clear local search index`. In the dialog `Clear the local search index?`, click `Clear index`.                                                                                                                                                    |            | `Local search index` reads `This computer has no search index of encrypted messages.` or a count of 0. The workspace builds the index again from the server for the rooms in the list. | Clear the index and read the stats.          |

## Evidence

- Screenshot of `Local search index` after steps 1, 4 and 6.
- Screenshot of the Clear Cache dialog with the search box checked.

## Failure Signals

- Encrypted results still show after the opt-in is off.
- Clear Cache with the box checked leaves the switch on.
- Clear Cache without the box turns the switch off or deletes the index.
- `Clear local search index` leaves a message count above 0 before the
  workspace indexes again.
