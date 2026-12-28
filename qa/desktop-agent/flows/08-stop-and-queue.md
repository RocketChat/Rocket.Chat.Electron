---
id: AGENT-QA-008
title: Stop an answer and queue prompts
platforms: [macos, windows, linux]
priority: release
qase:
  suite: Desktop agent
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, agent_connected]
test_links: []
expected_result: A queued prompt starts after the answer ends, and a stop pauses the queue until the user resumes it.
---

# Stop an answer and queue prompts

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: `Stop` button, `Queued prompts` list, Escape key.
- User-visible risk: The agent continues after a stop, or a queued prompt starts by itself after a stop.
- Hypothesis: A stop ends the answer and holds the queue.
- Smallest useful proof: One queue that runs and one queue that is stopped.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). Send the prompt. | `Summarize the last 100 messages of this room in ten long paragraphs` | `The agent is working…` shows. A red `Stop` button and a `Send` button show. | Start a long answer. |
| 2 | During the answer, type a prompt and press Enter. Do it again with a second prompt. | `Say only the word one`, then `Say only the word two` | `Queued prompts` shows both above the message field, with `The first starts when the answer ends`. The first answer continues. | Queue two prompts and read the list. |
| 3 | Wait for the end of the first answer. |  | The two prompts start by themselves, one after the other. The list becomes empty. | Wait and read the order of the answers. |
| 4 | Send the long prompt from step 1 again, queue a prompt, and press Escape in the message field. | `Say only the word three` | The answer stops, and `You stopped the answer` shows. The queue shows `Paused` and `Nothing starts until you resume the queue or send`. | Press Escape and read the row and the queue. |
| 5 | Wait 30 seconds. |  | Nothing starts. | Wait and check that no answer starts. |
| 6 | Click `Resume queue`. |  | The queued prompt starts, and the answer is `three`. | Resume and read the answer. |
| 7 | Send the long prompt again and click the `Stop` button. Read the room that is open in the workspace. |  | The answer stops. The workspace has no message from the stopped answer. | Click `Stop` and check the room. |

## Evidence

- Screenshot of the queue in step 2 and in step 4.

## Failure Signals

- Text still arrives after the stop.
- A queued prompt starts after the stop without a click.
- A queued prompt is lost or starts two times.
