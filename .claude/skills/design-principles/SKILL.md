---
name: design-principles
description: The five principles that decide product and code questions in Rocket.Chat Desktop, each with its limits and with the commits and reviews that prove it. Use before you choose between two designs, add a setting, a dialog, a guard or a dependency, accept a contribution or a review comment, or answer "should this be in the app?" or "which one would you pick?".
---

# Design principles

The maintainer approved these principles on 2026-12-30.

The principles come from the commits, pull request reviews and issue answers of the
maintainer. Use them to find a precedent and to explain an answer. Read the limits
too. Most wrong answers come from a principle that goes too far.

Do not use them to decide alone. Two blind tests in December 2026 had 58 decisions that
this file did not quote at that time. Agents with this file chose the same as the
maintainer in 152 of 174 answers. Agents with only `AGENTS.md` also had 152 of 174. The
file gives a reason and a precedent, but it did not make the choice better. So give
your choice, the precedent and your confidence, and let the maintainer decide.

## 1. The safe side is the default, but a protection must protect

When a change can expose an account, a credential, a message or the build, take
the safe side. Give a page the least access that works. Check data from a page or
from the network before the system uses it. When the protection is not available,
the feature stays off and says why.

- `b94720587` "ask before a link signs the user in" (#3789) and `974a88da9` "ask
  before a link contacts an unknown server" (#3790). Plain room links still open
  with no question.
- `158b7c6cb` keeps copy working (#3578) without a new permission. The permission
  "would also work, but it gives more access than the shim".
- `b3ce8b73b` "keep credentials in memory when Linux has no real keyring" (#3635)
- #3584 was closed: "We do not add a CI step that installs a tool with `curl | sh`
  and sends the repository documents to an external service".

**Limits.** Leave a protection out when nothing outside can reach the thing that
it guards, or when another boundary already does the job. Do not add one that can
stop the app or its updates for every user.

- #3568 was closed: the "allowlist filters only our own preload code".
- `c8c522199` (#3720) does not check the publisher of test builds, "because the
  fixed feed location is the trust boundary".
- `969563ca4` (#3407) lets a doubtful workspace in: "wrongly blocking a legitimate
  workspace is the worse failure mode".
- `359324d26` (#3679) checks the part of a certificate that stays the same after a
  renewal.

## 2. A default changes only on purpose, and nobody stays stuck

A default is a decision of the maintainer. It does not change as a side effect of
other work, or for the taste of one group. That group gets a setting that is off.
The user's own choices and the servers that are in use continue to work. Use a
setting that exists before you add one.

- `428eaeaa3` "make macOS window transparency opt-in again" (#3528). The effect had
  come on "even when the transparent-window setting was disabled".
- `5cc1885a0` brings the unread counter back as a setting (#3522): "The default
  behaviour is unchanged". Users had complained about the new default.
- #3508 can enter only as a setting: "Keep it off by default".
- `3c11a6942` (#3677) looks for updates every 24 hours and follows the setting that
  already existed.
- `95c694e64` "let administrators lock Developer Mode" (#3753)

**Limits.** This is not a rule against new defaults. The maintainer gives a new main
feature to everybody, also after an upgrade, when the old way stays one choice away
or the app goes back by itself. Ask, because this is a product decision.

- `f0a774c57` (#3394) made the workspace tabs "the new default on first launch and
  after upgrade". The old bar stays in the View menu.
- `376260f0c` (#3162) brought "Native Wayland support by default", with a return to
  X11 after a graphics fault.

Correct the behavior for everybody, with no setting, when the present one is a
fault: it leaves the user with nothing on the screen, it confuses, a control does not
do what it says, or a stored value was never the user's choice. Add a setting later,
if somebody asks for the old behavior.

- `50be48af0` "open the window on every launch" (#3535). Some users liked the hidden
  start. The flag `--start-hidden` stays for them.
- Issue #2818: "just open the folder and highlight on desktop app without a setting.
  If someone complain about this new behaviour we add the setting".
- `8f8bbc11a` "Make the settings window a fixed size" (#3504) removed a size that
  could go wrong, instead of a repair of how it was saved.
- `e31e013ed` (#3570) turned a setting on one time, because an old migration and
  not the user had turned it off.

## 3. Fix the cause in the layer that owns it, for everybody who has it

Find the owner first. The web client owns what a page shows and does. The desktop
app owns windows, the start, the tray, notifications, links, downloads and quit.
A problem that is the same in a browser goes to the web client, also when the
desktop app could hide it.

- #3673 was not accepted: "Wrong layer. The message list belongs to the web
  client."
- Issue #3261 was closed, because an upload also stops when a browser closes: "a
  broader product behavior question rather than a desktop-specific bug".
- #3356 was closed: "multi-room views fit better in the Rocket.Chat web client".

Then remove the cause on every path, window and server version. When two changes fix
the same cause, keep the more complete one.

- `a56eaa581` "block every way of adding a workspace when the admin turns adding
  off" (#3774) replaced #3680, which covered fewer ways.
- `54e9c16a6` (#3490) grew in review to cover "every supported server version, not
  only ≥ 8.8.0".

**Limits.** Users do not update the server and the app together. When a released
server or web client has the fault, the desktop app carries the repair until no
supported version needs it. What the app does at its start, such as the page that
it opens, belongs to the desktop app.

- `d4d8d80ac` (#3546) gives the call window four empty methods, because released
  pages call them.
- `2637d08f1` (#3616) keeps the old path until the web client announces the new one.
- #2805, a switch to start on the home page, is welcome in the desktop settings.
- `9c6392639` (#3655) gives the desktop settings a section for "the settings that trade
  rendering work for resource use". A page cannot change these settings of the browser
  engine, so they belong to the desktop app.

## 4. The user's action gets a result, and one failure does not stop the rest

When the user clicks, chooses or reloads, the app does it or says why not. A page
cannot trap the user. Show no control that does nothing. When one item or one side
step fails, drop it, write a log line and continue. A background failure that the
user cannot change stays quiet.

- `c460eca95` "ignore beforeunload handlers in every webContents" (#3668). A page
  could block reload and logout with nothing on the screen.
- `3da6c0a3b` (#3691) lets a page delay the close of a call one time. "Now a second
  close within 5 s" closes the window.
- `bdf0cf21d` (#3583) sends a status again after the server refused it for a moment.
- `94391db61` (#2488) removed a retry that could not work: "just hide it from the UI".
- `6d2abcf51` (#3833) skips one bad message, so that it cannot "stop the indexing of
  the room".
- #3698 was closed: a failed update check stays quiet, "because a feed that cannot
  be reached is not something the user can act on". The rule started in `f2582b00c`
  (#3439).

**Limits.** An automatic retry must not break what works. A slow server is not a broken
one, and a retry must not load it in a loop. A choice of the user wins over the work in
the background, also when that work fails. Do not report a success before it is true.

- `edb3d060a` (#3560) loads a held page again "one time only", "so a slow link is not
  taken for a dead one".

- `e94bf3be8` (#3688): when a cleanup fails, "searches now apply the room selection".

## 5. Evidence and upkeep must pay for the change

Change the code for a fault that occurs on a current build, with a number or with
steps that show it. Count what the change costs later. Take the part of a
contribution that solves the problem, and leave the rest.

- #3505 was closed: a newer Electron fixed the crash, and the rest changed behavior
  "without fixing a current problem".
- #3828 was closed: "the measured win does not justify the risk".
- `6567a1644` (#3511) did not take a faster compiler: it "is not justified by ~0.4
  min". #3822 took a second compiler for the type check, because the check after most
  edits fell from about 10 seconds to 1.
- Issue #2862 was closed: "this is not a bug". A wish of one user for another behavior
  is not a fault.
- `afe13eb70` (#3406) asks a real server for its reply, because invented test data had
  hidden a fault for 2.5 years.
- #3099 had a script, tests and a document for a fault that occurred once: "Could we
  trim this down to just that change?"
- #3657 must lose its benchmark files: "put the method and the results in the PR
  description or in a gist".
- #3564 moved documents and was closed. #3256 also changed files outside its subject
  and was closed.
- #3220 was closed: a new language needs a person who translates every new text
  before each release.

**Limits.** Small is not a reason for a no. Correct a wrong result when the correction
is exact and small. Leave a rare case only when its worst result is harmless. A
fault that the pull request itself adds is fixed in that pull request. A correct fix
can still wait for the next release, when no test covers the code and a mistake
would stop the updates (issue #955).

- `6d2abcf51` (#3833) corrected a wrong mark in a search preview. In the same review,
  a rare preview fault stayed: "The message is still found".
- `e8abf7f5f` (#3460) accepts a late update prompt, because it can "never produce a
  wrong one".
- `6d49c8b01` (#3704) closed a race that its own code had added.

**Rules that must hold** become a check that refuses, because a person misses a text.
Give it no override when a safe way forward is cheap. Extend a check that has a
gap, but do not build a test system for one case. A convention changes in the
whole repository or not at all.

- `20dd2f3b9` (#3452) refuses a release tag that exists: "the remedy is bumping the
  version, not forcing the tag".
- `99e8ddb0e` "enforce its hard rules with checks" (#3799)
- `8479f0731` (#3734) accepts a written limit for test builds. A release build must
  not have it.

## How to decide

1. Ask who has the problem today, on which released version. Nobody: answer no.
2. Ask if a browser has it too. Yes: the web client owns it, unless a released
   server needs the repair now or only the browser engine can do it.
3. Ask for the worst result if nothing changes. A stuck user, a lost choice or an
   exposed account needs a fix for everybody. A harmless rare case stays.
4. Ask if the present behavior is a decision or a fault. A decision stays, and the
   other behavior becomes a setting. A fault is corrected with no setting. A new
   default for a main feature is a product decision, so ask the maintainer.
5. Take the smallest change that removes the cause. Prefer to remove a state that can
   go wrong over a repair of it.
6. Name the principle and the closest example above. For a no, name the change that
   you would accept.
7. If no principle decides, say so and ask the maintainer. Do not stretch a
   principle to get an answer.

## Keep this file correct

- Add a principle only when it decides many questions. A rule for one case goes
  to `AGENTS.md` or to a check.
- Quote only commits, pull requests and reviews that exist. Then run
  `node .claude/skills/design-principles/scripts/check-quotes.mjs`. It fails when a
  quote or a commit is not real. It needs `gh` with a login.
- When the maintainer decides against a principle, change the principle or add a
  limit in the same pull request, with that decision as its evidence.
