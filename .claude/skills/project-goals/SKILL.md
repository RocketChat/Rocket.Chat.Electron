---
name: project-goals
description: The measurable goals of Rocket.Chat Desktop, one North Star and one number for each subsystem that has an honest one, with the command that measures each. Use before you plan an improvement, when a request says "faster", "smaller", "more stable" or "better", to answer "is this good enough?", and after a change that must move one of these numbers.
---

# Project goals

The maintainer approved the targets on 2026-12-30.

```bash
yarn build                                                      # for the goals of the app
node .claude/skills/project-goals/scripts/measure.mjs           # all goals, about 4 minutes
node .claude/skills/project-goals/scripts/measure.mjs startup   # one goal
```

Run it in the background, because it takes longer than most command limits. The
script needs `gh` with a login. It changes nothing on GitHub. The goals of the
app start the real app hidden, with a temporary profile and stub workspaces on
this computer. No window, no notification and no browser page opens.

## North Star

| Name      | What it measures                                                           | 2026-12-30 | Target    |
| --------- | -------------------------------------------------------------------------- | ---------- | --------- |
| `patches` | Patch releases in the first 30 days of a minor release, mean of the last 3 | 4          | at most 1 |

Each patch release makes every user and every administrator update again. 4.17
needed 3 in its first 30 days, 4.18 needed 5 and 4.19 needed 4. Do not reach the
target by holding back a fix that users need now. The number says nothing about which
release a risky fix goes into. The maintainer decides that.

## Goals of the app

| Name            | Subsystem      | What the user waits for                                           | 2026-12-30 | Target         |
| --------------- | -------------- | ----------------------------------------------------------------- | ---------- | -------------- |
| `startup`       | Start          | Launch to the end of the start sequence, median of 7              | 2.0 s      | at most 1.7 s  |
| `workspace`     | Workspace view | A broken workspace comes back with no click, worst of 6 faults    | never      | at most 30 s   |
| `notifications` | Notifications  | A notification appears although the avatar server does not answer | never      | at most 5 s    |
| `calls`         | Video calls    | The call window shows an error when the call server is down       | never      | at most 5 s    |
| `updates`       | Updates        | Download of a macOS update, mean of the last 3                    | 223.3 MB   | at most 125 MB |
| `size`          | Packaging      | macOS `.dmg` of the last stable release                           | 231.7 MB   | at most 220 MB |
| `translations`  | Languages      | English texts with no translation, sum of all languages           | 7064       | at most 3500   |

"never" means: not before the end of the test, which is 45 seconds for the only
workspace of an app and 100 seconds for the others. `workspace` prints the seconds for
each fault, so you can see which one is the worst.

Keep these limits when you move a number:

- `workspace`: a slow and healthy server must still load. The script has two such
  workspaces, and the value is "never" when the app gives up on one of them. A shorter
  timer alone fails this test.
- `workspace` is "never" because of one fault: the only workspace of the app, whose
  server refuses the connection at the start. The app missed this in each of 25 starts by
  itself, and in 3 of 16 starts next to an app with many workspaces.
  So the script tests it first and alone. The next worst values are a page that
  hangs (77 s) and a page that crashes (66 s). They differ by up to 5 s from run to run.
- `workspace` is the worst of 6 faults, so a repair of one fault does not move it.
  Compare the value of that fault in the brackets.
- `notifications`: a fast avatar must still appear. The script does not test this, so
  check it by hand.
- `calls`: a slow call server that answers must not show the error. The script does not
  test this either.
- "not measured: the app did not meet" means that the app started too late to see the
  fault. Close other programs and run the goal again.
- `startup` depends on the computer and its load. Compare two runs on the same
  computer, before and after the change. Three rounds on one computer gave 2.0 s to
  2.2 s, so a change below 0.2 s proves nothing.
- `updates` and `size` change only after a release.

## Goals of the project

| Name       | What it measures                                                   | 2026-12-30 | Target      |
| ---------- | ------------------------------------------------------------------ | ---------- | ----------- |
| `bugs`     | Open issues with the label `type: bug`                             | 31         | at most 20  |
| `checks`   | Pull request checks, median minutes of the last 40 successful runs | 8.4        | at most 7   |
| `coverage` | Line coverage of the tests, in percent                             | 82.6       | at least 85 |

`coverage` reads `coverage/coverage-summary.json`. Run `yarn test:coverage` first. The
script prints the date of the report, because an old report gives an old value.

## Subsystems with no honest number yet

Do not state a number for these. Do not use the count of fix commits: it follows
activity and never falls after a change. Do not count bugs by subsystem: only 1 of the
31 open bugs has a `feat:` label.

| Subsystem          | What is missing                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| Screen sharing     | A run with the recording permission and hardware graphics. A virtual machine cannot test it.              |
| Downloads          | A storage stub with links that expire, to count the downloads that finish after a retry.                  |
| Deep links         | A list of links with the expected result, as a spec. That is a check with a pass or a fail.               |
| Settings           | A spec that every control can be found by the settings search. That is also a check and not a goal.       |
| Crash rate         | A public command. Release builds send crash reports to a private service, and reading them needs a token. |
| CPU, GPU and power | A stable scene. Values of one scene changed from 5.6 % to 9.3 % of one core between three runs.           |

To add a number, write the command first, prove that it sees a good and a bad case,
and run it for a baseline.

## Turn a vague request into a goal

1. Find the goal that the request moves. "Make the app start faster" is `startup`.
2. Run its command and write down the value before the change.
3. Make the smallest change that can move the number.
4. Run `yarn build` and measure again. Repeat steps 3 and 4 until the target is met or
   the next step costs more than it gives.
5. Put both numbers in the pull request. If no part of the number moved, say so and
   propose to close the change.

If no goal fits, name the user problem and the number that decides success. A bug fix
or a security fix needs a failing case and not a goal. Do not accept "faster" or
"cleaner" without a number and a command.

## Change a goal

- A target changes only with the maintainer's approval.
- A new goal needs a command in `scripts/measure.mjs` and a baseline from a real run.
- Change the target in the script and in the table together.
