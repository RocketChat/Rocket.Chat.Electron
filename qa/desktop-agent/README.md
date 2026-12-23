# Desktop Agent QA Pack

This folder holds manual and agent-readable QA flows for the desktop agent and
for dictation. Both are experimental, and both need Developer Mode. The agent is
a panel in the app that answers questions about the workspace with a coding
agent of the user, such as Claude Code. [docs/agent.md](../../docs/agent.md) explains the
requirements, the data and the limits.

The flows cover the release risks: who can see the feature, what the agent can
do without a click, and what stays after a logout or a revoke. They are derived
from the `feat/desktop-agent` branch against `dev`, as a partial surface review.

The steps describe screen regions, visible labels and confirmation states, so a
QA engineer or a visual agent can run them without knowing the feature.

## Quick Start

1. Install the Desktop build of the branch. Back up the user data folder first,
   or use a computer without a real profile. The flows create messages, files
   and conversations.
2. Use a test workspace with Rocket.Chat 9.0.0 or later and a license with the
   AI add-on. As an administrator, open `Administration`, `AI Center`, `MCP`.
   Turn on `Enable MCP endpoint`, `Expose extended MCP toolset` and
   `Allow dynamic client registration`.
3. In `Administration`, `Permissions`, give `access-mcp` to the role of the test
   users. By default only the `admin` role has it.
4. Prepare two test users, one public test channel with at least 100 messages,
   and one private channel that the first user owns.
5. Prepare an account for Claude Code. The answers use the plan of that account.
6. Add the workspace in the app and sign in as the first user.
7. Follow the smoke order below. Flow 01 starts with Developer Mode off. After
   flow 01, click `Help`, then `Developer Mode`, so that it has a check mark.
8. For Qase import, run `node qa/scripts/export-qase-csv.mjs qa/desktop-agent`
   and import the generated CSV with source type `Qase.io`. Confirm the values of
   `suite`, `priority` and `severity` with the owner of the Qase project first.

## Smoke Order

| Order | Flow                                           | Required on                          |
| ----- | ---------------------------------------------- | ------------------------------------ |
| 1     | `flows/01-developer-mode-off-shows-nothing.md` | macOS, Windows, Linux                |
| 2     | `flows/02-admin-lock.md`                       | macOS, Windows, Linux                |
| 3     | `flows/03-setup-and-connect.md`                | macOS, Windows, Linux                |
| 4     | `flows/04-ask-about-the-open-room.md`          | macOS, Windows, Linux                |
| 5     | `flows/05-propose-send-and-save-draft.md`      | macOS, Windows, Linux                |
| 6     | `flows/06-approve-and-deny-action.md`          | macOS, Windows, Linux                |
| 7     | `flows/07-supervised-permission-request.md`    | macOS, Windows, Linux                |
| 8     | `flows/08-stop-and-queue.md`                   | macOS, Windows, Linux                |
| 9     | `flows/09-restart-with-a-cut-answer.md`        | macOS, Windows, Linux                |
| 10    | `flows/10-scheduled-task-run.md`               | macOS, Windows, Linux                |
| 11    | `flows/11-logout-and-another-user.md`          | macOS, Windows, Linux                |
| 12    | `flows/12-revoke-access.md`                    | macOS, Windows, Linux                |
| 13    | `flows/13-dictation-on-and-off.md`             | macOS (Apple silicon), Windows (x64) |

Flow 04 to 12 use Claude Agent. When time permits, run flows 04, 05 and 08 with
Codex and OpenCode. Run flow 04 with Grok only on a computer without files that
matter, because Grok never asks before it acts.

## Known Limits

- The answers come from an AI model, so their words are different each time.
  Compare facts, cards and results, and not the exact text.
- The names of the buttons in a permission question come from the agent.
- On Linux, the agent needs a system keyring, and `Open terminal` does not open
  a terminal.
- Dictation is not on Linux, on Intel Macs or on Windows ia32 and arm64.

## Flow Result Format

Use this format in `results/` or in the release notes of the QA pass:

```text
Flow ID:
Platform:
Desktop build:
Workspace version:
Agent and its version:
Result: Pass | Fail | Blocked
Evidence:
Notes:
```

Attach the app log file for any failure: `Help` > `Open Log Viewer`. Remove
private messages from the evidence before you share it.

## Folder Map

| Path       | Purpose                         |
| ---------- | ------------------------------- |
| `flows/`   | Structured QA flows             |
| `exports/` | Generated Qase CSV exports      |
| `results/` | Local run notes (not committed) |
