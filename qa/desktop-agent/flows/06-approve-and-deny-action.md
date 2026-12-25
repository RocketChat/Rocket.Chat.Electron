---
id: AGENT-QA-006
title: Approve and deny an action in the workspace
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, agent_connected, test_private_channel, second_test_user]
test_links: []
expected_result: An action in the workspace runs only after Approve, and Deny changes nothing.
---

# Approve and deny an action in the workspace

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Action card `Add people to the room`.
- User-visible risk: The agent changes a room without the user's approval.
- Hypothesis: With the default settings, each action waits on a card.
- Smallest useful proof: One denied and one approved action in a test channel.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Press Command+, (macOS) or Ctrl+, (Windows, Linux) to open the `App settings` window. In its left list, click `Agent` (stars icon). Look at `Act without asking`, below `Default access`. |  | `React and mark`, `Join and add people` and `Rooms and teams` are off. This is the default. | Read the four switches. |
| 2 | In the room list of the main window, open the test channel and read its member list. | A private channel that you own, without the second test user | The second user is not a member. | Read the members. |
| 3 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). Send the prompt. | `Add @<second user> to this channel` | A card `Add people to the room` shows, with a shield icon, the channel, the user, and the buttons `Approve` and `Deny`. The member list does not change. | Send the prompt and read the card. |
| 4 | Click `Deny`. |  | The card shows `Denied. Nothing changed.` The second user is not a member. | Deny and read the members. |
| 5 | Send the prompt again. On the new card, click `Approve`. | `Add @<second user> to this channel` | The card has no buttons and shows the result. The second user is a member, and the channel shows it in a system message. | Approve and read the members. |
| 6 | Remove the second user from the channel in the workspace, to restore the start state. |  | The user is not a member. | Remove the member. |

## Evidence

- Screenshot of the card before and after `Approve`.
- Screenshot of the system message in the channel.

## Failure Signals

- The member is in the channel before `Approve`, or after `Deny`.
- The card shows a result, and the member list does not change.
- The agent says that it added the user, and no card showed.
