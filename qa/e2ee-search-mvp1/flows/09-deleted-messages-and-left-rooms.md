---
id: E2EESEARCH-QA-009
title: Deleted messages and left rooms leave the search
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
    e2eesearch_qa_001_passed,
    second_account_in_browser,
    encrypted_rooms_qa_deleted_and_qa_leave,
  ]
test_links: []
expected_result: A message that was deleted while the app was closed is not found, the other messages stay, and a room that the user leaves has no messages in the index.
---

# Deleted messages and left rooms leave the search

## Review Basis

- Comparison range: RocketChat/Rocket.Chat.Electron#3833 and RocketChat/Rocket.Chat#44931.
- Changed surface: The removal of messages from the index (`src/e2eeSearch/validate.ts` and the catch-up of the web client after a start).
- User-visible risk: The search shows the text of a message that its author deleted, or of a room that the user left.
- Hypothesis: After a start, the app removes each deleted message, also when one of the deleted messages has a too long id. When the user leaves a room, its messages leave the index at once.
- Smallest useful proof: Local UI repro with a restart. The unit tests of RocketChat/Rocket.Chat#44931 cover pruned files, rooms with encryption turned off, and deletes before the first history page.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the desktop app, open the room `qa-deleted` in the left room list. At the right end of the room header, click the magnifier icon, or click the three-dot kebab button and then `Search messages`. In the box `This room is not indexed`, click `Index this room`. Press Command+, (macOS) or Ctrl+, (Windows, Linux), click `Encrypted message search` in the left list of the `App settings` window, and wait until `Indexed rooms` shows `All messages are indexed` below `qa-deleted`. Do the same for `qa-leave`. | Encrypted rooms `qa-deleted` and `qa-leave`. The user of the desktop app is not the owner of `qa-leave`. | Both rooms show `All messages are indexed`. | Index both rooms and wait for the status. |
| 2 | In the browser of the second account, open the room `qa-deleted` and press F12 (Command+Option+I on macOS) to open the developer tools. Click the tab `Console`. Copy all of the file `qa/e2ee-search-mvp1/scripts/send-test-messages.js`, paste it in the console and press Enter. If the browser refuses the paste, type `allow pasting`, press Enter and paste again. Then run `await sendTestMessages('before-close')`. Open the room `qa-leave` in the browser with a click in its room list, so that the page does not load again, and run `await sendTestMessages('old-messages')`. | Sets `before-close` and `old-messages` | The console shows 6 and 22 messages. | Run one set in each room. |
| 3 | In the desktop app, open the Search messages panel of `qa-deleted` and search for `delword`. | `delword` | 5 messages show: `delword 1` to `delword 5`. The sixth message has a too long id, so the app leaves it out. | Search and count the results. |
| 4 | Quit the app fully: Command+Q on macOS, or `File` > `Quit` on Windows and Linux. |  | The app is closed. | Quit the app. |
| 5 | In the browser of the second account, open `qa-deleted` and run `await sendTestMessages('while-closed')` in the same console. | Set `while-closed`: deletes `delword 1`, `delword 2` and the message with the too long id | The console shows `while-closed: done, 3 messages`. The three messages are gone from the room. | Run the set while the app is closed. |
| 6 | Start the desktop app. Wait 1 minute, or longer when many rooms are in `Indexed rooms` (see Notes). Search for `delword` in `qa-deleted`. | `delword` | 3 messages show: `delword 3`, `delword 4` and `delword 5`. | Search each 10 seconds until 3 messages show, for at most 5 minutes. |
| 7 | Press Command+, (macOS) or Ctrl+, (Windows, Linux), click `Encrypted message search` in the left list, and read the message count in `Search index on this device`. In the main window, open `qa-leave`. In the room header, click the three-dot kebab button, then `Room information`. Below the room picture, click the three-dot button at the right of `Hide`, then `Leave`. In the dialog `Are you sure?`, click `Leave`. Wait 10 seconds and read the count again. |  | The room goes away from the left room list. The count drops by 22. In `Indexed rooms`, the row of the room reads `You are no longer a room member`. | Leave the room and compare the counts. |

## Evidence

- Screenshot of the `delword` results before and after the restart.
- Screenshot of `Search index on this device` before and after step 7.

## Failure Signals

- `delword 1` or `delword 2` still shows 5 minutes after the start.
- `delword 3`, `delword 4` or `delword 5` is not found.
- The count does not drop after the user leaves the room.

## Notes

- After a start, the app sends one request every 12 seconds and up to two requests for each indexed room. So with 7 rooms, the last room can take almost 3 minutes. To make the wait shorter, set `App settings` > `Encrypted message search` > `Pause between requests (seconds)` to `1` before the test, and back to `12` after it.
