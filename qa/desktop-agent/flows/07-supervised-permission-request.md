---
id: AGENT-QA-007
title: Supervised access asks before a file change
platforms: [macos, windows, linux]
priority: smoke
qase:
  suite: Desktop agent
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, agent_connected, claude_agent_selected]
test_links: []
expected_result: In Supervised access, the agent asks before it creates a file, and the refused file does not exist.
---

# Supervised access asks before a file change

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Access menu of the message field, permission request, local tools of the agent.
- User-visible risk: The agent changes files on the computer without a question.
- Hypothesis: `Supervised` asks before each file change and command that is not read-only.
- Smallest useful proof: One refused and one allowed file in the working folder of the agent.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). In the bar below the message field, point at the hand icon. | Claude Agent in the model menu of the same bar. In `App settings`, `Agent`, `Folders`, the `Working folder` field is empty | The tooltip starts with `Supervised` and says `Ask before commands and file changes.` | Read the title of the access button. |
| 2 | Send the prompt, and put the window of another app in front at once. | `Create a file agent-qa-1.txt in your working folder with the text hello` | The system shows the notification `The agent needs your permission`. | Send the prompt and read the system notification. |
| 3 | Go back to the app and read the end of the answer. |  | The answer waits at a question with a shield icon that names the file. It has buttons to allow and to refuse. The names of the buttons come from the agent. | Read the question. |
| 4 | Click the button that refuses. |  | The question changes to `Answered:` with your choice. The agent says that it did not create the file. | Refuse and read the row. |
| 5 | Look in the folder `agent/workspace` in the user data folder of the app. | `%APPDATA%\Rocket.Chat\` on Windows, `~/Library/Application Support/Rocket.Chat/` on macOS, `~/.config/Rocket.Chat/` on Linux | `agent-qa-1.txt` does not exist. | List the folder. |
| 6 | Send the prompt. Click the blue button that allows it one time. | `Create a file agent-qa-2.txt in your working folder with the text hello` | The answer continues, and `agent-qa-2.txt` exists with the text `hello`. | Allow and read the file. |
| 7 | Send the prompt again with another name. | `Create a file agent-qa-3.txt in your working folder with the text hello` | The agent asks again, because the last answer was for one time. Refuse it. | Send the prompt and read the question. |

## Evidence

- Screenshot of the question before the answer.
- List of the folder after step 7.

## Failure Signals

- A file exists before the user allows it, or after the user refuses.
- No question shows, and the access is `Supervised`.
- The answer waits, and no question or notification shows.
