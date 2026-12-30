---
id: E2EESEARCH-QA-006
title: Very long messages do not block the app or the search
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
    encrypted_room_qa_long_text,
  ]
test_links: []
expected_result: While very long encrypted messages arrive, after a restart and during a search, the app reacts within 1 second, and the search finds each message.
---

# Very long messages do not block the app or the search

## Review Basis

- Comparison range: RocketChat/Rocket.Chat.Electron#3833.
- Changed surface: The text form of the index (`src/e2eeSearch/sanitize.ts`) and the preview of a long message (`src/e2eeSearch/engine.ts`).
- User-visible risk: One message of another member stops the whole app for seconds, for all workspaces and again after each start. Or each search takes seconds.
- Hypothesis: The time of indexing and of a search does not grow with the square of the length of a message.
- Smallest useful proof: Local UI repro with ten messages of 20,000 to 65,000 characters. `engine.main.spec.ts` covers the length of each text part.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the desktop app, open the room `qa-long-text` in the left room list. At the right end of the room header, click the magnifier icon, or click the three-dot kebab button and then `Search messages`. In the box `This room is not indexed`, click `Index this room`. Press Command+, (macOS) or Ctrl+, (Windows, Linux), click `Encrypted message search` in the left list of the `App settings` window, and wait until `Indexed rooms` shows `All messages are indexed` below `qa-long-text`. | Empty encrypted room `qa-long-text` with both accounts | The room is in `Indexed rooms`. | Index the room and wait for the status. |
| 2 | In the desktop app, click another room in the left room list, for example `general`. |  | The other room is open. | Open another room. |
| 3 | In the browser of the second account, open the room `qa-long-text` and press F12 (Command+Option+I on macOS) to open the developer tools. Click the tab `Console`. Copy all of the file `qa/e2ee-search-mvp1/scripts/send-test-messages.js`, paste it in the console and press Enter. If the browser refuses the paste, type `allow pasting`, press Enter and paste again. Type `await sendTestMessages('long-text'); await sendTestMessages('repeated-word')` in one line, but do not press Enter yet. Put the browser and the desktop app side by side. | Sets `long-text` and `repeated-word` | The console shows `Ready` and the list of sets. | Paste the helper and prepare the command. |
| 4 | Press Enter in the browser console. At once, click different rooms in the desktop app, and open and close the `App settings` window. Go on for 10 seconds after the console shows that both sets are done. |  | Each click shows its result within 1 second. The mouse pointer does not become a wait cursor. The console shows `long-text: done, 5 messages` and `repeated-word: done, 5 messages`. | Start the measurement before the first message. The longest pause of the main process stays below 1 second. |
| 5 | Open the room `qa-long-text`, open the Search messages panel and search for each word: `longmarks`, `longkana`, `longjoined`, `longligature`, `longwords`. | The five words | Each search shows 1 message, with the word highlighted in yellow. | Search and count the results. |
| 6 | Search for `zebra`. | `zebra` | 5 messages show within 2 seconds. Each preview has highlighted words. | Search and measure the time. |
| 7 | Quit the app fully: Command+Q on macOS, or `File` > `Quit` on Windows and Linux. Start it again. Click different rooms in the first 30 seconds. Then search for `longmarks` and `zebra` again in `qa-long-text`. |  | The app reacts to each click. The searches show 1 message and 5 messages. | Restart, measure the longest pause, and search. |

## Evidence

- Screenshot of the results for `longmarks` and `zebra`.
- The longest pause in steps 4 and 7, or a screen recording of these steps.

## Failure Signals

- The app does not react for more than 1 second in step 4 or 7.
- A search for `zebra` takes more than 2 seconds.
- One of the five words is not found.
