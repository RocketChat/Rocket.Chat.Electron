---
id: AGENT-QA-009
title: Restart the app during an answer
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
expected_result: After a restart during an answer, the app shows the cut answer and continues it only after a click.
---

# Restart the app during an answer

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Notice for cut answers, `Continue` and `Dismiss`, stored conversations.
- User-visible risk: The user loses the conversation, or the agent starts again without a click.
- Hypothesis: The conversation is on the disk, and with the default settings nothing resumes by itself.
- Smallest useful proof: One quit during an answer.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Press Command+, (macOS) or Ctrl+, (Windows, Linux) to open the `App settings` window. In its left list, click `Agent` (stars icon). Look at `Experimental features`, `In a conversation`. |  | `Continue cut answers` is on, and `Resume cut answers on start` is off. This is the default. | Read the two switches. |
| 2 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). Send the prompt. | `Summarize the last 100 messages of this room in ten long paragraphs` | The answer starts. | Start a long answer. |
| 3 | When the first paragraph shows, quit the app: Command+Q on macOS, `File`, then `Quit Rocket.Chat`, on Windows and Linux. |  | The app closes. | Quit during the answer. |
| 4 | Start the app and open the panel. |  | `1 answer cut off` shows with `The app quit at <time>.` and the buttons `Dismiss`, `Resume all` and `Open`. If the conversation itself opens, it shows `The app quit at <time>, before this answer ended.` instead. No answer runs. | Restart and read the notice. |
| 5 | If you see `Open`, click it. Read the conversation. |  | The prompt and the text that arrived before the quit show. `Continue` and `Dismiss` show below them. | Open the conversation and compare the text. |
| 6 | Click `Continue`. |  | The agent finishes the answer in the same conversation. The notice goes away. | Continue and wait for the end. |
| 7 | Do steps 2 to 4 again, and click `Dismiss`. |  | The notice goes away. The text stays, and no answer starts. After one more restart, the notice does not show again. | Dismiss, restart and check. |

## Evidence

- Screenshot of the notice after the restart.

## Failure Signals

- The conversation or its text is gone after the restart.
- The answer resumes without a click.
- The notice shows again after `Dismiss`.
