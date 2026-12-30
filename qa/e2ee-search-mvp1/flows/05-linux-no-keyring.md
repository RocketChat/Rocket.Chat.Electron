---
id: E2EESEARCH-QA-005
title: Without a system keyring on Linux, encrypted message search is off and Settings explains why
platforms: [linux]
priority: smoke
qase:
  suite: E2EE local search
  priority: high
  severity: critical
  status: actual
  automation: manual
  qase_id: null
requires: [e2eesearch_qa_001_passed, linux_gnome_automatic_login]
test_links: []
expected_result: While the keyring stays locked, no index opens and Settings shows the keyring warning. After the user unlocks the keyring and reloads the workspace, the index opens and search finds encrypted messages again.
---

# Without A System Keyring On Linux, Local Search Is Off

## Review Basis

- Comparison range: the encrypted message search on `dev`, with the web client of server 9.2.0.
- Changed surface: The key store of the index (`src/e2eeSearch/keyStore.ts`),
  the `unavailable` result of the bridge `open`, and the warning in the
  `Search index on this device` part of `App settings` > `Encrypted message search`.
- User-visible risk: The app keeps decrypted message text in an index that
  the system keyring does not protect. Or encrypted message search stays off after the
  user unlocks the keyring.
- Hypothesis: While the keyring does not answer, the app opens no index and
  Settings shows why. After the user unlocks the keyring and reloads the
  workspace, the index opens with no restart of the app.
- Smallest useful proof: Local repro on Ubuntu 24.04 with GNOME and automatic
  login, so the login keyring stays locked after a restart of the computer.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | On the Linux computer where flow E2EESEARCH-QA-001 passed, start Rocket.Chat and press Ctrl+, to open `App settings`. Click `Encrypted message search` in the left list. Make sure that `Indexed rooms` lists the room from flow 001. If flows 002 or 003 removed it, select it in the `Select an encrypted room` picker below `Indexed rooms` and click `Index room`. Quit Rocket.Chat. Open the GNOME `Settings` app from the app grid. Search for `Users` in its search field and open `Users`. Write down whether `Automatic Login` is on, then turn it on. Restart the computer. Do not unlock the keyring. | Room from flow 001. Ubuntu 24.04 with GNOME, automatic login on | The room list has the room from flow 001. The desktop opens with no password. The login keyring is still locked. | Check the room list, then restart and log in automatically. |
| 2 | Start Rocket.Chat. Open the workspace and the room that flow 001 indexed. Unlock E2EE if the app asks. If the system shows a prompt to unlock the keyring, leave it open and do not answer. Wait 15 seconds. | Room from flow 001 | The workspace opens. The keyring prompt can stay on the screen. | Start the app and wait 15 seconds. |
| 3 | Open the Search messages panel: at the right end of the room header, click the magnifier icon. Type the word that flow 001 found. | Word from flow 001 | No encrypted message shows as a result. | Search and record the result count. |
| 4 | Press Ctrl+,. In the left list of the `App settings` window, click `Encrypted message search`. Scroll down to `Search index on this device`. |  | Below the workspace URL, a warning reads `The system keyring did not answer in time, so encrypted message search is off for now. Unlock the keyring, or create it when the system asks, then reload the workspace.` | Capture the Settings window. |
| 5 | In the main window menu bar, click `Help`, then `Open Log Viewer`. Find the newest line that has the text `keychain cannot protect`. |  | One warning line reads `keychain cannot protect the index key, no index opened` with the reason `keychain-timeout`. The line has no message text, key or user id. | Capture the log line. |
| 6 | Answer the keyring prompt. If it asks to unlock, type the login password. If it asks to choose a password for a new keyring (`Choose password for new keyring`, two fields), type a new password in both fields and click `Continue`. If no prompt is open, open the `Passwords and Keys` app and unlock the `Login` keyring. | Login password, or a new keyring password | The keyring unlocks, or the new keyring exists and is unlocked. | Answer the keyring prompt. |
| 7 | Go back to the main window. Right-click the workspace in the sidebar, or its tab, and click `Reload`. Unlock E2EE if the app asks. Do not quit the app. |  | The workspace reloads. | Reload the workspace from its context menu. |
| 8 | Open the Search messages panel again and search for the same word. | Word from flow 001 | The encrypted message shows as a result, with the word highlighted. | Search and count the highlighted results. |
| 9 | In `App settings` > `Encrypted message search`, look at `Search index on this device`. |  | The workspace row shows a message count above 0 and `Encrypted on disk`. No keyring warning shows. | Capture the Settings window. |
| 10 | In the GNOME `Settings` app, open `Users` and set `Automatic Login` back to the state that you wrote down in step 1. | State from step 1 | `Automatic Login` has its state from before the flow. | Restore Automatic Login. |

## Notes

- In the Linux test run of 2026-12-08, `View` > `Reload` and Ctrl+R did not
  reload the workspace, and the cause is not known. Step 7 therefore uses the
  context menu of the workspace. Check `View` > `Reload` as a separate item
  until its cause is known.

## Evidence

- Screenshot of the `Search index on this device` warning after step 4.
- The log line of step 5.
- Screenshot of the search result after step 8.
- Screenshot of `Search index on this device` after step 9.

## Failure Signals

- An encrypted message shows as a result in step 3.
- Step 4 shows no warning, or a message count for the workspace.
- The log line of step 5 has message text, a key or a user id.
- After step 7, search still finds no encrypted message, or Settings still
  shows the warning. Only a restart of the app makes encrypted message search work.
- The app asks to index the room again after step 7.
