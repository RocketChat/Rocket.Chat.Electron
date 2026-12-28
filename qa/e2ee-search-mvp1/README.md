# E2EE Local Search QA Pack

This folder holds manual and agent-readable QA flows for the local search of
end-to-end encrypted (E2EE) messages, MVP 1. The server cannot read E2EE
messages, so it cannot search them. With this feature, the desktop app keeps
an encrypted index of the decrypted messages of the rooms that the user
chooses, on this computer only. The "Search messages" panel of a room then
also finds encrypted messages.

The feature needs two builds:

- A Rocket.Chat Desktop build from the `feat/e2ee-search-mvp1` branch (the
  pull request comment "installer download" has the links).
- The Rocket.Chat web UI build of core pull request 43785. The desktop app
  loads it in place of the workspace's own UI, with the "Load a web UI build"
  setting. The server itself does not change.

The steps describe screen regions, visible labels and confirmation states,
so a QA engineer or a visual agent can run them without knowing the feature.

## Quick Start

1. Install the Desktop build from this branch. macOS is the first platform.
   Windows and Linux are best effort for MVP 1.
2. Add a workspace that has E2E encryption on, and sign in. Use an account
   that is a member of at least one encrypted room with some messages in it.
   Do not use a room with messages that you cannot lose from search.
3. Turn on Developer Mode: in the menu bar, click `Help`, then click
   `Developer Mode` so that it shows a check mark. A UI preview loads only in
   Developer Mode.
4. Open the `App settings` window: press Command+, on macOS or Ctrl+, on
   Windows and Linux. In the left list of that window, click `Appearance`.
   Scroll down to `Load a web UI build`.
5. In `Load a web UI build`, type `43785` in the field (placeholder
   `develop, 42364 or http://127.0.0.1:4173/`) and click `Add`. Wait until the
   text `Checking that the build exists…` goes away and the build shows in the
   list.
6. In `Apply to`, select the workspace, then click `Apply`. In the dialog
   `Load a different web UI for "<workspace URL>"?`, click `Load UI`. Wait for
   `Downloading and applying…` to end. The workspace reloads. Below the
   workspace in that section, the text reads
   `Active on this workspace: PR #43785 @ …`.

   The app keeps the web UI build only until it quits. After each restart of
   the app, do step 6 again. Without the build, the Search messages panel
   shows `Encrypted content cannot be searched.`

7. Unlock the encrypted messages of the workspace if the workspace asks for
   the E2EE password (a yellow banner at the top of the room list).
8. Follow the smoke order below.
9. For Qase import, run `node qa/scripts/export-qase-csv.mjs qa/e2ee-search-mvp1`
   and import the generated CSV with source type `Qase.io`.

To go back to the normal UI after the test: `App settings` > `Appearance` >
`Load a web UI build` > `Restore server UI`, or quit and start the app.

## Smoke Order

| Order | Flow                                       | Required on |
| ----- | ------------------------------------------ | ----------- |
| 1     | `flows/01-opt-in-index-room-and-search.md` | macOS       |
| 2     | `flows/02-remove-room-leaves-search.md`    | macOS       |
| 3     | `flows/03-old-messages-and-restart.md`     | macOS       |
| 4     | `flows/04-turn-off-and-clear.md`           | macOS       |
| 5     | `flows/05-linux-no-keyring.md`             | Linux       |

Run the same order on Windows and Linux when time permits.

## Known Limits Of MVP 1

- The index holds only the rooms that the user adds, one room at a time.
- The app never keeps an index that the system keyring does not protect.
  Without a keyring, local search is off, and Settings shows why. Flow 05
  covers a locked keyring on Linux.
- Edge cases (very large rooms, many workspaces, low disk space) are not in
  this pack.
- Intel Macs and Windows ia32 get no special work.

## Flow Result Format

Use this format in `results/` or in the ticket comment:

```text
Flow ID:
Platform:
Desktop build:
Web UI build:
Result: Pass | Fail | Blocked
Evidence:
Notes:
```

Attach the app log file for any failure: `Help` > `Open Log Viewer`.

## Folder Map

| Path       | Purpose                         |
| ---------- | ------------------------------- |
| `flows/`   | Structured QA flows             |
| `exports/` | Generated Qase CSV exports      |
| `results/` | Local run notes (not committed) |
