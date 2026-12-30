---
id: E2EESEARCH-QA-010
title: Messages stay readable and searchable after a room key reset
platforms: [macos, windows, linux]
priority: medium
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
| 3 | In the browser console, run `await sendTestMessages('reset-key')`. Do not reload the browser page until the end of this flow. | Set `reset-key`: resets the room key, sends 3 messages and keeps the new key in the browser | The console shows `reset-key: done, 3 messages`. | Run the set in the page of the second account. |
| 4 | In the desktop app, right-click the workspace in the sidebar, or its tab, and click `Reload`. Open `qa-reset`. |  | The room shows `Check back later` and no messages, because the app waits for the new key. | Reload the workspace and capture the room. |
| 5 | In the browser console, run `await sendTestMessages('send-key')`. Look at the desktop app, and do not reload it. | Set `send-key`: sends the new key to the other members | Within 15 seconds, the room shows its messages. The last three are `resetword 1`, `resetword 2` and `resetword 3`. | Send the key and read the last 3 messages. |
| 6 | Wait 30 seconds. Open the Search messages panel and search for `resetword`, then for `oldword`. Scroll down to the end of the list, because it loads 10 messages at a time. | `resetword`, `oldword` | 3 messages, `resetword 3` to `resetword 1`. Then 22 messages, `oldword 22` to `oldword 1`. | Search and count the results. |

## Evidence

- Screenshot of the room after steps 4 and 5.
- Screenshot of the results for `resetword`.

## Failure Signals

- The room still shows `Check back later`, or a `resetword` message shows as encrypted, 1 minute after step 5.
- `resetword` is readable in the room but not found by the search.

## Notes

- The dialog `Reset encryption keys` shows only for a room owner who has no key. The set `reset-key` does the same calls as this dialog.
