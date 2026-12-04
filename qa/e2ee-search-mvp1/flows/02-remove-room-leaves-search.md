---
id: E2EESEARCH-QA-002
title: A room removed in Settings leaves the index and the search at once
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: E2EE local search
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [e2eesearch_qa_001_passed]
test_links: []
expected_result: After Remove, the room's encrypted messages no longer show in the search and the index message count drops by the room's count.
---

# A Room Removed In Settings Leaves The Index And The Search

## Review Basis

- Comparison range: `dev` to `feat/e2ee-search-mvp1`, with web UI build 43785.
- Changed surface: `Indexed rooms` list of `App settings` > `Local search`,
  and the main-process removal of rooms that the user did not choose.
- User-visible risk: A removed room stays searchable, or the app indexes it
  again later without a new choice.
- Hypothesis: Remove deletes the room's messages from the index while the
  workspace is open, and new messages of that room are not indexed.
- Smallest useful proof: Local UI repro on the room from E2EESEARCH-QA-001.

## Steps

| Step | Action                                                                                                                                                      | Test data                   | Expected result                                                                                           | Agent action                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| 1    | Keep the room from E2EESEARCH-QA-001 open with its Search messages panel. Note the message count in `App settings` > `Local search` > `Local search index`. | Indexed room                | The count is above 0.                                                                                     | Record the count.                        |
| 2    | In `App settings` > `Local search` > `Indexed rooms`, find the row with the room name and click `Remove` at the right of that row.                          |                             | The row goes away. If no room is left, the list reads `This computer indexes no rooms of this workspace.` | Click the row's `Remove` button.         |
| 3    | Look at `Local search index` again.                                                                                                                         |                             | The message count drops by the room's messages (to 0 if it was the only room).                            | Read the count.                          |
| 4    | In the main window, clear the search field of the panel and type the same word as before.                                                                   | Word from E2EESEARCH-QA-001 | No encrypted result shows. The box below the field reads `This room is not indexed`.                      | Count the highlighted results.           |
| 5    | Ask another member to post an encrypted message with a new uncommon word in that room. Search for the new word.                                             | New word                    | No result for the new word.                                                                               | Post from a second account, then search. |

## Evidence

- Screenshot of `Indexed rooms` and `Local search index` before and after Remove.
- Screenshot of the empty search result.

## Failure Signals

- The removed room still gives encrypted results.
- The message count does not drop.
- The room comes back in `Indexed rooms` without a user action.
