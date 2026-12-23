# .claude/

Claude Code configuration for this repo: hook wiring (`settings.json`),
automation scripts (`hooks/`), reusable workflows (`skills/`), and
specialized review/scout roles (`agents/`).

## settings.json

Wires hooks to Claude Code lifecycle events (`PreToolUse`, `PostToolUse`) by
tool matcher, and pre-grants a small set of read-only/safe permissions
(`yarn test`, `yarn lint`, `npx tsc --noEmit`).

## hooks/

Shell scripts invoked automatically by `settings.json`. Each reads the tool
call as JSON on stdin (`jq` to extract fields) and either allows, asks, or
denies via the hook JSON protocol.

| Hook                          | Purpose                                                                           | Trigger                                  |
| ----------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------- |
| `block-sensitive-files.sh`    | Deny edits to lock files and `.env*`                                              | `PreToolUse` on `Edit\|Write`            |
| `guard-workspace-build.sh`    | Deny `yarn`/`npm build` run inside a workspace directory                          | `PreToolUse` on `Bash`                   |
| `auto-format.sh`              | Run Prettier on the edited file                                                   | `PostToolUse` on `Edit\|Write`           |
| `i18n-parity.sh`              | Report i18n key parity vs `en.i18n.json` after a locale edit                      | `PostToolUse` on `Edit\|Write`           |
| `typecheck.sh`                | Run `tsc --noEmit` after editing a `.ts`/`.tsx` file                              | `PostToolUse` on `Edit\|Write` (async)   |
| `clean-action-dist.sh`        | Remove the nested `desktop-release-action/dist/dist` after a workspace build      | `PostToolUse` on `Bash`                  |
| `protect-default-branches.sh` | Deny `git commit`/`git push` on `dev`/`master` and force-push to them             | `PreToolUse` on `Bash`                   |
| `guard-release-tags.sh`       | Deny a manual release tag, ask before a guard of `yarn release:tag` is overridden | `PreToolUse` on `Bash`                   |
| `convention-advisor.sh`       | Advise on a bare `npx jest` and on a new `CLAUDE.md` in the root or `.claude/`    | `PreToolUse` on `Bash` and `Edit\|Write` |

`guard-workspace-build.sh` and
`clean-action-dist.sh` enforce the build rules in `docs/build-and-packaging.md`
(never `yarn build` inside a workspace dir; strip the nested
`desktop-release-action` dist after a workspace-wide build).
`i18n-parity.sh` reports translation gaps after `en.i18n.json` changes
because developers edit only the English source during a feature and
translate other locales at the end via the `i18n-translate` skill.

### Disabling a hook locally

Hook entries merge across settings levels (user, project, local) rather than
replacing each other, so re-declaring a hook in `.claude/settings.local.json`
adds a duplicate — it does not override or remove the project's copy. To
disable one hook, delete its entry from `.claude/settings.json` directly. To
turn off all hooks for one run regardless of what the project settings say,
pass `--settings '{"disableAllHooks": true}'`; to disable them for a session,
set `"disableAllHooks": true` in `.claude/settings.local.json` (gitignored,
not committed).

## skills/

Invocable multi-step workflows (`SKILL.md` with `name`/`description`
frontmatter; `disable-model-invocation: true` means the skill only runs when
explicitly asked for, not auto-triggered by description match).

| Skill               | Purpose                                                                                             | Invocation                                      |
| ------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `new-spec`          | Scaffold a Jest spec in the correct runner path and verify discovery                                | model-invoked or explicit ask                   |
| `pr-check`          | Pre-PR gate: scope and callers, lint, targeted tests, i18n parity, packaging/QA, drafts the PR body | explicit ask only                               |
| `pr-watch`          | Watch a PR until its checks finish, and report failures, stalls and new CodeRabbit comments         | model-invoked or explicit ask                   |
| `coderabbit-triage` | Classify the open CodeRabbit threads of a PR, apply the accepted fixes, reply and resolve           | explicit ask only                               |
| `qa-pack`           | Author/update a `qa/<feature-slug>/` pack from a diff and validate it                               | model-invoked or explicit ask                   |
| `package-smoke`     | Run installer smoke tests (MSI VM, Linux AppImage/deb) in the background                            | explicit ask only                               |
| `ship-release`      | Ship a release up to a verified draft, with one approval for the merges and the tag                 | `/ship-release`, "ship release X.Y.Z"           |
| `electron-build`    | Build and test the Electron app with worktree isolation                                             | model-invoked or explicit ask                   |
| `electron-bump`     | Upgrade the Electron version with migration plan and impact analysis                                | "bump electron", `/electron-bump`               |
| `i18n-audit`        | Audit translation completeness across all language files                                            | model-invoked or explicit ask                   |
| `i18n-translate`    | Translate new `en.i18n.json` keys into every other locale at feature completion                     | explicit ask only                               |
| `new-ipc-channel`   | Scaffold a new IPC channel with proper TypeScript types                                             | model-invoked or explicit ask                   |
| `release-notes`     | Generate release notes from git history between tags                                                | model-invoked or explicit ask                   |
| `boot-wedge-debug`  | Debug the intermittent webview boot wedge via boot-watchdog logs and live CDP                       | wedge/throbber symptom mentioned                |
| `dev-app-verify`    | Drive and screenshot the running dev app for UI runtime verification                                | UI change needs visual verification             |
| `web-signals-probe` | Check that the web client still sends the events that the desktop app reads                         | before a change to code that reads those events |

## agents/

Subagents dispatched for a scoped, read-only pass.

Translation keys have no agent: `i18n-parity.sh`, `localeParity.spec.ts` and
`yarn i18n:check-coverage` check them.

| Agent                        | Purpose                                                                                                            | Dispatch on                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `electron-security-reviewer` | Reviews a diff for Electron trust-boundary issues (IPC, `webPreferences`, `will-navigate`, external URLs, certs)   | main process, preload, IPC, `BrowserWindow`/webview, protocol/deep-link, downloads, notifications, external URLs |
| `postmortem-miner`           | Searches `docs/postmortem-*.md`, `KNOWN_ISSUES.md`, `docs/*-flow.md` for a symptom and returns matched root causes | before any debugging arc                                                                                         |
| `release-readiness`          | Pre-release gate: version/tag consistency, release notes, CI credential expiry, Windows arch matrix, doc drift     | before `ship-release`'s first approval gate                                                                      |
| `cross-platform-validator`   | Review changes for Windows/macOS/Linux compatibility issues                                                        | cross-platform-sensitive code changes                                                                            |
| `test-coverage-gap`          | Identify and prioritize source files/modules lacking test coverage                                                 | coverage review requests                                                                                         |
| `ci-failure-triage`          | Classify a failed GitHub Actions run as known-flaky vs real                                                        | failed CI run needs triage                                                                                       |
