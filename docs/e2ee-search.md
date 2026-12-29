# E2EE local search: desktop design notes

This document records the rules that the desktop code follows for the local
search index of end-to-end encrypted (E2EE) messages. It is the tracked
reference for the bridge contract, the server identification and the folder
layout. When the code and this document differ, the code is correct, and this
document must change.

The web client (Rocket.Chat core) decrypts the messages, builds the index
documents and sends them to the desktop app through the bridge. The desktop
app stores the index on the device. No plaintext goes to the server.

## 1. Bridge contract

### 1.1 Type location

- The shared type is `ISearchIndexBackend` in the core package
  `@rocket.chat/desktop-api` (`packages/desktop-api/src/index.ts`). The
  `IRocketChatDesktop` type already lives there.
- The desktop copy is `src/e2eeSearch/types.ts` (`SearchIndexBackend`). Keep
  the two types the same. A change to either type changes the contract.

### 1.2 Bridge name and detection

- The bridge is `window.RocketChatDesktop.e2eeSearch`. It is optional. A
  desktop app without the feature does not expose it.
- The web client finds the bridge with a presence check
  (`getSearchIndexBackend.ts` in core). Then it calls `open`. The result of
  `open` tells the web client what the index can do.
- `close` came after the first version of the bridge. The web client must
  check that `close` exists before it calls it.
- `open` returns `capabilities` (`recentCursor`, `lifecycleEvents`, `close`)
  when the desktop app has `searchRecentPage`, `onIndexEvent` and `close`. An
  `open` result with no `capabilities` comes from an older desktop app.

### 1.3 Methods

