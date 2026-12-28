---
id: AGENT-QA-003
title: Set up and connect the agent, with the data notice
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, workspace_9_with_mcp, access_mcp_permission, claude_account]
test_links: []
expected_result: The user logs in to Claude Code, reads the data notice, authorizes the agent, and the message field of the panel opens.
---

# Set up and connect the agent, with the data notice

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Setup screen, connect screen, OAuth consent of the workspace, token storage.
- User-visible risk: The user cannot connect, or connects without knowing where the messages go.
- Hypothesis: The notice shows before the authorization, and one authorization is enough, also after a restart.
- Smallest useful proof: Local UI check on a workspace that the agent never used.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. If Claude Code is not installed, the title is `Install Claude Code`: click `Install` and wait. | A computer where Claude Code is not logged in. To get this state, run `claude auth logout` in a terminal | The title `Log in to Claude Code` shows, with the command `claude auth login`. If the computer is already set up, continue with step 3. | Open the panel and read the title. |
| 2 | Click `Open terminal` and follow the steps in the terminal. On Linux, run the command in a terminal. Then click `Check again`. | `claude auth login` | On macOS and Windows a terminal opens with the login. After the login, the setup screen goes away. | Run the login, then click `Check again`. |
| 3 | Read the next screen and do not click yet. | Rocket.Chat 9.0.0 or later. In the workspace, `Administration`, `AI Center`, `MCP`: MCP on and `Allow dynamic client registration` on | The title is `Connect the agent to this workspace`. The text says `The messages and files that the agent reads go to the AI provider of the agent that you choose, such as Anthropic or OpenAI.` | Compare the text of the screen. |
| 4 | Click `Authorize in the workspace`. |  | A screen `Authorize access to your account` shows, with `You are logged in as` and your user. It warns that `Rocket.Chat Desktop agent` will have full, unrestricted access to your account. | Click the button and read the consent. |
| 5 | Click `Cancel`. |  | The agent is not connected. The connect screen shows again. | Cancel the consent. |
| 6 | Click `Authorize in the workspace` again, then `Authorize`. |  | The panel shows `What do you want to know about <workspace name>?` and a message field with the text `Ask anything. Type / for skills, paste links or images.` | Authorize and wait for the message field. |
| 7 | Press Command+, (macOS) or Ctrl+, (Windows, Linux) to open the `App settings` window. In its left list, click `Agent` (stars icon). Find `Workspace access`. |  | The workspace shows with a `Revoke access` button. | Read the list. |
| 8 | Quit the app, start it, and open the panel again. |  | The message field shows. The app does not ask for the authorization again. | Restart and open the panel. |

## Evidence

- Screenshot of the connect screen with the data notice.
- Screenshot of the consent screen.

## Failure Signals

- The consent opens before the user sees the data notice.
- `This computer has no secure storage` shows on a computer with a system keychain.
- The panel stays on a setup screen after `Check again`.
- The app asks for the authorization again after a restart.
