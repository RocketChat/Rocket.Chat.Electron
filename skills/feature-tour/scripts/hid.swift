// Real mouse and keyboard input for skills/feature-demo-video: the cursor moves on screen,
// and the app gets the same events as from a person. The terminal that runs it needs the
// Accessibility permission (System Settings > Privacy & Security > Accessibility).
//
//   hid --pid <app pid> move X Y | click X Y | rclick X Y | drag X1 Y1 X2 Y2 | scroll DY
//   hid --pid <app pid> key <return|escape|down|up|delete|tab|a|w|comma> [cmd] [shift]
//   hid --pid <app pid> text "..."
//   hid --pid <app pid> activate | check | wait <seconds> | watch <recorder pid>
//
// Points are global screen points with the origin at the top left, as Electron gives them.
// Every command stops with exit 3 when the app is not in front. It checks again before each press, key
// and scroll step. macOS cannot join the check and the event, so a switch in the same instant can
// still send that one event to another app.
// Exit codes: 0 done, 2 no Accessibility permission, 3 the app is not in front, 64 usage error.
import AppKit
import ApplicationServices
import Foundation

var args = Array(CommandLine.arguments.dropFirst())
var pid: pid_t = 0
if args.first == "--pid", args.count > 1 { pid = pid_t(args[1]) ?? 0; args.removeFirst(2) }

func fail(_ message: String, _ code: Int32) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(code)
}
guard AXIsProcessTrusted() else { fail("hid: the terminal has no Accessibility access", 2) }
// NSWorkspace updates the front app only while the run loop runs, so loops wait with this.
func spin(_ seconds: Double) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }

// `activate` brings the app to the front; every other command needs it in front already.
if args.first == "activate" {
  NSRunningApplication(processIdentifier: pid)?.activate(options: [.activateAllWindows])
  for _ in 0..<40 where NSWorkspace.shared.frontmostApplication?.processIdentifier != pid { spin(0.05) }
  exit(NSWorkspace.shared.frontmostApplication?.processIdentifier == pid ? 0 : 3)
}
func isFront() -> Bool { NSWorkspace.shared.frontmostApplication?.processIdentifier == pid }
// `wait <seconds>` gives the user time to bring the app to the front. It changes nothing.
if args.first == "wait", args.count > 1, let seconds = Double(args[1]) {
  let end = Date().addingTimeInterval(seconds)
  while !isFront() && Date() < end { spin(0.1); usleep(50_000) }
  exit(isFront() ? 0 : 3)
}
// `watch <pid>` stops that process (the screen recorder) as soon as the app leaves the front,
// so the recording never shows another app. It ends when that process ends.
if args.first == "watch", args.count > 1, let recorder = pid_t(args[1]) {
  while kill(recorder, 0) == 0 {
    if NSWorkspace.shared.frontmostApplication?.processIdentifier != pid {
      kill(recorder, SIGINT)
      fail("hid: the app left the front (front: \(NSWorkspace.shared.frontmostApplication?.localizedName ?? "?")): recording stopped", 3)
    }
    spin(0.1)
  }
  exit(0)
}
// A drag holds the button, so a stop in the middle releases it first.
var release: (() -> Void)?
func requireFront() {
  if pid == 0 || isFront() { return }
  release?()
  fail("hid: the app is not in front (front: \(NSWorkspace.shared.frontmostApplication?.localizedName ?? "?"))", 3)
}
requireFront()
if args.first == "check" { exit(0) }

func post(_ event: CGEvent?) { event?.post(tap: .cghidEventTap) }
func location() -> CGPoint { CGEvent(source: nil)!.location }
// The run loop must run for a fresh front app. It can return early, so sleep for the rest.
func pause(_ ms: Double) {
  let end = Date().addingTimeInterval(ms / 1000)
  spin(ms / 1000)
  usleep(useconds_t(max(0, end.timeIntervalSinceNow) * 1_000_000))
}
func number(_ index: Int) -> Double {
  guard index < args.count, let value = Double(args[index]) else { fail("hid: missing number", 64) }
  return value
}
func mouse(_ type: CGEventType, _ point: CGPoint, _ button: CGMouseButton = .left) {
  let event = CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: point, mouseButton: button)
  // A press with no click count is not a click for the app. Each press is a single click.
  if [.leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .leftMouseDragged].contains(type) {
    event?.setIntegerValueField(.mouseEventClickState, value: 1)
  }
  post(event)
}

// A person's hand speeds up and slows down, so the cursor eases in and out.
func glide(to target: CGPoint, as type: CGEventType = .mouseMoved, button: CGMouseButton = .left) {
  let start = location()
  let distance = hypot(target.x - start.x, target.y - start.y)
  let steps = max(1, Int(min(900, max(220, distance * 0.9)) / 8))
  for step in 1...steps {
    let t = Double(step) / Double(steps)
    requireFront()
    let e = t < 0.5 ? 4 * t * t * t : 1 - pow(-2 * t + 2, 3) / 2
    mouse(type, CGPoint(x: start.x + (target.x - start.x) * e, y: start.y + (target.y - start.y) * e), button)
    pause(8)
  }
}

let keyCodes: [String: CGKeyCode] = [
  "return": 36, "escape": 53, "down": 125, "up": 126, "right": 124, "left": 123,
  "delete": 51, "tab": 48,
  "a": 0, "w": 13, "comma": 43,
]
func key(_ code: CGKeyCode, _ flags: CGEventFlags = []) {
  requireFront()
  for down in [true, false] {
    let event = CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: down)
    event?.flags = flags
    post(event)
    pause(12)
  }
}

switch args.first ?? "" {
case "move":
  glide(to: CGPoint(x: number(1), y: number(2)))
case "click", "rclick":
  let right = args[0] == "rclick"
  let point = CGPoint(x: number(1), y: number(2))
  glide(to: point)
  pause(120)
  requireFront()
  mouse(right ? .rightMouseDown : .leftMouseDown, point, right ? .right : .left)
  pause(70)
  mouse(right ? .rightMouseUp : .leftMouseUp, point, right ? .right : .left)
case "drag":
  glide(to: CGPoint(x: number(1), y: number(2)))
  pause(150)
  requireFront()
  mouse(.leftMouseDown, location())
  release = { mouse(.leftMouseUp, location()) }
  pause(120)
  glide(to: CGPoint(x: number(3), y: number(4)), as: .leftMouseDragged)
  pause(120)
  mouse(.leftMouseUp, location())
case "scroll":
  // Positive moves the content down, as a wheel turned up does.
  let total = number(1)
  let steps = 12
  for _ in 0..<steps {
    requireFront()
    post(CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1,
                 wheel1: Int32(total / Double(steps)), wheel2: 0, wheel3: 0))
    pause(25)
  }
case "key":
  guard args.count > 1, let code = keyCodes[args[1]] else { fail("hid: unknown key", 64) }
  var flags: CGEventFlags = []
  if args.contains("cmd") { flags.insert(.maskCommand) }
  if args.contains("shift") { flags.insert(.maskShift) }
  key(code, flags)
case "text":
  guard args.count > 1 else { fail("hid: missing text", 64) }
  for character in args[1] {
    if character == "\n" { key(36) } else {
      requireFront()
      let units = Array(String(character).utf16)
      for down in [true, false] {
        let event = CGEvent(keyboardEventSource: nil, virtualKey: 0, keyDown: down)
        // No modifier: a Command shortcut just before must not turn the letters into shortcuts.
        event?.flags = []
        event?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
        post(event)
      }
    }
    pause(40 + Double.random(in: 0...45))
  }
default:
  fail("hid: unknown command \(args.first ?? "")", 64)
}
