---
id: AGENT-QA-004
title: Ask about the open room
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
expected_result: The agent answers with facts from the open room and links to the messages, and nothing changes in the workspace.
---

# Ask about the open room

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: Conversation, open room chip, read tools, sources and links.
- User-visible risk: The agent answers about the wrong room, invents facts, or posts to the room.
- Hypothesis: The agent reads the room that the user has open, and only reads.
- Smallest useful proof: One real question on a room with known messages.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | In the left room list, open a channel. Read two messages and remember one fact from them. | A channel with at least 10 messages | The messages show. | Open the room and record one fact. |
| 2 | In the main window, click the `Agent` button (stars icon) in the top bar. It is at the right end on macOS and with the `Tabs` switcher, and at the left end on Windows and Linux with the other switchers. In the panel, click `New conversation` (pencil icon at the top). |  | The name of the open room shows on a chip in the bar below the message field. Prompts such as `Summarize what was said here.` show above it. | Open a new conversation and read the chip. |
| 3 | Click the prompt `Summarize what was said here.` |  | The text goes in the message field. It is not sent yet. | Click the prompt and read the field. |
| 4 | Click the `Send` button (paper plane icon) or press Enter. |  | `Starting the agent…` shows, then `The agent is working…` with a timer that counts. A red `Stop` button (square icon) shows. | Send and read the status line. |
| 5 | Wait for the end of the answer and compare it with the room. | Fact from step 1 | The answer is about this room and has the fact. The status line goes away. | Compare the answer with the messages. |
| 6 | Click a link to a message in the answer, or open `Sources` below the answer and click an entry. |  | The workspace shows that message in its room. | Click one link and read the open room. |
| 7 | Look at the end of the channel. |  | No new message from you is in the channel. | Check the last messages of the room. |
| 8 | Right-click a message in the channel. Click `Send to agent`, then `Ask about this`. |  | The panel shows a chip for the message above the message field, and nothing is sent. | Use the menu item and read the composer. |

## Evidence

- Screenshot of the answer next to the room.

## Failure Signals

- The answer is about another room, or has facts that are not in the room.
- A message is in the channel that you did not send.
- The status stays on `Starting the agent…` for more than 1 minute.
