# Build and packaging

How the app builds, where dependency patches go, and the packaging rules that
CI and the stores enforce. For the release flow itself, read
[release-process.md](release-process.md).

## Build

- Run `yarn` commands from the repository root. Do not run `yarn build` inside
  a workspace directory, because it writes an incorrect output structure. Use
  `yarn workspaces:build` to build all workspaces. In Claude Code
  sessions, the `guard-workspace-build.sh` hook denies a build inside a
  workspace directory.
- After you build `desktop-release-action`, delete the nested dist with
  `rm -rf workspaces/desktop-release-action/dist/dist`. The action needs only
  `workspaces/desktop-release-action/dist/index.js`. In Claude Code
  sessions, the `clean-action-dist.sh` hook deletes it.
- The dev and snapshot code paths of `desktop-release-action`
  (`releaseDevelopment` / `releaseSnapshot`) are dead on purpose. Do not
  rebuild its `dist/` bundle only to delete them.
- `app/` mirrors `src/public` through the `syncPublicAssets()` rollup plugin.
  A build purges from `app/` each file that you delete from `src/public`. The
  `yarn start` watcher rebuilds and relaunches the app when a `src/public`
  asset changes.
- `yarn build-assets` re-encodes every PNG and ICO that it touches, also when
  the source did not change. Commit only the assets whose SVG or component
  changed, and `git checkout --` the rest. Otherwise byte noise floods the
  diff.

## Dependency patches

The repository uses two patch systems. Put each patch in the system that
already owns its package:

- Yarn patch protocol: `.yarn/patches/`, configured in `package.json`. Today
  it patches `@ewsjs/xhr`, `app-builder-lib` (the macOS keychain fix from
  #3499) and `better-sqlite3-multiple-ciphers`. The last patch deletes
  `binding.gyp`, so that `yarn install` and `@electron/rebuild` do not run
  node-gyp, which needs Visual Studio on Windows. The app loads the Node-API
  prebuild that the package ships for each platform. When you bump the
  package, make the patch again with `yarn patch`.
- `patch-package`: `patches/`. Today it patches
  `@kayahr/jest-electron-runner`.

Never add an `@ewsjs/xhr` patch to `patches/`. That causes CI conflicts.

## Packaging

- Windows release builds must include all three architectures: `x64`,
  `ia32` and `arm64`.
- Pull request builds (the `build-artifacts` label) are smaller, so that
  testers get them sooner. Windows builds only an `x64` NSIS installer.
  macOS builds only an Apple silicon (`arm64`) dmg and zip. This applies only
  to the installers of a pull request: `yarn build-mac` and the release builds
  stay universal.
- Do not update an older pull request build on an Intel Mac. The newer build
  does not start there. Install a release build instead.
- Code signing uses Google Cloud KMS in two phases. This prevents MSI build
  failures from KMS CNG provider conflicts.

  1. Build the packages without signing (empty env vars).
  2. Sign the built packages with `jsign` and Google Cloud KMS.

  To rotate the credentials, read
  [RENEW_CI_CREDENTIALS.md](RENEW_CI_CREDENTIALS.md).

- After you change `build/msiProjectCreated.js`, install and remove the MSI on
  Windows. Read the registry after each step. The spec checks only the text of
  the scripts. The scripts use `On Error Resume Next`, so a step that fails
  gives no error. For example, `RegDelete` does not delete a key that has
  subkeys, and the keys of a removed app stayed in the registry.
- `electron-builder.json`'s `mac.bundleVersion` (macOS `CFBundleVersion`) is
  independent from the `version` in `package.json`. Bump it on every release
  that ships to the App Store or gets notarized. Apple requires each
  submission's `CFBundleVersion` to be higher than the last one.
  - Format: `YYMM` plus a two-digit build counter that resets to `00` each
    month. Example: the first build shipped in November 2026 is `261100`, and
    the second build in the same month is `261101`. The one-digit counter
    stopped in October 2026, when one month needed more than ten builds.
  - The new value must be higher than the value on `dev`, on `master` and on
    every `release/X.Y.x` branch. Apple compares the values as integers.
  - `yarn release:tag` enforces this rule. It reads the committed value at
    HEAD. It refuses a value that is not higher than the largest value at the
    latest tag of each channel. Commit the bump before you run the script.
    `--force` overrides the check.
  - Before you increment it, read the current value and the date of its last
    bump (`git log -p --follow -- electron-builder.json`). Do not guess.

## White-label names

The packaging hooks read each product name from electron-builder. They keep
no name of their own, so a build with another name needs no change to the
hooks.

- `appInfo.productFilename` gives the `.app` and `.exe` file names in
  `build/afterPack.js` and the `.app` path in `build/notarize.js`. It comes
  from `productName` in `package.json`.
- `executableName` in the `linux` section of `electron-builder.json` gives the
  Linux binary and its wrapper in `build/afterPack.js`.
- `appInfo.sanitizedProductName` gives the `/opt/<name>` folder in
  `build/linux/postinst.sh`. The `deb` section sets `afterInstall`, so
  electron-builder fills the `${sanitizedProductName}` macro in that script.
  Write only macros that electron-builder defines. An unknown `${name}` stops
  the build, and a `$name` or `${NAME_WITH_UNDERSCORE}` passes through.
- `appInfo.id` (`appId`) gives the bundle ID in `build/notarize.js`. That hook
  runs only with `FORCE_NOTARIZE=true`, and it always uses our Apple team. In a
  brand build, it uses the team in `APPLE_TEAM_ID`, then `appleTeamId` of the
  brand.
- `build/windowsNames.js` derives the Windows ProgID prefix from
  `productFilename`, with the dots and spaces removed. `afterPack.js` renders
  `RocketChatDefaultAppAssociations.xml` with that prefix and `productName`.
  The prefix also starts the name of the packed file.
- `build/findOurName.js` lists the packed files that show our name. In a brand
  build, `afterPack.js` stops when it finds one.

A brand build reads its values from a `branding/` folder. For the folder and
the steps, read [white-label.md](white-label.md). `build/brand.js` is the only
file that knows the format of the folder. Never commit a `branding/` folder to
this repository.
