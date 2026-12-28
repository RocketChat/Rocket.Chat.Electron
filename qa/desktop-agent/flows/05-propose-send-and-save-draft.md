---
id: AGENT-QA-005
title: Send a proposed message and save one as a draft
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, agent_connected, test_channel]
test_links: []
expected_result: A proposed message goes out only after the user clicks Send, Undo stops it, and Save as draft puts it in the message field of the room.
---

# Send a proposed message and save one as a draft

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Message card with `Send`, `Undo`, `Edit` and `Save as draft`.
- User-visible risk: A message goes out without the user's click, twice, or to the wrong room.
- Hypothesis: The agent cannot send by itself with the default settings.
- Smallest useful proof: One card for each result in a test channel.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Press Command+, (macOS) or Ctrl+, (Windows, Linux) to open the `App settings` window. In its left list, click `Agent` (stars icon). In `New conversations`, look below `Default access` at `Save drafts` and `Send messages`. |  | Both switches are off. This is the default. | Read the two switches. |
| 2 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). Send the prompt. | `Propose a message for #<test channel> that says: Agent QA one` | A card shows with the name of the channel, the text, and the buttons `Send`, `Send later`, `Edit`, `Save as draft` and `Copy`. The channel has no new message. | Send the prompt and read the card. |
| 3 | On the card, click `Send`, and click `Undo` in less than 5 seconds. |  | `Sending in 5 seconds` shows with `Undo`. After the click, the card has its buttons again. The channel has no new message after 10 seconds. | Click both buttons and check the room. |
| 4 | Click `Edit`, change the text, and click `Done`. Then click `Send` and wait. | `Agent QA one edited` | The card shows `Sent` and `Open message`. The channel has the changed message one time, from your user. | Edit, send, and count the messages. |
| 5 | Click `Open message`. |  | The workspace shows the sent message. | Click the button and read the open room. |
| 6 | Send the next prompt in the same conversation. On the new card, click `Save as draft`. | `Propose a message for #<test channel> that says: Agent QA two` | The card shows `Saved as the draft` and `Open room`. | Send the prompt and save the draft. |
| 7 | Click `Open room` and look at the message field of the channel. |  | The field has `Agent QA two`. The channel has no message with that text. | Read the message field and the last messages. |
| 8 | Send the next prompt in the panel. On the new card, click `Save as draft`. | `Propose a message for #<test channel> that says: Agent QA three` | The card shows `You already have a draft there:` with the old text, and `Keep both`, `Replace it` and `Cancel`. | Save a second draft and read the card. |
| 9 | Click `Keep both`, then `Open room`. |  | The field has both texts. Clear the field when you are done. | Read the message field. |

## Evidence

- Screenshot of the card after step 4 and after step 8.
- Screenshot of the channel after step 9.

## Failure Signals

- The channel has a message before the click on `Send`.
- The message is in the channel two times.
- The message goes out after `Undo`.
- `Save as draft` replaces the text of the user without a question.
