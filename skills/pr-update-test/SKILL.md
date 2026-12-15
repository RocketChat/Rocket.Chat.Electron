---
name: pr-update-test
description: Test that an installed pull request build of Rocket.Chat Desktop updates itself to a later build of the same PR. It reads each platform's PR update feed and checks that the installed app reads that feed. Then it gets a new build into the feed, starts the update and checks the result. Use it for "do PR testers get the update", "test the PR auto-update" or "is the new build in the feed". Use it also before you tell testers that a fix reached them.
---

# PR build update test

PR builds have their own version, `<version>-pr.<N>.<run>`. The build
workflow uploads each build and a generic update feed under `pr-<N>/` in the
build bucket. An installed PR build then updates from later builds of the
same PR.

This needs a `pull-request-build.yml` that writes the generic feed config.
Only the macOS build step writes it. Windows and Linux PR installs do not
update by themselves: their testers download the new installer from the PR
comment.

## 1. Read the feed

```sh
node skills/pr-update-test/scripts/pr-feed-status.mjs <pr-number>
```

The script prints the version that each platform's feed offers and the latest
PR build run. The last part of a feed version is the run number. When the
feed version is lower than the latest successful run, the upload did not
finish. Read the run's upload step.

## 2. Check the installed app

1. Read `/Applications/Rocket.Chat.app/Contents/Resources/app-update.yml`.
2. If it says `provider: github`, the install is older than the feed. It never
   sees PR builds. Install one feed build by hand from the PR comment, then
   continue.
3. If it says `provider: generic` with a `pr-<N>/` URL, the install reads the
   feed.

## 3. Get a new build into the feed

1. Push a commit, or delete the `build-artifacts` label and add it again. A
   new push cancels the older PR build run.
2. Wait until the run ends. Watch it in the background, for example
   `gh pr checks <N> --watch`.
3. Run step 1 again until the macOS feed shows the new run number.

## 4. Trigger the update

- **With the GUI**: select Check for Updates, then download, then Restart to
  update. A relaunch alone did not start a check within 75 s.
- **Without the GUI**:
  1. Quit the app by PID with SIGTERM.
  2. Run `open -a /Applications/Rocket.Chat.app --args --remote-debugging-port=<port>`.
  3. In the root window page (`index.html`), evaluate
     `require('electron').ipcRenderer.invoke('redux/action-dispatched', { type: 'updates/check-for-updates-requested' })`.
  4. Do the same with `{ type: 'updates/download-requested' }`.
  5. Click the "Restart to update" button in the DOM.
  The relaunched app has no debug port.

## 5. Check the result

1. Read the version:
   `defaults read /Applications/Rocket.Chat.app/Contents/Info.plist CFBundleShortVersionString`.
   It must equal the feed version.
2. Check the signature: `codesign --verify --deep --strict /Applications/Rocket.Chat.app`
   and `spctl -a -vv /Applications/Rocket.Chat.app`.
3. Check the owner: `stat -f %Su /Applications/Rocket.Chat.app`. It must be
   your user, not `root`.

## Pitfalls

- A test copy of the app shares `~/Library/Caches/rocketchat-updater` with the
  real app. After the test, delete the test `update.zip` and `pending/`.
- After a Squirrel install, a test copy outside `/Applications` can be
  root-owned. Its cleanup needs `sudo`.
- You cannot check the relaunch while the real app with the same bundle ID
  runs.
- Clicking the Update label only toggles a panel. The panel does not open in
  an unfocused window.
- The bucket answers 403 for a missing file. A 403 can mean a wrong path, not
  missing access.
