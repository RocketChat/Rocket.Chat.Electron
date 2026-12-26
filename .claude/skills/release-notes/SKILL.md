---
name: release-notes
description: Write the GitHub release notes of a Rocket.Chat Desktop version in the house format (Improvements, Security hardening, Fixes, Internal, Also included), one plain sentence per change, and check that no pull request is missing. Use when asked for release notes, a release description or a changelog for a version or tag range, and in Phase 1 of ship-release.
---

# Release notes

The 4.20.0 notes are the reference for this format. Users and administrators
read these notes, so each line says what they get, not how the code does it.

## 1. Set the range

Use the version and the range that the user gives. Otherwise set `FROM` from
the release type:

| Release        | `FROM`                                                                                                                |
| -------------- | --------------------------------------------------------------------------------------------------------------------- |
| Stable `X.Y.0` | The first release of the previous minor, `X.(Y-1).0`. Not its last patch or an alpha                                  |
| Major `X.0.0`  | The first release of the last minor before it, for example `4.20.0` for `5.0.0`                                       |
| Patch `X.Y.Z`  | The previous stable tag on the same line                                                                              |
| Alpha or beta  | The previous prerelease of the same version. For the first one, the latest stable tag that is lower than this version |

Compare versions, not dates: a stable tag can be newer than an old prerelease.
If no row fits, ask the user for the range.

`TO` is the release tag, or the branch tip (`origin/dev` or
`origin/release/X.Y.x`) before the tag exists.

```sh
git fetch origin --tags
git log --format=%s --no-merges <FROM>..<TO>
```

## 2. Find what already shipped (stable `X.Y.0` or `X.0.0`, and the first prerelease)

Read the published notes of each patch of the previous minor. The git history
does not show this reliably, because a patch can carry its fixes inside the
version bump commit.

```sh
gh release view <patch> --json body -q .body
```

A user-facing pull request from those notes goes in "Also included", not in the
groups above it. First check that `TO` contains it: its number must be in the
output of `git log --format=%B <FROM>..<TO>`. A patch can be newer than an old
prerelease.

## 3. Read each pull request

A commit title is not enough to write for a user. Read
`gh pr view <N> --json title,body,files`. Read the diff when the description
does not say what the user sees.

Put each change in one group, by its effect and not by its commit prefix:

| Group                 | What goes in it                                                          |
| --------------------- | ------------------------------------------------------------------------ |
| ✨ Improvements       | New or changed behavior, settings, and Electron or design system updates |
| 🔒 Security hardening | Tighter limits on credentials, permissions, links, windows or files      |
| 🐛 Fixes              | Something that now works as the user expects                             |
| 🔧 Internal           | Builds, CI, tests, documentation and tooling                             |

- White-label builds: when `git diff <FROM>..<TO> -- build/brand.js` changes
  `REQUIRED`, `OPTIONS` or `MIGRATIONS`, add one line to Improvements. Name the
  key and say "run `yarn brand:check`".
- A change that users can see is never Internal.
- A pull request with several visible changes gets one line for each, in the
  matching group, with the same number.
- Put the change that affects the most users first in each group.

## 4. Write the notes

```markdown
# X.Y.Z

## ✨ Improvements

- **Update checks**: the app looks for updates every 24 hours while it runs. It stops a stalled check after 45 seconds (#3677).

## 🔒 Security hardening

- The PDF viewer opens only web links in the browser (#3730).

## 🐛 Fixes

- Your status returns to online after the computer wakes up or is unlocked (#3737).

## 🔧 Internal

- The build uses Ubuntu 24.04 for the Linux release packages (#3654).
- Contributor documentation, tests and tooling (#3636, #3638, #3659).

## Also included

These changes shipped earlier in the 4.19.1 to 4.19.5 patch releases:

- Click-to-call cleans copied phone numbers (#3662).
```

- Leave out a group that has no entries. Keep the order above.
- Write one or two short sentences for each line, in the present tense. End
  with the pull request numbers and a period.
- Start each Improvements line with a bold name of the feature.
- Say what works now. Do not write "was broken" or "regression". Describe a
  fix that covers only part of a problem as hardening.
- When a default changes, say the new default and how to change it back.
- For a security change, say what the app now does. Do not describe how to
  attack an older version.
- Use the exact interface names, in bold for a menu path
  (**View > Right-click menu**).
- Put maintenance work in one Internal line with all its numbers.
- Use only numbers and versions that you read in the source.
- The notes are public. Leave out Jira keys, customer names, internal
  workspaces and pull request authors.

## 5. Check the coverage

Save the notes to a temporary file outside the repository, then compare the
pull request numbers:

```sh
notes=<file>
git log --format=%s --no-merges <FROM>..<TO> | grep -oE '\(#[0-9]+\)$' | grep -oE '#[0-9]+' | sort -u > "$notes.range"
grep -oE '#[0-9]+' "$notes" | sort -u > "$notes.used"
echo "Not in the notes:"; comm -23 "$notes.range" "$notes.used"
echo "Not in the range:"; comm -13 "$notes.range" "$notes.used"
echo "No number:"; git log --format='%h %s' --no-merges <FROM>..<TO> | grep -vE '\(#[0-9]+\)$'
```

- **Not in the notes**: only version bumps, a second copy of a change that is
  already listed, and agent or repository setup can stay out. Add the others.
- **Not in the range**: fix the number, or find the bump commit that
  carries the change. In the draft of a patch, a fix that is still only on
  `dev` is correct here until the cherry-pick.
- **No number**: read each commit. Add it if a pull request in the notes does
  not cover it.

## 6. Hand over

Show the notes to the user. List the pull requests that you left out, with the
reason for each. Change the GitHub release only when the user asks, or when
`ship-release` reaches that step:

```sh
gh release edit <version> --notes-file <file>
```

A rerun of a release build job can empty the notes of the draft. Read the
draft again after each rerun, and apply the file again if the notes are gone.
