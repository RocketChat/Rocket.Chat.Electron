#!/bin/sh
# Click a button of the native dialog sheet that a Rocket.Chat Desktop process
# shows, such as "Load UI" of the UI preview confirm. Synthetic CDP input
# cannot reach a native sheet. The terminal needs the Accessibility permission
# (System Settings > Privacy & Security > Accessibility).
# Runbook: skills/ui-preview-live-test/SKILL.md.
# Usage: macos-answer-dialog.sh <app-pid> [button] (default button: Load UI)

pid="$1"
button="${2:-Load UI}"
if [ -z "$pid" ]; then
  echo "Usage: $0 <app-pid> [button]" >&2
  exit 2
fi

osascript - "$pid" "$button" <<'EOF'
on run argv
  set appPid to (item 1 of argv) as integer
  set buttonName to item 2 of argv
  tell application "System Events"
    set appProcess to first process whose unix id is appPid
    repeat 30 times
      repeat with appWindow in windows of appProcess
        if exists sheet 1 of appWindow then
          set dialogText to value of static texts of sheet 1 of appWindow
          click button buttonName of sheet 1 of appWindow
          return "clicked " & buttonName & " in: " & (dialogText as text)
        end if
      end repeat
      delay 1
    end repeat
  end tell
  error "No dialog sheet in 30 s. A locked screen hides every window from System Events. Take a screenshot."
end run
EOF
