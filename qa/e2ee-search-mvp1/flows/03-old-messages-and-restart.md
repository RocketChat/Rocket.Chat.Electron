---
id: E2EESEARCH-QA-003
title: Old messages fill in, and the index stays after a restart
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: E2EE local search
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [e2ee_unlocked, room_with_messages_older_than_one_day]
test_links: []
expected_result: An old encrypted message becomes searchable without scrolling to it, and after quit and restart the room stays indexed and searchable.
---

# Old Messages Fill In, And The Index Stays After A Restart

## Review Basis

- Comparison range: the encrypted message search on `dev`, with the web client of server 9.2.0.
- Changed surface: History indexing in the web UI (backfill) with the pace
  settings, and the encrypted index file on disk.
- User-visible risk: Only loaded messages are searchable, or the index is lost
  or damaged at each restart.
- Hypothesis: The app reads the room history up to `History depth (months)`
  and keeps the index encrypted on disk across a restart.
- Smallest useful proof: Local UI repro plus app restart.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Pick an encrypted room that is not indexed yet and that has messages older than the visible part of the room. Scroll up only to read one uncommon word of an old message, then go back down to the newest message. | Old message, less than 12 months old | You know a word that only an old message has. | Record the word and the message date. |
| 2 | Open the Search messages panel of the room and click `Index this room`. Wait 1 minute. Do not scroll the room. |  | The box shows `Room indexed`. While old messages are still read, it can show `Results include messages since <date>. Indexing older messages.` | Click the button and wait. |
| 3 | Search for the word from step 1. If no result shows yet, wait one more minute and search again. | Old word | The old message shows as a result, with the word highlighted. | Search until a result or 3 minutes pass. |
| 4 | Quit the app fully: Command+Q on macOS, or `File` > `Quit` on Windows and Linux. Start it again. Open the same workspace and room. Unlock E2EE if the app asks. |  | The app starts normally. | Quit and relaunch. |
| 5 | Open the Search messages panel and search for the same word. | Old word | The result shows again without a new `Index this room` click. `App settings` > `Encrypted message search` shows the room in `Indexed rooms` and `Encrypted on disk` in `Search index on this device`. | Search and capture Settings. |

## Evidence

- Screenshot of the old-message result before and after the restart.
- Screenshot of `Search index on this device` after the restart.

## Failure Signals

- The old message is never found, even after 3 minutes.
- After the restart, the room needs `Index this room` again or gives no results.
- An error box `The search index on this device could not open` shows after the restart.
