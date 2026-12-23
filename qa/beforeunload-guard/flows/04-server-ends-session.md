---
id: BUG-QA-004
title: The app clears storage and reloads when the server ends the session, with a cancelling page script
platforms: [windows, macos, linux]
priority: smoke
qase:
  suite: Beforeunload guard
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, signed_in_workspace, cancelling_custom_scripts, second_signed_in_client]
test_links: []
expected_result: When the server ends the desktop session, the desktop app clears the workspace storage, reloads and shows the login page.
---

# Server Ends The Session With A Cancelling Handler

## Review Basis

- Comparison range: `dev` (`fb1638d9a`) to `fix/deeplink-ignore-beforeunload`
  (`a1168c9eb`). Merged to `dev` in #3668 (`c460eca95`).
- Changed surface: Main process. `handleUserLoggedOutDataClearing`
  (`src/servers/cache.ts`) calls `reloadAfterStorageWipe()`, which now uses a
  plain `reloadIgnoringCache()` and relies on the global listener.
- User-visible risk: The test user logs out on another device, or the session
  expires. The desktop app clears the storage but keeps a broken signed-in
  page on screen.
- Hypothesis: With a cancelling handler, the reload after the wipe loads the
  login page.
- Smallest useful proof: OS-level repro with a real server logout.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Make sure that both Custom Scripts have the script from the pack README and the desktop app shows the workspace signed in. Click once on an empty area of the workspace page. | Signed-in test user. | Nothing changes. | Mark the document with `userGesture: true`. |
| 2 | Sign in as the admin in a browser and open **Administration** > **Users**. Click the test user. In the user panel, open the kebab menu (three vertical dots) at the top right. Click **Logout from other logged in locations**. Alternative: call `POST /api/v1/logout` with the token of the desktop session. | Admin account. | The server ends the test user's sessions. | Call `POST /api/v1/logout` with the webview's `Meteor.loginToken`. |
| 3 | Look at the desktop app window. | None. | Within a few seconds the workspace reloads and shows the login page. | Wait for a new document and the login page. |

## Evidence

- Screenshot of the login page after step 3.
- The `Ignored a beforeunload handler` line in `main.log`.

## Failure Signals

- The desktop app keeps the signed-in page on screen after the logout.
- The page shows errors or an empty sidebar and does not reload.
