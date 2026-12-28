---
name: pr-check
description: Pre-PR gate for Rocket.Chat.Electron — checks scope and callers, runs lint, targeted tests, i18n parity and packaging/QA checks, and drafts the PR body
disable-model-invocation: true
---

# PR Check

Run the pre-PR verification gate for this repo and draft the PR body. Do
NOT run `gh pr create` and do NOT commit anything — this skill only
verifies and drafts; handing off to the user is the last step.

## Checklist

Execute every check below in order, and report results as a table with
columns `Check | Result | Evidence`. Evidence must be real command
output or a real file diff — never an invented number (see AGENTS.md
Writing: no invented metrics).

### 1. Scope and branch

```bash
git branch --show-current
git diff --stat dev...HEAD
git diff --name-only dev...HEAD
```

Use the `--name-only` list (full paths) for every file-selection decision
below; `--stat` abbreviates long paths and is only for the summary.

Fail this check (and stop) if the current branch is `dev` or `master` —
per AGENTS.md, never commit or open a PR directly from either.

### 2. Scope check

Read the `--name-only` list from step 1. Check that each file belongs to the
change. Report each file that does not, and ask the user before you
continue.

For each exported symbol that the diff changes under `src/`, search its
references (`rg -n -w '<symbol>' src/`). Report the callers outside the
changed files. When a changed symbol has such callers, ask the user before you
continue.

### 3. Lint

```bash
yarn lint
```

(Runs `eslint .` and `yarn typecheck` — see `package.json` scripts
`.:lint:eslint` / `.:lint:tsc`.) Report pass/fail and the error count if
it fails.

### 4. Targeted tests

Map every changed file under `src/**` (from the `git diff --name-only`
output in step 1) to its spec file(s):

- Same directory: `<name>.spec.ts(x)` or `<name>.main.spec.ts` next to
  the changed file.
- Nested test directory: `__tests__/<Name>.spec.ts(x)` under the same
  module.
- If a changed file has no matching spec, note it as "no spec found"
  rather than skipping silently.

Run only the mapped specs:

```bash
yarn test --runTestsByPath <spec-path-1> <spec-path-2> ...
```

Run the **full suite** (`yarn test:parallel`) instead only if the diff touches
shared infrastructure:

- `src/store`
- `src/ipc`
- `src/i18n`
- `jest.config.js`

If none of those are touched, targeted tests are the correct scope —
do not broaden it further.

### 5. i18n parity

If `git diff --name-only dev...HEAD` lists a file in `src/i18n/`:

```bash
yarn i18n:check-coverage
```

It reads the committed files. It lists each key added since the last release
tag that a locale does not translate, and each plural form that a language
needs and its file lacks (pt-BR needs `_many`). If it fails, run the
`i18n-translate` skill to fill the gap. Then stop, ask the user to commit the
translations, and run this check again after that commit. If no i18n file
changed, mark this check "n/a".

### 6. Packaging

If `git diff --name-only dev...HEAD` lists `electron-builder.json` or
`package.json` (check that its diff touches the `build` section):

```bash
git diff dev...HEAD -- electron-builder.json package.json
```

Confirm the `win.target` entries still list `arch: ["x64", "ia32", "arm64"]`
for every Windows target (`nsis`, `msi`, `zip`) — per AGENTS.md, Windows
builds must include all three architectures. If neither file changed,
mark this check "n/a".

### 7. QA flows

If the diff touches user-visible UI (React components under
`src/ui/**`, `src/*/renderer.tsx`, menus, dialogs, settings screens),
remind the user to run `skills/desktop-qa-flows/SKILL.md` for that
change, then validate any touched or new QA pack:

```bash
node qa/scripts/validate-flows.mjs qa/<pack>
```

Only run `validate-flows.mjs` if a `qa/<pack>` was actually
created/edited for this change — otherwise mark this check "n/a" and
state the reminder was given.

### 8. Docs

If the diff introduces or changes a convention an agent would need
going forward (new IPC pattern, new test layout rule, new platform
constraint), check that the diff also updates `AGENTS.md`, its matching
`docs/` topic, or the nested `AGENTS.md` of the affected directory. If not
applicable, mark "n/a".

### 9. No machine-specific paths

```bash
git grep -n -E '/Users/[a-z]+|/home/[a-z]+|C:\\Users' -- ':!*.lock' $(git diff --name-only dev...HEAD)
```

Must return nothing. Any hit is a candidate leaked local path (or a
generic doc example like `/Users/user/...` — use judgment to tell the
two apart). Also flag any real hostname or personal email that is
trivially visible in the same diff. A reserved example name, such as
`example.com`, `.example`, `.test` or `.invalid`, is not a finding.
Report pass/fail and the matching lines as evidence.

### 10. Fresh review

Skip this check for a diff with no behavior change, and mark it "n/a".
Otherwise, give the diff to a reviewer agent that did not write it. Ask it to
break the change. Make it try unusual input (long versions, repeated
separators, empty values) and keyboard-only use. Make it look for missing
translations and plural forms, and for behavior that differs on Windows or
Linux.

A finding counts only when a failing test or a reproduction proves it. Fix the
proved ones, keep their tests, and run checks 3 to 5 again. Report the proved
findings and the rejected ones.

## Output: PR body draft

Read `.github/PULL_REQUEST_TEMPLATE.md` and fill its sections. Do not
invent a different structure. In its free-form section, write a short summary
of what changed and why. Follow it with a "How verified" list that cites each
check from the checklist above with its real result. Examples: `yarn lint`:
pass, `yarn test --runTestsByPath ...`: pass/fail counts. Add screenshots when
the diff touches UI.

Every claim in the drafted body must cite an actual command and its
actual result from this run — no estimated coverage, no speculated
user impact, no invented timing numbers (AGENTS.md Writing rules).

Print the completed body in the response and stop. Do not run
`gh pr create`, do not `git commit`, do not `git push`.
