# Post-Mortem: pull request installer builds from 15 to 7 minutes (PR #3734, PR #3735)

## Objective

Make the installer build of a pull request (the `build-artifacts` label)
faster, so that testers get a build of a fix sooner. Keep the links to the
newest installers easy to find.

## Impact

- Testers get Windows and macOS pull request installers in about half the
  time. Run 48536455836 took 15m 0s on Windows and 14m 20s on macOS. Run
  48587879609, with the change, took 7m 21s and 9m 44s.
- Pull request installers are now x64 only on Windows and Apple silicon only
  on macOS. Release builds keep all architectures.
- The links at the top of a pull request description now follow each new
  build, so they always name installers that exist.

## Timeline

### Diagnosis: where the time went

The job and step times of run 48536455836 came from
`gh run view <run> --json jobs`:

| Job     | Install deps | Package | Cache save after the job | Whole job |
| ------- | ------------ | ------- | ------------------------ | --------- |
| macOS   | 123 s        | 604 s   | 61 s                     | 14m 20s   |
| Windows | 113 s        | 494 s   | 144 s                    | 15m 0s    |
| Linux   | 60 s         | 169 s   | none                     | 4m 56s    |

The package logs showed what the package steps did:

- **macOS** packaged an x64 app and an arm64 app (67 s each, with the
  Electron download). It merged them into a universal app (40 s). Then it
  signed the app (2m 14s) and notarized it (about 2 minutes). The dmg and zip took about
  2.5 minutes.
- **Windows** packaged three architectures (about 90 s each). Then it built
  a combined installer for all three (2m 41s) and one installer for each
  architecture (about 8 s each).

Each job logged `Cache not found` for the dependency cache and for the
Electron cache. There were three causes:

1. **`dev` had no dependency cache.** A pull request run can restore a cache
   that its own ref saved, or a cache that its base branch saved. It cannot
   restore a cache that another pull request saved. No workflow ran on a
   push to `dev`, so the first build of each pull request started with no
   cache. It installed every package, and then it saved a new cache of 0.6
   to 1.2 GB.
2. **The repository was over the cache limit.** `gh cache list` showed 18
   caches with a total of 11.17 GB, against the 10 GB limit. Each pull
   request saved its own copies, so GitHub evicted entries continuously.
3. **The Electron cache key followed `yarn.lock`, and its paths missed
   macOS.** The key changed with each dependency change. On macOS, Electron
   and electron-builder keep their downloads in `~/Library/Caches/electron`
   and `~/Library/Caches/electron-builder`. The path list had only the Linux
   and Windows folders, so the macOS cache was empty.

### Attempt 1: one architecture for each platform (succeeded)

**What was done:** the Windows step builds `--x64 --win nsis`, and the macOS
step builds `--mac dmg zip --arm64`. The testers of pull request builds use
x64 Windows and Apple silicon Macs. `build-release.yml` does not change.

**Result:** run 48587879609 on PR #3734:

| Job     | Package step  | Whole job        |
| ------- | ------------- | ---------------- |
| Windows | 494 s → 145 s | 15m 0s → 7m 21s  |
| macOS   | 604 s → 344 s | 14m 20s → 9m 44s |
| Linux   | 169 s → 143 s | 4m 56s → 4m 12s  |

The install step still missed the cache in this run: 94 s on Windows and
107 s on macOS. The `dev` cache exists only after the merge.

### Attempt 2: a dependency cache on `dev` (in review, not measured yet)

**What was done:**

- A new workflow, `warm-dependency-cache.yml`, runs on each push to `dev`
  for the four runners that the pull request workflows use. When the cache
  is already there, it only restores it.
- The cache steps of `validate-pr.yml` and `pull-request-build.yml` get
  `restore-keys`, so a pull request that changes `yarn.lock` starts from the
  `dev` cache.
- The Electron cache key is the hash of `node_modules/electron/package.json`
  and `electron-builder.json`, so it changes only with Electron. Its path
  list now includes the macOS folders.

**Expected result:** the install step and the save after the job become
short on a cache hit. The first pull request build after PR #3734 merges
measures this.

### Attempt 3: installer links at the top of the description (in review)

**What was done:** each build rewrites a section at the top of the
description from the installer comments of all systems. The section sits
between two hidden markers, and the rest of the description does not change.
Two builds that end at the same time can race on the description. So a last
job runs after all builds and writes the section again. Only comments
from `github-actions[bot]` feed the section.

**Why:** each upload deletes the files of builds older than the one before
it. A link that a person copies into the description then names a deleted
file after two more builds, and the download host returns
`403 Access denied`. The installer comments always have the newest links,
but on a long pull request they move into the folded middle of the timeline.

**Note:** a pull request runs the workflow file of its own branch. The
change is also on PR #3700, so that its description updates before
PR #3735 merges.

### Side finding: two runs for one new pull request

`gh pr create --label build-artifacts` sends an `opened` event and a
`labeled` event. Both start the installer workflow. The workflow's
concurrency group cancels the first run, so the cancelled run is expected
and needs no action.

## Lessons Learned

### 1. Measure the steps before you choose a fix

The step table showed two separate costs: packaging of unused
architectures, and cache misses on every job. Each needed a different fix.
`gh run view <run> --json jobs` gives the start and end time of each step,
and the package log gives the time of each electron-builder stage.

### 2. A pull request cache needs a cache on the base branch

GitHub Actions lets a pull request restore only its own caches and the
caches of its base branch. If no workflow runs on a push to the base branch,
each new pull request starts with no cache and saves a new one. That fills
the 10 GB limit and evicts the caches that other pull requests need. Keep a
cache on `dev`. Keep the path list and key identical in each workflow that
shares it, because the path list is part of the cache version.

### 3. Check the cache paths on each runner system

A tool can keep its cache in a different folder on each system. On macOS,
Electron and electron-builder use `~/Library/Caches`, not `~/.cache`. A
cache step with the wrong path restores and saves an empty folder with no
error. Check `Cache restored` and the size of the saved entry in the log.

### 4. Build what the testers of a pull request use

Release builds need every architecture. Pull request builds need only the
architectures that testers run. On Windows, two extra architectures and the
combined installer took more than half of the package step.

## What this does NOT fix

- Signing (97 s) and notarization (89 s) on macOS still take about 3
  minutes of the 344 s package step in run 48587879609. They stay, because a tester needs a signed and notarized
  build to open the dmg without a Gatekeeper warning.
- The dependency cache still holds `node_modules` and `.yarn/cache`
  together. Without `.yarn/cache`, Yarn downloads every package archive
  again, also when `node_modules` comes from the cache.
- A Windows arm64 or ia32 tester, or an Intel Mac tester, cannot use a pull
  request build. That tester needs an alpha or release build.
