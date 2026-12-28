---
name: dev-app-verify
description: Build, run, drive and screenshot the Rocket.Chat Desktop dev app through its main-process inspector, by default as a background instance on port 9340 that never takes focus. Use the scripts/cdp.mjs CLI. It evaluates in the main process or in a server webview, adds a server, logs in, clicks, types and reloads a webview. It also triggers menu items (Simulate Download/Update), captures screenshots and quits cleanly. Use whenever a UI change needs runtime or visual verification that component tests cannot see (paint, clipping, colors, animation, layout). Also reproduces a field report on a real workspace with the packaged app over CDP (scratch profile, REST-token login, iframes inside webviews).
---

Follow `skills/dev-app-verify/SKILL.md` (repo root). It is the canonical
runbook, and it works with any agent. It documents the inspector CLI
`skills/dev-app-verify/scripts/cdp.mjs` and the menu-triggering and DOM-truth
recipes. It also lists the three pitfalls that produce false alarms:

- Watcher restarts kill in-flight state.
- Window occlusion freezes `capturePage`.
- A singleton-lock race makes the inspector port refuse connections.

This stub exists so Claude Code auto-discovers the skill. One body in one
place prevents the two copies from drifting.
