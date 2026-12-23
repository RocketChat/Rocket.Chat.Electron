---
id: AGENT-QA-012
title: Revoke the access of the agent
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, agent_connected]
test_links: []
expected_result: After Revoke access, the agent cannot read the workspace until the user authorizes it again, and the conversations stay.
---

# Revoke the access of the agent

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: `Workspace access` in App settings, stored tokens.
- User-visible risk: The agent continues to read the workspace after the user took the access away.
- Hypothesis: A revoke deletes the tokens from the computer at once.
- Smallest useful proof: One revoke during an answer.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). Send the prompt. | `Read the last 50 messages of five different rooms, one room at a time, and summarize each one` | The answer starts and reads rooms. | Start an answer with many reads. |
| 2 | During the answer, press Command+, (macOS) or Ctrl+, (Windows, Linux). In the left list, click `Agent`. In `Workspace access`, click `Revoke access` next to the workspace. |  | The workspace leaves the list. When it was the only one, `The agent is not connected to any workspace.` shows. | Revoke during the answer. |
| 3 | Look at the panel. |  | The panel shows `Connect the agent to this workspace`. The agent reads no other room. | Read the panel. |
| 4 | Quit the app, start it, and open the panel. |  | The connect screen shows again. | Restart and read the panel. |
| 5 | Click `Authorize in the workspace`, then `Authorize`. |  | The message field shows. The earlier conversations are in the list. | Connect and read the list. |

## Evidence

- Screenshot of `Workspace access` after the revoke.
- Screenshot of the panel after step 3.

## Failure Signals

- The agent reads a room after the revoke.
- The panel stays connected after the revoke.
- The conversations are gone after the new connection.
