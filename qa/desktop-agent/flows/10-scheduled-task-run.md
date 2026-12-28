---
id: AGENT-QA-010
title: Run a scheduled task and hold it with Pause all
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
expected_result: A scheduled task runs in its own conversation, only reads, and does not start while Pause all is on.
---

# Run a scheduled task and hold it with Pause all

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: `Scheduled tasks`, `Quiet hours and Pause all`, unattended runs.
- User-visible risk: The agent acts in the workspace while nobody watches, or the user cannot stop it.
- Hypothesis: A scheduled run has no way to send or change anything, and `Pause all` holds it.
- Smallest useful proof: One `Run now`, one start at a set time, one held start.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Press Command+, (macOS) or Ctrl+, (Windows, Linux) to open the `App settings` window. In its left list, click `Agent` (stars icon). Scroll to `Experimental features`, `Background runs and notifications`, `Scheduled tasks`. Click `Schedule a task`. |  | A form shows with a prompt field, `Time`, `Repeat`, the days and `Add task`. | Open the form. |
| 2 | Write the prompt, select today, and set `Time` to 1 hour from now. Click `Add task`. | `Summarize the last messages of #<test channel>, and send the summary to that channel` | The task shows with `Next run:`. | Add the task. |
| 3 | Click `Run now` on the task. |  | `Last run:` shows with `Running`, then with `Answered`. The system shows `Answer ready` when the app is not in front. | Click and wait for the result. |
| 4 | Click `Open conversation`. |  | The conversation shows in the agent with a clock icon at its title. It has the summary and at most a card with `Send`. The channel has no new message. | Open the conversation and check the room. |
| 5 | Below `Scheduled tasks`, find `Quiet hours and Pause all` and turn on `Pause all`. On the task, click `Edit`, set `Time` to 2 minutes from now, and click `Save`. Wait 4 minutes. |  | The task does not run. | Set the time, wait, and read `Last run:`. |
| 6 | Turn off `Pause all` and wait 2 minutes. |  | The task runs one time. | Turn it off and read `Last run:`. |
| 7 | Click `Delete` on the task. |  | The task goes away. The conversations of its runs stay in the list. | Delete the task. |

## Evidence

- Screenshot of the task after step 3 and of the conversation in step 4.

## Failure Signals

- The channel gets a message from the run.
- The task starts while `Pause all` is on.
- `Last run:` shows `Failed`.
