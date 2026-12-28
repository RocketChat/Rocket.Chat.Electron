---
name: pr-watch
description: Use when a branch was just pushed or a PR is open and the user wants to know when CI is green, when a check fails, or when CodeRabbit posts new comments, without anyone polling by hand. Triggers include "watch CI", "monitor the PR", "tell me when checks pass", "raise a watcher on CI", "wait for CI", or a request to keep an eye on review comments after a push.
---

# PR Watch

Watch one PR until every required check has finished, surfacing check state
changes and new CodeRabbit comments as they happen. Read-only: this skill
never commits, never pushes unless told to, and never replies to or resolves
review threads.

## Core rule

One harness `Monitor` running `scripts/watch.sh`. Not a subagent, not a
foreground `sleep` loop, not repeated `gh pr checks` calls by hand. A
subagent cannot hold a multi-minute poll. It returns early and
claims that it is still monitoring. Manual polling burns a full turn per
check. The Monitor tool holds the wait
and delivers each event as a notification.

## Steps

### 1. Resolve the PR and confirm it is pushed

```bash
pr=$(gh pr view --json number --jq '.number')   # or the number the user gave
git status -sb | head -1                          # look for "ahead N"
```

If the branch is ahead of its upstream, stop and say so. Push only when the
user's request explicitly included pushing (for example "push and watch").
Never commit here.

### 2. Arm exactly one monitor

Check the running tasks of this session first. If a monitor for this PR is already
running, do not arm another.

```
Monitor({
  command: "bash .claude/skills/pr-watch/scripts/watch.sh <pr>",
  description: "PR <pr> CI checks and CodeRabbit comments",
  timeout_ms: 3600000,
  persistent: false,
})
```

The script exits on its own when all required checks are no longer pending.
The default required checks are the `yarn lint` job of `lint.yml` and the six
`test (<os>, <shard>)` jobs of `validate-pr.yml`. A PR that changes only
Markdown, `.claude/`, `docs/`, `qa/` or `skills/` has no test jobs. For such a
PR, set `PR_WATCH_REQUIRED="yarn lint"`, and start a new watch without it when a
later push changes other files. Run
`bash .claude/skills/pr-watch/scripts/watch.sh <pr> --once` to see the
current snapshot without waiting.

### 3. Relay events, one line each

| Event line                       | What to tell the user                                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `CHECK <name>: pending`          | A check started. One sentence per notification, however many CHECK lines it carries.                        |
| `CHECK <name>: pass`             | Passed. Same rule: one sentence per notification naming what passed and what is still pending.              |
| `CHECK <name>: fail` / `cancel`  | Failed. Go to step 4 now, do not wait for the rest.                                                         |
| `STALL <name>: ...`              | The check runs longer than normal. Go to step 5 now.                                                        |
| `COMMENT <path>:<line> ...`      | CodeRabbit inline comment. Summarize in one sentence and name `/coderabbit-triage` as the way to act on it. |
| `REVIEW ...`                     | CodeRabbit summary. Report the actionable count only.                                                       |
| `DONE CI green`                  | Final table of every check and its state. Stop.                                                             |
| `DONE CI finished with failures` | Final table, then step 4.                                                                                   |

Between events, do nothing. Do not read the task output to peek.

### 4. On a failed check

Dispatch the `ci-failure-triage` agent (read-only). Its prompt is
one line: `PR <number>, failed check "<name>", head commit <sha>`. It
returns "known flaky, rerun" or "real failure" with a verbatim log excerpt.
The monitor keeps running meanwhile; keep relaying its events. For known
flaky, offer `gh run rerun --failed <run-id>`; once the rerun starts the
existing monitor picks up the new pending state, so do not arm another. For
a real failure, report the excerpt and let the monitor run to `DONE`; fixing
the failure is a new task.

### 5. On a stalled check

Tell the user at once. Do not wait for the job limit: a job on a dead runner
can pass its `timeout-minutes` and stay open. The link of the event holds the
run ID and the job ID.

1. Read the step that runs:
   `gh api repos/{owner}/{repo}/actions/jobs/<job-id> --jq '.steps[] | select(.status == "in_progress") | .name'`.
   A `pending` step has not started, so it is not the cause.
2. Offer to cancel the run and rerun it. After the user agrees, stop the
   monitor first. Otherwise it reports your own cancel as a failure, or exits
   before it sees the rerun.
3. Run `gh run cancel <run-id>`. If the run is still open after one minute, run
   `gh api -X POST repos/{owner}/{repo}/actions/runs/<run-id>/force-cancel`.
4. When the run is `completed`, run `gh run rerun <run-id> --failed`. When the
   run is `in_progress` or `queued` again, arm one new monitor.

### 6. Timeout

If the monitor hits its 60 minute timeout with checks still pending, report
which checks are pending and re-arm once. Do not re-arm a third time; ask
the user instead.

## Common mistakes

| Mistake                                               | Fix                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Dispatching a subagent to "keep monitoring"           | Use `Monitor`; agents return early on long waits.                                                |
| Foreground `sleep 60; gh pr checks` loops             | Blocked by the harness and wastes turns. Monitor only.                                           |
| Two monitors on the same PR after a resume            | Check the running tasks before arming.                                                           |
| Replying to or resolving CodeRabbit threads from here | That is `/coderabbit-triage`, which the user invokes.                                            |
| Reporting green before the platform jobs registered   | The script waits for the required checks to exist; trust `DONE`, not an early all-pass snapshot. |
| Committing or pushing "since we are watching anyway"  | Push only on explicit request; never commit.                                                     |
