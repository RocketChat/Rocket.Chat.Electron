---
id: E2EESEARCH-QA-008
title: The preview of a long message shows and marks the right words
platforms: [macos, windows, linux]
priority: regression
qase:
  suite: E2EE local search
  priority: medium
  severity: minor
  status: actual
  automation: manual
  qase_id: null
requires:
  [
    e2eesearch_qa_001_passed,
    second_account_in_browser,
    encrypted_room_qa_previews,
  ]
test_links: []
expected_result: The preview shows the place with the most words of the search and marks exactly the found words, in each script.
---

# The preview of a long message shows and marks the right words

## Review Basis

- Comparison range: RocketChat/Rocket.Chat.Electron#3833.
- Changed surface: The preview of a message over 1 KB (`longSnippet` in `src/e2eeSearch/engine.ts`) and the text form of long words (`src/e2eeSearch/sanitize.ts`).
- User-visible risk: The result shows a part of the message without the found words, marks a wrong word, or a word with many accents is not found.
- Hypothesis: A long message gives the same marks as a short one, and the preview starts near the best place.
- Smallest useful proof: Local UI repro of six messages. `engine.main.spec.ts` covers each case.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the browser of the second account, open the room `qa-previews` and press F12 (Command+Option+I on macOS) to open the developer tools. Click the tab `Console`. Copy all of the file `qa/e2ee-search-mvp1/scripts/send-test-messages.js`, paste it in the console and press Enter. If the browser refuses the paste, type `allow pasting`, press Enter and paste again. Then run `await sendTestMessages('previews')`. The console also shows the search text of step 8. Copy that text. | Set `previews`, encrypted room `qa-previews` | The console shows `previews: done, 6 messages`. | Run the set and keep the search text of step 8. |
| 2 | In the desktop app, open the room `qa-previews` in the left room list. At the right end of the room header, click the magnifier icon, or click the three-dot kebab button and then `Search messages`. In the box `This room is not indexed`, click `Index this room`. Press Command+, (macOS) or Ctrl+, (Windows, Linux), click `Encrypted message search` in the left list of the `App settings` window, and wait until `Indexed rooms` shows `All messages are indexed` below `qa-previews`. |  | `qa-previews` shows `All messages are indexed`. | Index the room and wait for the status. |
| 3 | In the Search messages panel, search for `cat cats`. | `cat cats` | `1 result found`. The preview ends with `the cat cats`, with both words in yellow. | Compare the end of the preview and the marked words. |
| 4 | Search for `μάθημα`. | Greek word with an accent | `1 result found`. The preview ends with `μάθημα` in yellow. It does not mark `μαθημα`, the word with no accent. | Compare the marked word. |
| 5 | Search for `alpha beta`. | `alpha beta` | `1 result found`. The preview shows `alpha`, a row of `x`, and `beta`. Both words are in yellow. | Compare the marked words. |
| 6 | Search for `giraffe`. | `giraffe` | `1 result found`. The preview shows `giraffe` in yellow, after characters with many accents. | Compare the marked word. |
| 7 | Search for `회의일정`. | Korean word | `1 result found`. The preview shows the whole word in yellow, not separate letters. | Compare the marked word. |
| 8 | Paste the search text from step 1 in the search field. | One Greek letter with 33 accents | `1 result found`, with the letter in yellow. | Search with the text from the console. |

## Evidence

- Screenshot of the result of each search.

## Failure Signals

- A preview has no yellow word.
- A search shows `No results found`.
- The preview shows only one of two words that are near each other.
