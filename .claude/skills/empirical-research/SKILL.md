---
name: empirical-research
description: Checks a new idea, feature request or contribution for Rocket.Chat Desktop against the design principles and the project goals, tests it with the smallest spike, and returns yes with proof or no with the reason. Use for "should we build this?", "is this worth it?", a feature request in an issue, or a pull request that adds behavior.
---

# Empirical research

Give each verdict as a proposal, and let the maintainer decide.

## Steps

### 1. Write the question

Write one sentence with the user, the problem and the change. If the request has no
problem ("add dark mode"), ask which problem it solves.

### 2. Look for an earlier answer

Search before you test. The change can exist already, or an earlier review can hold
the answer. Search one word at a time, because all words must match. Run the searches
one after the other. An error 403 is a rate limit and not an empty result.

```bash
gh search prs --repo RocketChat/Rocket.Chat.Electron "<word>" --limit 20
gh search issues --repo RocketChat/Rocket.Chat.Electron "<word>" --limit 20
gh search issues --repo RocketChat/Rocket.Chat "<word>" --limit 20   # the web client
gh pr view <number> --repo <repo of the result> --comments           # each close pull request
gh issue view <number> --repo <repo of the result> --comments        # each close issue
git log origin/dev --oneline -i --grep "<word>"
git log origin/dev --oneline -- <file that owns the behavior>
```

- Use a word that the user sees on the screen, such as "failure view".

- Read the comments and the reviews of each close match, and not only its title.
- Read `docs/feature-map.md` for a control that already does it. The web client can
  also have one.
- If the maintainer already gave an answer on this request, that answer is stronger
  than a principle.
- If an open pull request already does it, the question is what that pull request
  still needs. Do not propose a new implementation.

### 3. Gate 1: principles

Read `.claude/skills/design-principles/SKILL.md`, also the limits. Name the principle
or the limit that decides, or write "none". A clear no that has a close example ends
the research. Go to step 6. When two principles disagree, name both and continue. The
verdict then asks the maintainer to choose.

### 4. Gate 2: goals

Read `.claude/skills/project-goals/SKILL.md`. Name the goal that the idea moves, and
its value today. An idea that moves no goal can still be right, for example a bug
fix or a security fix. Then name the user problem that it solves instead.

### 5. Gate 3: the smallest spike

Write the result that means yes and the result that means no before you run
anything. Then take the first option that can answer:

Run `yarn build` before you measure the app, and again after each change.

1. Read the code. Many cases cannot occur, because no caller sends the value.
2. Run a command that measures the present state, such as
   `node .claude/skills/project-goals/scripts/measure.mjs <goal>`.
3. Write a failing spec for the case.
4. Run a small Electron script with the installed Electron, when the question is about
   Electron and not about the app. Start it hidden with
   `-r ./skills/dev-app-verify/scripts/background.cjs` and a temporary
   `--user-data-dir`.
5. Build the smallest version in a separate worktree and measure again. Use the
   `dev-app-verify` skill for a change on the screen.

For a question about the app, use the real app and not a model of it. A model of the call window said that an error
appears after 1.5 seconds. In the real app it never appeared.

Measure also what the change can break. A shorter wait before the app reloads a broken
workspace met the goal in a test. In the same test, a slow and healthy server never
loaded again. The number alone said yes, and the right answer was no.

Prove that the test can see both results. Run it one time on a case where you know
that the answer is good, and one time on a case where it is bad. A result of "never"
can also mean that the test looks at the wrong place.

Record the command, the number before and the number after. Then ask if the number
changes something for a user, a contributor or a release. A faster step in a job
that waits for a slower job changes nothing.

Remove the spike after the test. It is not the implementation. Keep its method and its
numbers in the verdict, so that another person can repeat it. Delete `app/` too, because
a build does not remove the files of an earlier one.

### 6. Give the verdict

```text
Verdict: Yes | No | Not yet
Question:
Principles: <number or limit, and the closest example, or none>
User problem: <who has it, and what happens>
Goal: <name, value today, expected value, or none>
Open pull request: <number and what it still needs, or none>
Spike: <command, before, after, or why no spike was necessary>
Reason: <one or two sentences>
Confidence: high | medium | low
Next step: <the smallest change to build, or the change that would get a yes>
```

- **Yes** needs proof: a number, a failing spec or steps that show the problem.
- **No** needs the exact reason and a next step for the person who asked. When only a part
  of the idea is good, answer no and name that part as the next step.
- **Not yet** names the one missing fact and who can give it.

Mark each claim as measured, read in the code, or assumed. Never fill a gap with an
opinion. The confidence is high only when a measurement decides the case, or a close
example in `design-principles` with the same facts. In two blind tests, answers with
high confidence were right in 54 of 57 cases, and the others in 98 of 117. Use
medium when the evidence points one way but no close example has the same facts. Use
low when two principles disagree or a fact is assumed.

### 7. Write the lesson back

When the maintainer decides differently, find the cause and correct it in the same
pull request:

- A principle was wrong, missing or went too far: change `design-principles`. Most
  often it needs a limit and not a new principle.
- A number or a target was wrong: change `project-goals`.
- A step missed the evidence: change this skill.

## Limits

- Do not answer an issue, close a pull request or start the implementation. The
  maintainer does that, or asks for it.
- Do not put data of a customer or an internal system in a verdict. The repository
  is public.

## Check this skill

Test the skills again after a change of a principle:

1. Take about 20 decisions of the maintainer that no skill quotes. An agent that has
   not read the skills must choose them, and a second one checks each answer at its
   source and removes hints from the text.
2. Write each one as a question with 2 or 3 fair options, and mix the order of the
   options.
3. Give the questions to agents with the skills and to agents with only `AGENTS.md`.
   No agent can use git, `gh` or the web. Run each group 3 times.
4. Compare the groups. Only the difference shows what the skills add. A good score
   alone proves nothing, because many decisions are easy to guess.
5. Correct the skills for each miss. Then these decisions are used up.
