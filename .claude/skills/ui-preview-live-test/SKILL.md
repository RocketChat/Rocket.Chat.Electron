---
name: ui-preview-live-test
description: Test the web UI build of a Rocket.Chat core PR (or develop) live in the packaged Rocket.Chat Desktop, through "Load a web UI build". It runs on macOS or on a Windows VM. It covers a disposable server, a scratch profile, Developer Mode and a REST-token login. It also covers the E2EE password, the native dialog that CDP cannot see, encrypted test rooms and screenshots. Use it to test a core PR in the desktop app, or to check a published UI build on Windows. Use it also for an E2EE flow that needs the desktop bridge. Triggers include "test the custom UI", "validate the PR UI build in the desktop", "load PR <n> in the desktop and check", "run it in windows with the UI preview".
---

Follow `skills/ui-preview-live-test/SKILL.md` (repo root). It is the canonical
runbook, and it works with any agent. It holds the traps, the steps (server,
scratch profile, Developer Mode, login, test data, the native confirm dialog,
checks, cleanup) and the scripts in `skills/ui-preview-live-test/scripts/`.

This stub exists so Claude Code auto-discovers the skill. One body in one
place prevents the two copies from drifting.
