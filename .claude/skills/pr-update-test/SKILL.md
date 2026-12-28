---
name: pr-update-test
description: Test that an installed pull request build of Rocket.Chat Desktop updates itself to a later build of the same PR. It reads each platform's PR update feed and checks that the installed app reads that feed. Then it gets a new build into the feed, starts the update and checks the result. Use it for "do PR testers get the update", "test the PR auto-update" or "is the new build in the feed". Use it also before you tell testers that a fix reached them.
---

Follow `skills/pr-update-test/SKILL.md` (repo root). It is the canonical
runbook, and it works with any agent. Start with its feed reader,
`skills/pr-update-test/scripts/pr-feed-status.mjs <pr-number>`.

This stub exists so Claude Code auto-discovers the skill. One body in one
place prevents the two copies from drifting.
