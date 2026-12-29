# E2EE Local Search QA Pack

This folder holds manual and agent-readable QA flows for the local search of
end-to-end encrypted (E2EE) messages, MVP 1. The server cannot read E2EE
messages, so it cannot search them. With this feature, the desktop app keeps
an encrypted index of the decrypted messages of the rooms that the user
chooses, on this computer only. The "Search messages" panel of a room then
also finds encrypted messages.

The feature needs:

- A Rocket.Chat Desktop build from `dev` that has
  RocketChat/Rocket.Chat.Electron#3688.
- A workspace on server 9.2.0-rc.1 or later. Its web client has the search of
  encrypted messages.

The steps describe screen regions, visible labels and confirmation states,
so a QA engineer or a visual agent can run them without knowing the feature.

## Quick Start

1. Install the Desktop build. macOS is the first platform. Windows and Linux
   are best effort for MVP 1.
2. Add a workspace that has E2E encryption on, and sign in. Use an account
   that is a member of at least one encrypted room with some messages in it.
   Do not use a room with messages that you cannot lose from search.
3. Unlock the encrypted messages of the workspace if the workspace asks for
   the E2EE password (a yellow banner at the top of the room list).
4. For flows 06 to 10, sign in with a second test account in a normal browser,
   for example Chrome. Create the encrypted rooms that the flow names, with
   both accounts as members. Use a test workspace only.
5. Follow the smoke order below.
6. For Qase import, run `node qa/scripts/export-qase-csv.mjs qa/e2ee-search-mvp1`
   and import the generated CSV with source type `Qase.io`.

## Test Messages

A person cannot type the messages of flows 06 to 10, because they are too long
or have special ids. `scripts/send-test-messages.js` sends them. Paste it in
the browser console of the second account, with the encrypted room open. Then
run one set, for example `await sendTestMessages('long-text')`. The flows name
the sets that they need.

## Smoke Order

| Order | Flow                                                 | Required on |
| ----- | ---------------------------------------------------- | ----------- |
| 1     | `flows/01-opt-in-index-room-and-search.md`           | macOS       |
| 2     | `flows/02-remove-room-leaves-search.md`              | macOS       |
| 3     | `flows/03-old-messages-and-restart.md`               | macOS       |
| 4     | `flows/04-turn-off-and-clear.md`                     | macOS       |
| 5     | `flows/05-linux-no-keyring.md`                       | Linux       |
| 6     | `flows/06-long-messages-stay-fast.md`                | macOS       |
| 7     | `flows/07-long-id-or-username-keeps-room-indexed.md` | macOS       |
| 8     | `flows/09-deleted-messages-and-left-rooms.md`        | macOS       |

Then run the regression flows: `flows/08-preview-of-long-messages.md`,
`flows/10-room-key-reset.md` and `flows/11-minimum-history-depth.md`.

Run the same order on Windows and Linux when time permits.

## Regression Checks

Check each of these behaviors again before each release.

| Expected behavior                                                | Source                                                             | Flow and step     |
| ---------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------- |
| Very long messages do not block the app, also after a restart    | RocketChat/Rocket.Chat.Electron#3833                               | 06, steps 4 and 7 |
| A search for a word that long messages repeat stays fast         | RocketChat/Rocket.Chat.Electron#3833                               | 06, step 6        |
| A message with a too long id does not stop the index of its room | RocketChat/Rocket.Chat.Electron#3833                               | 07, steps 3 to 6  |
| A message with a too long username stays searchable              | RocketChat/Rocket.Chat.Electron#3833                               | 07, step 5        |
| The preview shows the place with the most words of the search    | RocketChat/Rocket.Chat.Electron#3833                               | 08, steps 3 and 5 |
| The preview marks accents like the index does                    | RocketChat/Rocket.Chat.Electron#3833                               | 08, steps 4 and 6 |
| Korean words stay whole in a long word                           | RocketChat/Rocket.Chat.Electron#3833                               | 08, step 7        |
| A word with more than 32 accents is found at each place          | RocketChat/Rocket.Chat.Electron#3833                               | 08, step 8        |
| A message that was deleted while the app was closed is not found | RocketChat/Rocket.Chat.Electron#3833, RocketChat/Rocket.Chat#44931 | 09, step 6        |
| The messages of a left room leave the index                      | RocketChat/Rocket.Chat#44931                                       | 09, step 7        |
| A room that is indexed again fills in without a restart          | RocketChat/Rocket.Chat#44931                                       | 02, step 6        |
| Messages stay readable and searchable after a room key reset     | RocketChat/Rocket.Chat#44931                                       | 10, steps 4 and 5 |
| The history depth does not accept 0                              | RocketChat/Rocket.Chat.Electron#3832                               | 11, step 2        |

These cases have only unit tests, because a person cannot see or cause them in
a reliable way: a character cut in half at the text limit, a too long room name
or history cursor, the names of pruned files, and deletes in a room before its
first history page or after its encryption was turned off.

## Known Limits Of MVP 1

- The index holds only the rooms that the user adds, one room at a time.
- The app never keeps an index that the system keyring does not protect.
  Without a keyring, encrypted message search is off, and Settings shows why. Flow 05
  covers a locked keyring on Linux.
- Very large rooms, many workspaces and low disk space are not in this pack.
- Intel Macs and Windows ia32 get no special work.

## Flow Result Format

Use this format in `results/` or in the ticket comment:

```text
Flow ID:
Platform:
Desktop build:
Server version:
Result: Pass | Fail | Blocked
Evidence:
Notes:
```

Attach the app log file for any failure: `Help` > `Open Log Viewer`.

## Folder Map

| Path       | Purpose                             |
| ---------- | ----------------------------------- |
| `flows/`   | Structured QA flows                 |
| `exports/` | Generated Qase CSV exports          |
| `results/` | Local run notes (not committed)     |
| `scripts/` | Helper that sends the test messages |