| Method                                          | What it does                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open({ userId, wrapKey? })`                    | Opens the index of one user. Returns `schemaVersion` and, if they apply, `store`, `limitedReason`, `locked` or `unavailable`.                                                                                                                                                                                  |
| `upsert(docs)`                                  | Adds or replaces documents. The same `id` replaces the old document.                                                                                                                                                                                                                                           |
| `remove(ids)`                                   | Removes documents.                                                                                                                                                                                                                                                                                             |
| `removeRoom(rid)`                               | Removes all documents and the state of one room.                                                                                                                                                                                                                                                               |
| `listRooms()`                                   | Returns the rooms that have rows in the index.                                                                                                                                                                                                                                                                 |
| `search(query)`                                 | Returns hits. An empty query text returns the newest documents that match the filters.                                                                                                                                                                                                                         |
| `getRoomState(rid)`, `setRoomState(rid, state)` | Read and write the crawler cursor of one room.                                                                                                                                                                                                                                                                 |
| `stats()`                                       | Returns the count of documents, bytes and rooms.                                                                                                                                                                                                                                                               |
| `wipe(scope?)`                                  | Deletes the index. With a scope and no open index (E2EE locked), it deletes the index of the user that the server confirms.                                                                                                                                                                                    |
| `close()`                                       | Closes the index. The index stays on disk.                                                                                                                                                                                                                                                                     |
| `searchRecentPage(query)`                       | Returns one page of the newest hits that match, newest first, and a `nextCursor` when more hits exist. Give that `nextCursor` as `query.cursor` to get the next page.                                                                                                                                          |
| `onIndexEvent(listener)`                        | Calls the listener with `{ type: 'changed' }` after each write to the index, and with `{ type: 'lost' }` when the index lost content (a clear, a delete, a rebuild or a restart of the worker). On `lost`, index each room again. Call it only after an `open` that returned no `locked` and no `unavailable`. |
| `getSettings(userId)`                           | Returns the local search settings of the user after the server confirms the user. It works also when no index is open or E2EE is locked.                                                                                                                                                                       |
| `onSettingsChange(listener)`                    | Calls the listener when the user changes the settings in the desktop app. Call it after `getSettings` in the same page.                                                                                                                                                                                        |
| `indexRoom(rid)`                                | Adds the room to the indexed rooms ("Index this room") and returns the new settings. It needs a user gesture.                                                                                                                                                                                                  |
| `setRoomNames(rooms)`                           | Gives the main process the encrypted rooms of the user, for the room names in Settings. The main process keeps them in memory only.                                                                                                                                                                            |
| `openSettings()`                                | Opens the local search section of the Settings window. It needs a user gesture.                                                                                                                                                                                                                                |

- `state.limitedSince` (optional, epoch ms): the web client sets it with
  `backfillDone: true` when the backfill stopped at the history depth or the
  message limit, not at the first message of the room. It is the time of the
  oldest indexed message. Settings then shows that older messages are past
  the history limit. The main process rejects a value that is not a finite
  number or that is more than one day in the future.
- `state.limitedBy` (optional): the limit that stopped the backfill, either
  `{ maxAgeMs }` (a finite number of 0 or more) or `{ maxMessages }` (an
  integer of 1 or more). The web client sets it with `limitedSince`, and
  reopens the room at the next start when the user raised that limit. The
  main process rejects any other shape, and `limitedBy` without
  `limitedSince`.
- `state.backfillCount` (optional): the count of messages that the backfill
  indexed up to `backfillCursor`. The web client keeps it, so the message
  limit of a room holds across restarts. The main process rejects a value that
  is not an integer of 0 or more.

### 1.4 Limits

The desktop app checks these limits in `src/e2eeSearch/validate.ts`. The web
client uses the same values (`searchIndexWriter.ts` and `toSearchDoc.ts` in
core).

| Limit                            | Value                                         |
| -------------------------------- | --------------------------------------------- |
| Documents in one `upsert`        | 500                                           |
| Body characters in one `upsert`  | 2 MiB (2,097,152)                             |
| Body characters in one document  | 64 KiB (65,536)                               |
| Length of an id                  | 128                                           |
| Length of a username             | 256                                           |
| Length of the query text         | 1,024                                         |
| Length of a crawler cursor       | 1,024                                         |
| Hits from one `search`           | 100. The app reduces a larger `limit` to 100. |
| Calls in flight from one webview | 32                                            |
| User indexes for one server      | 4                                             |

- The index keeps the NFKC form of the text, and the query uses the same
  form. So `ＯＫ` and `OK` find the same messages. Snippets show the NFKC form
  (`x²` shows as `x2`).
- NFKC of message text runs in the worker process, never in the main process.
  The main process normalizes only the query text, to count its words.
- One NFKC call gets at most 128 characters of a word, or one run of white
  space. Some texts make one long call take seconds, for example a long run of
  combining marks. White space does not.
- A hit in a message over 1 KB gets its snippet from the engine
  (`longSnippet`), not from FTS5. The time of the FTS5 `snippet()` grows with
  the square of the matches in one message.
- Another user can make a message id, a username, a room name or a body of any
  length, and the web client stops the indexing of a room when a call for it
  fails. So one such value never makes a call fail:
  - The app cuts a longer body, username, room name (512) or crawler cursor to
    its limit. It cuts the NFKC form of the body again.
  - `upsert` leaves out a message with an empty or longer id, and writes the
    others. `remove` ignores such an id, because the index never holds it.
  - A reply to a message with such an id is indexed without its `tmid`.
- Search finds a word only at the start of a word. The index splits text into
  words at spaces and punctuation (FTS5 `unicode61`). Vowel signs and other
  marks stay in the word, so Hindi and other Indic text works. Emoji variation
  selectors separate words, so `❤️` and `❤` match. Chinese,
  Japanese and Thai text has no spaces, so a run of such text is one word. A
  search for a word in the middle of it finds nothing (`开会` in
  `我们明天开会`).

### 1.5 Errors

- A call that breaks a limit or has a wrong type rejects with
  `E2EESearchInputError`. Section 1.4 lists the values that do not reject.
- A write that makes the index larger than its caps (bytes, documents or
  rooms, `src/e2eeSearch/engine.ts`) rejects with `E2EESearchQuotaError`.
- An `open` with a wrap key that does not open the index rejects with
  `E2EESearchKeyMismatchError`. The page learns nothing more.
- All other failures reject with the generic message
  `E2EE search call failed`. An error message never has a path, an
  index id or a user id.
- An `open` with no wrap key, for a user that has an E2EE key, returns
  `locked: true`. No index opens, and the app writes nothing. Each later call
  rejects until an `open` with the wrap key.
- An `open` that the OS keychain cannot protect returns `unavailable` with the
  reason (section 1.6). No index opens, the app writes nothing, and it keeps
  no index in memory. Each later call rejects as for an index that is not
  open. The next `open` asks the keychain again.
- The index searches FTS5 operators in the text (`NEAR(`, `OR`, `*`, `"`)
  as plain words. They do not cause an error.

### 1.6 Schema version and encryption at rest

- `schemaVersion` is `7` (`src/e2eeSearch/schema.ts`).
- An `open` of an index made with another schema version deletes the old
  index and makes a new, empty one. The log entry `index opened` then has
  `indexLost: true`, and each room indexes its history again.
- An index is always encrypted on disk. The OS keychain protects its key.
- The app never keeps an index that is not encrypted on disk. When the OS
  keychain cannot protect the key, `open` returns `unavailable`, and no index
  opens. The reasons are:

  | Reason               | Cause                                                                                                       |
  | -------------------- | ----------------------------------------------------------------------------------------------------------- |
  | `no-encryption`      | The system cannot encrypt files for the app.                                                                |
  | `basic-text-backend` | On Linux, no system keyring is available (section 4).                                                       |
  | `hard-coded-wrap`    | On Linux, the keychain wrapped the key with a fixed password, for example after a cancelled keyring prompt. |
  | `keychain-timeout`   | The keychain did not answer in 10 seconds, for example while it waits for the user.                         |

- Nothing remembers `unavailable`. When the user fixes the keyring and
  reloads the workspace, the next `open` asks the keychain again and opens the
  index.
- The app logs one warning with the reason for each refused `open`.
- Settings > Local search shows the reason and the fix for the server.
- `limitedReason: 'native-module-unavailable'` means that the native SQLite
  module did not load. The index then uses the snapshot store, which is also
  encrypted on disk.
- A development build can simulate a missing keychain:
  `ROCKETCHAT_E2EE_SEARCH_NO_KEYCHAIN=true yarn start`. Each `open` then
  returns `unavailable: 'no-encryption'`. A production build does not contain
  this switch.

### 1.7 Contract tests

- Each desktop rule above has a main-process spec in `src/e2eeSearch/main/`.
- The core has a contract suite that does not depend on a backend
  (`apps/meteor/tests/mocks/client/searchIndexBackendContract.ts`). It
  takes the test runner as an argument, so Jest and Playwright can run it.
- The in-memory fake backend of the core runs the suite
  (`fakeSearchIndexBackend.spec.ts`, 20 cases). The browser backend must run
  the same suite when it ships.
- The desktop index does not run the core suite, because the two repositories
  do not share test code. The desktop specs cover the same rules.

## 2. Server identification

- The page never sends a server URL. The main process finds the server from
  the IPC sender (`resolveServerUrl` in `src/e2eeSearch/setup.ts`):
  1. The sender must be a webview.
  2. The sender frame must be the main frame of that webview.
  3. The webview must belong to a known server.
  4. The main frame must show a page of the origin of that server.
- If one of these checks fails, the call rejects with
  `E2EE search is available only to server webviews`.
- One server can never read or write the index of another server. Each
  server and user has a different folder (section 3).

### 2.1 Session lifetime

- An index session belongs to one document of one webview
  (`src/e2eeSearch/ipc.ts`).
- A navigation (`did-navigate`) or a reload ends the session. The new page
  must call `open` again before other calls.
- The end of the webview ends the session.
- A logout on the server ends the session, also when no navigation occurs.
- The first user id that a document opens is bound to that document. A
  script on the page cannot change the document to the index of another
  user. A new document can bind again.
- The web client can log another user in on the same page, with no
  navigation. An `open` or a `wipe` for that user then moves the binding to
  that user, but only after the server confirms that user. The session of
  the old user ends, and its index closes.
- A server answer for a user can arrive after the binding moved to another
  user. The main process then refuses that `open` or `wipe`. It also drops
  the answer of a call that the old session started.
- The main process asks the server to confirm the user id on the login
  session of the webview before it opens the index.

### 2.2 Browser backend

- The browser has no main process. The origin of the page selects the
  storage (OPFS), so the browser itself keeps each server apart.
- The page also loses its in-memory index when it reloads. Thus the same
  rule applies: the web client calls `open` after each page load.

## 3. Folder layout

- The index root is `<userData>/e2ee-search/`.
- Each server has a folder named with the SHA-256 hex of the server URL.
- Each user has a folder in the server folder, named with the SHA-256 hex of
  the user id (`userDirName` in `src/e2eeSearch/lifecycle.ts`).

```text
<userData>/e2ee-search/
  <sha256(serverUrl)>/
    <sha256(userId)>/
      key.bin            index key, sealed by the OS keychain and the wrap key
      index.db           page-encrypted SQLite index (default store)
      index.bin          AES-256-GCM snapshot (snapshot store)
      owner-key.sha256   fingerprint of the E2EE public key that owns the index
```

- The default store is `index.db`. The snapshot store (`index.bin`) is the
  fallback when the native SQLite module is not available.
- User ids are case-sensitive. The default disks of macOS (APFS) and Windows
  (NTFS) are not. With raw ids, the users `ABC` and `abc` shared one folder.
  A hash gives each user a different folder. A hash is also never a Windows
  device name such as `CON`.

### 3.1 Folders with a raw user id

- Development builds before the hash change named the user folder with the
  raw user id. No release created these folders.
- Decision: no migration. The app does not read or delete these folders.
- Each such folder counts toward the limit of 4 user indexes for its server.
  "Clear local search index" in Settings, or the removal of the server,
  deletes it.

## 4. Linux: the system keyring

This section is for administrators and users on Linux.

The app keeps the key of the search index in the system keyring. Electron
selects the keyring backend when the app starts:

| Backend                           | When Electron selects it                                                                                                            |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `gnome_libsecret`                 | The desktop is X-Cinnamon, Deepin, GNOME, Pantheon, XFCE, UKUI or unity, or the app starts with `--password-store=gnome-libsecret`. |
| `kwallet`, `kwallet5`, `kwallet6` | The desktop is KDE, or the app starts with the matching `--password-store` value.                                                   |
| `basic_text`                      | No desktop variable names a known desktop, or the app starts with `--password-store=basic`.                                         |

`basic_text` encrypts with a fixed password, so anyone can decrypt it. Thus
the app refuses `basic_text`, and local search is off on that computer.

To find the desktop, Electron reads `XDG_CURRENT_DESKTOP` first, then
`DESKTOP_SESSION`, then older variables such as `GNOME_DESKTOP_SESSION_ID`
and `KDE_FULL_SESSION`. Source: `GetDesktopEnvironment` in
[Chromium `base/nix/xdg_util.cc`](https://github.com/chromium/chromium/blob/main/base/nix/xdg_util.cc).
Thus an i3 session that was started from a GNOME login can still select
`gnome_libsecret`. A test run saw this: with `XDG_CURRENT_DESKTOP=i3`, the
GNOME login still set `GNOME_DESKTOP_SESSION_ID`, and the index opened.
That this variable was the cause is inferred.

### 4.1 Ubuntu with GNOME

- The login keyring normally exists and unlocks when you log in.
- Local search works with no more steps.

### 4.2 No default keyring

- When no default keyring exists, the system can show the prompt "Choose
  password for new keyring".
- Choose a password in the prompt.
- Then reload the workspace.
- If you cancel the prompt, local search stays off. Reload the workspace to
  try again.
- The prompt stays open after the app stops waiting (10 seconds). You can
  answer it later. Then reload the workspace: right-click the workspace in
  the sidebar, or its tab, and click Reload. A restart of the app is not
  necessary.

### 4.3 Automatic login

- With automatic login, the keyring stays locked until you unlock it.
- Unlock the keyring when the system asks.
- Then reload the workspace.

### 4.4 A desktop that the app does not recognize

i3 and sway are examples. On such a desktop, Electron selects `basic_text`.

1. Install gnome-keyring and libsecret.
2. Start the secret service of gnome-keyring in your session:
   - If no gnome-keyring daemon runs, start one with
     `gnome-keyring-daemon --daemonize --components=secrets`. Set the
     environment variables that it prints in your session.
   - If PAM started the daemon with `--login`, complete its start with
     `gnome-keyring-daemon --start --components=secrets`.
3. Start the app with `--password-store=gnome-libsecret`.

Source: the
[gnome-keyring-daemon(1) manual page](https://manpages.ubuntu.com/manpages/noble/man1/gnome-keyring-daemon.1.html).

### 4.5 KDE with KWallet

- On KDE, Electron selects the KWallet backend from the desktop session:
  `kwallet` for a `kde4` session, `kwallet5` for `kde5` and `kwallet6` for
  `kde6`.
- Enable KWallet and unlock the wallet.
- If the app does not select KWallet, start it with the matching
  `--password-store` value: `kwallet`, `kwallet5` or `kwallet6`.

Source: the
[Electron safeStorage documentation](https://www.electronjs.org/docs/latest/api/safe-storage).

### 4.6 Snap and Flatpak

A snap and a Flatpak can reach the system keyring only with a permission.
The packages that this repository builds ask for it.

- Snap: the snap asks for the `password-manager-service` interface. The
  Snap Store does not connect this interface automatically. After you install
  the snap, connect it:

  ```sh
  sudo snap connect rocketchat-desktop:password-manager-service
  ```

  Then restart the app.

  Without this connection, Settings > Local search shows a warning that
  tells you to run this command.

  Sources: the
  [snapd interface definition](https://github.com/canonical/snapd/blob/master/interfaces/builtin/password_manager_service.go)
  (`deny-auto-connection: true`, Secret Service and KWallet D-Bus rules) and
  the snap name, which electron-builder takes from `executableName` in
  `electron-builder.json`.

- Flatpak: the Flatpak asks for `--talk-name=org.freedesktop.secrets`.
  Flatpak filters D-Bus access by default, and `org.freedesktop.secrets` is
  the bus name of the Secret Service. Sources:
  [Flatpak sandbox permissions](https://docs.flatpak.org/en/latest/sandbox-permissions.html)
  and the
  [Flathub linter](https://docs.flathub.org/docs/for-app-authors/linter)
  (rule `finish-args-incorrect-secret-service-talk-name`).

### 4.7 Confirm that it works

1. Open the workspace, so that it opens the index.
2. Open Settings > Local search.
3. Make sure that the server shows "Encrypted on disk" and no warning.
