---
id: AGENT-QA-011
title: Log out and log in as another user
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, agent_connected, second_test_user_with_access_mcp]
test_links: []
expected_result: Another user of the same workspace on the same computer cannot see the conversations of the first user or use the access of the first user.
---

# Log out and log in as another user

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Check of the user in the workspace view, conversation list, account mismatch screen.
- User-visible risk: A second person on the computer reads the private conversations of the first user.
- Hypothesis: The agent works only while the workspace is logged in as the user who authorized it.
- Smallest useful proof: One logout and one login as a second user.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. Look at the conversation list. | User A, with at least one agent conversation | The conversations of user A show. Remember one title. | Read the titles. |
| 2 | In the workspace, click your avatar at the top of the room list and click `Logout`. |  | The login page of the workspace shows. In the panel, the conversations go away, and `Log in as the agent's user` shows. | Log out and read the panel. |
| 3 | Log in as the second user and open the panel. | User B | The panel shows `Log in as the agent's user` with the username of user A, and `Connect again`. The list has no conversation of user A. | Log in and read the panel and the list. |
| 4 | Click `Connect again`, then `Authorize in the workspace`, then `Authorize`. Start a conversation. | `Which user am I in this workspace?` | The consent shows user B. The answer names user B. | Connect as user B and ask. |
| 5 | In the search field of the conversation list, type the title from step 1. | Title from step 1 | `No conversations match your search.` shows. | Search for the title. |
| 6 | Log out, and log in as user A. Open the panel, and click `Connect again` if it shows. Authorize as user A. | User A | The conversations of user A show again. The conversation of user B does not show. | Log in as user A and read the list. |

## Evidence

- Screenshot of the panel after step 3 and after step 5.

## Failure Signals

- A title or a text of user A shows while user B is logged in.
- The agent answers as user A while user B is logged in.
- The conversations of user A are gone after step 6.
