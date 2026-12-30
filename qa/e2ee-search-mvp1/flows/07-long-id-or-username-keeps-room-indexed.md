---
id: E2EESEARCH-QA-007
title: A too long message id or username does not stop the index of a room
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: E2EE local search
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires:
  [e2eesearch_qa_001_passed, second_account_in_browser, encrypted_room_qa_ids]
test_links: []
expected_result: All other messages of the room are found, before and after the message with the too long value and after a restart.
---

# A too long message id or username does not stop the index of a room

## Review Basis

- Comparison range: RocketChat/Rocket.Chat.Electron#3833.
- Changed surface: The checks of the values that the web client sends to the index (`src/e2eeSearch/validate.ts`).
- User-visible risk: One message stops the indexing of its room, so the search finds only a part of the room or nothing.
- Hypothesis: The app leaves out only the message with an id over 128 characters. It cuts a username over 256 characters and keeps the message.
- Smallest useful proof: Local UI repro. `validate.main.spec.ts` covers each limit.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the browser of the second account, open the room `qa-ids` and press F12 (Command+Option+I on macOS) to open the developer tools. Click the tab `Console`. Copy all of the file `qa/e2ee-search-mvp1/scripts/send-test-messages.js`, paste it in the console and press Enter. If the browser refuses the paste, type `allow pasting`, press Enter and paste again. Then run, in this order: `await sendTestMessages('old-messages')`, `await sendTestMessages('long-id')`, `await sendTestMessages('long-username')`. | Encrypted room `qa-ids` that is not indexed yet. The last set gives the second account a username of 300 characters until step 7. | The console shows 22, 4 and 3 messages. | Run the three sets in the page of the second account. |
| 2 | In the desktop app, open the room `qa-ids` in the left room list. At the right end of the room header, click the magnifier icon, or click the three-dot kebab button and then `Search messages`. In the box `This room is not indexed`, click `Index this room`. Press Command+, (macOS) or Ctrl+, (Windows, Linux), click `Encrypted message search` in the left list of the `App settings` window, and wait until `Indexed rooms` shows `All messages are indexed` below `qa-ids`. |  | `qa-ids` shows `All messages are indexed`. | Index the room and wait for the status. |
| 3 | In the Search messages panel of `qa-ids`, search for `oldword`. Scroll down to the end of the list, because it loads 10 messages at a time. | `oldword` | The list shows 22 messages, from `oldword 22` to `oldword 1`. The author of each message is a long row of `u`. | Search and count the results. |
| 4 | Search for `newid`, then for `longname`. | `newid`, `longname` | Each search shows 3 messages. | Search and count the results. |
| 5 | Search for `badid`. | `badid` | `No results found`, because the app leaves out a message with a too long id. | Search and count the results. |
| 6 | Quit the app fully: Command+Q on macOS, or `File` > `Quit` on Windows and Linux. Start it again, open `qa-ids` and search for `oldword` again. Scroll down to the end of the list, because it loads 10 messages at a time. | `oldword` | The list shows 22 messages, from `oldword 22` to `oldword 1`. The box shows `Room indexed`. | Restart and search. |
| 7 | In the browser console of the second account, run `await sendTestMessages('restore-username')`. |  | The second account has its normal username again. | Restore the username. |

## Evidence

- Screenshot of the results for `oldword` before and after the restart.

## Failure Signals

- `oldword` finds fewer than 22 messages.
- `newid` or `longname` finds nothing.
- `qa-ids` stays at `Waiting to index` for more than 3 minutes.
