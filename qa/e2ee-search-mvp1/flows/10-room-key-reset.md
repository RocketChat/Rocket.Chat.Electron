---
id: E2EESEARCH-QA-010
title: Messages stay readable and searchable after a room key reset
platforms: [macos, windows, linux]
priority: regression
qase:
  suite: E2EE local search
  priority: medium
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires:
  [
    e2eesearch_qa_001_passed,
    second_account_in_browser,
    encrypted_room_qa_reset_owned_by_second_account,
  ]
test_links: []
expected_result: Messages that arrive before the app has the new room key become readable with no reload, and the search finds the old and the new messages.
---

# Messages stay readable and searchable after a room key reset

## Review Basis

- Comparison range: RocketChat/Rocket.Chat#44931.
- Changed surface: The room key handling of the web client, which the desktop index waits for.
- User-visible risk: New messages stay encrypted until a reload, and the search never finds them.
- Hypothesis: When the new key arrives, the app decrypts the waiting messages and adds them to the index.
- Smallest useful proof: Local UI repro with two accounts.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the browser of the second account, open the room `qa-reset` and press F12 (Command+Option+I on macOS) to open the developer tools. Click the tab `Console`. Copy all of the file `qa/e2ee-search-mvp1/scripts/send-test-messages.js`, paste it in the console and press Enter. If the browser refuses the paste, type `allow pasting`, press Enter and paste again. Then run `await sendTestMessages('old-messages')`. | Encrypted room `qa-reset`. The second account is its owner. | The console shows `old-messages: done, 22 messages`. | Run the set in the page of the second account. |
| 2 | In the desktop app, open the room `qa-reset` in the left room list. At the right end of the room header, click the magnifier icon, or click the three-dot kebab button and then `Search messages`. In the box `This room is not indexed`, click `Index this room`. Press Command+, (macOS) or Ctrl+, (Windows, Linux), click `Encrypted message search` in the left list of the `App settings` window, and wait until `Indexed rooms` shows `All messages are indexed` below `qa-reset`. |  | `qa-reset` shows `All messages are indexed`. | Index the room and wait for the status. |
| 3 | In the browser console, type `await sendTestMessages('reset-key')` but do not press Enter yet. In the desktop app, right-click the workspace in the sidebar, or its tab, and click `Reload`. Press Enter in the browser console at once, while the workspace loads. | Set `reset-key`: resets the room key and sends 3 messages | The console shows `reset-key: done, 3 messages`. | Start the reload and run the set less than 1 second later. |
| 4 | In the desktop app, open `qa-reset` and wait 15 seconds. Do not reload. |  | The messages `resetword 1`, `resetword 2` and `resetword 3` show as normal text at the end of the room. | Read the last 3 messages. |
| 5 | Open the Search messages panel and search for `resetword`, then for `oldword`. | `resetword`, `oldword` | `3 results found`, then `22 results found`. | Search and count the results. |

## Evidence

- Screenshot of the last messages of the room after step 4.
- Screenshot of the results for `resetword`.

## Failure Signals

- A `resetword` message shows as encrypted after 1 minute.
- `resetword` is readable in the room but not found by the search.

## Notes

- The dialog `Reset encryption keys` shows only for a room owner who has no key. The set `reset-key` does the same calls as this dialog.
