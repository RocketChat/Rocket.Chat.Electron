---
name: feature-tour
description: Runs a tour of features in the running Rocket.Chat Desktop dev app on macOS, with real mouse and keyboard input. It records a captioned demo video, or with --guide it makes a step-by-step guide with one screenshot for each step, as Markdown, HTML and PDF. A tour file holds the scenes and serves both outputs. Use it for a demo video, a feature tour or a screen recording of what a branch adds. Use it also for a tutorial, a test guide or a how-to with screenshots.
---

# Feature tour: demo video and step-by-step guide

The engine `skills/feature-tour/scripts/record.mjs` drives the dev app
that `yarn start` runs. It moves the real cursor and types real keys through a
small helper, `skills/feature-tour/scripts/hid.swift`. Hovers, drags and
native menus then work as they do for a person. Input events sent through the
inspector do not open native menus and do not move the cursor in the video.

Each scene shows one feature and a caption under the app window. The caption
band is a window of the app, as wide as the main window. The recording takes in
both windows.

One tour gives two outputs:

- **Video** (default): a captioned MP4, with slow waits played faster, and
  contact sheets for the privacy review.
- **Guide** (`--guide`): one numbered step for each caption, with a
  screenshot of the app window. The engine writes `<out>-guide.md`,
  `<out>-guide.html` and `<out>-guide.pdf`. The dev app prints the PDF, so no
  other browser is necessary. Use the guide for a test guide or a tutorial that
  people read at their own pace.

## Requirements

- macOS, with the dev app running (`yarn start`). The engine talks to the app
  through the inspector on port 9339. See `skills/dev-app-verify/SKILL.md`.
- In System Settings > Privacy & Security, give the terminal that runs the
  engine two permissions. **Accessibility** lets it send the input. **Screen
  Recording** lets it record the video and the screenshots.
- `swiftc` (`xcode-select --install`). A video also needs `ffmpeg`
  (`brew install ffmpeg`).
  The first run builds the input helper into `.localdev/feature-tour/`.
- The workspace of the tour is in the app, with a test account logged in.
- The app shows English. The tours find controls by their English labels.

## Privacy

A video or a guide goes to other people. It must show only test accounts, test rooms
and the feature.

The engine does these steps for each take:

- It opens the home page of the workspace, so no room from before the tour shows.
- It blurs the room list of each workspace.
- It mutes the notifications of the app.
- It puts the window at the left of the screen, away from the macOS banners.
- It refuses a click on the edge of the window or outside it.
- It stops and deletes the recording when another app comes to the front. It
  waits 20 seconds for the app to be in front. Without that, it stops before
  it changes anything.

The engine does not know the panels of a feature. A tour blurs each other list
that can show private names in its `prepare()`, or it closes that panel.

## Procedure

1. Find the tour of the feature in `skills/feature-tour/tours/`. A tour
   for a feature that is not on `dev` yet is on the feature branch. If no tour
   exists, copy `skills/feature-tour/tours/workspaces.mjs` and write the
   scenes (see "Write a tour").
2. Do a dry run. It runs the scenes and does not record:

   ```sh
   node skills/feature-tour/scripts/record.mjs <tour.mjs> --server <host> --dry
   ```

3. Open the start frame (`<out>-start.png`). Make sure that the blurs hide each
   private name.
4. Read the screenshot of each failed scene (`<out>-fail-<scene>.png`). Fix the
   tour or the product, then do step 2 again.
5. Ask the user to keep the mouse and the keyboard free. Then record. Use the
   command of step 2 without `--dry`, or with `--guide` in its place for a
   guide. Use `--scenes` to choose the steps of a guide. Do not touch the mouse
   or the keyboard until the engine prints `done` or `guide`.
6. Review the output:

   - Video: read each contact sheet (`<out>-sheet-NN.png`). A sheet shows one
     frame for each 3 seconds.
   - Guide: read each step screenshot (`<out>-guide-NN.png`). Make sure that
     each one shows the result that its caption names.

   Look for room names, messages of other people, notifications and other
   apps.

7. Send the video or the guide only after the review. For a guide, send the
   PDF.
8. Ask the user before you delete the test items that the tour made, such as
   conversations. The dev app writes to the real profile.

Run `node skills/feature-tour/scripts/record.mjs <tour.mjs> --help` for
the options of the engine and of the tour. The default output folder is
`.localdev/feature-tour/`.

| Exit code | Meaning                                                          |
| --------- | ---------------------------------------------------------------- |
| 0         | The engine made the video or the guide.                          |
| 1         | A scene or the preparation failed. Read the `fail` screenshots.  |
| 2         | Usage error, or a tool is missing.                               |
| 3         | Another app came to the front. The engine deleted the recording. |
| 130       | Ctrl+C stopped the tour. The engine deleted the recording.       |

Ctrl+C stops the tour. The engine restores the app before it stops.

## Write a tour

A tour is an ES module. It exports:

- `scenes` (required): an object of async functions. Each function takes the
  context `t`. The engine runs them in the order of their keys.
- `options`: more command-line options, in the `util.parseArgs` format, with
  `required` and `description` fields.
- `prepare(t)`: makes the start state the same for each take. It runs after
  the engine preparation and before the recording.
- `restore(t)`: undoes what `prepare()` changed. It runs also when
  `prepare()` failed.
- Put code that two tours share in a module in `tours/lib/`, and import it.
- `guide`: the text of the guide around the steps. All fields are optional.
  `title` is the heading. `intro` and `outro` are HTML that comes before and
  after the steps, for example the setup steps that the tour cannot show.
  `sections` maps a scene name to a heading over its steps. `notes` maps a
  caption to a note under its screenshot, for example when the dev profile
  shows a value that is not the default.

The context `t` has these members:

| Member                                                           | Use                                                                                                                                                             |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `t.opt`                                                          | The parsed options, `t.opt.server` and `t.opt.guide` included.                                                                                                  |
| `t.scenes`, `t.runId`                                            | The scenes of this run, and an id (`HH:MM`) for the names of the items that the tour makes.                                                                     |
| `t.main(code)`                                                   | Runs code in the main process, with `win`, `wc`, `workspacePage()` and `settingsWindow()` in scope.                                                             |
| `t.run(where, code)`, `t.ui(code)`                               | Runs code in a renderer: `'main'`, `'page'` (the workspace) or `'settings'`. `t.ui` is `'main'`. The code can use `visible`, `waitFor`, `byLabel` and `byText`. |
| `t.at(where, find, options)`                                     | Returns the screen point of the element that the expression `find` returns. Options: `scroll`, `fx`, `fy`, `dx`, `dy`, `timeout`.                               |
| `t.move`, `t.click`, `t.rclick`                                  | Moves to, clicks or right-clicks that element. Each returns the point.                                                                                          |
| `t.key(name, ...modifiers)`, `t.type(text)`, `t.hid(...)`        | Sends keys, text or another helper command (`drag`, `scroll`).                                                                                                  |
| `t.pickMenuItem(prefix)`                                         | Waits for a native menu, then picks the item whose label starts with `prefix`.                                                                                  |
| `t.label(text)`, `t.exists(find, where)`                         | An expression for a button with this label, and a check that an element exists.                                                                                 |
| `t.caption(text)`, `t.fast(wait)`, `t.sleep(ms)`, `t.step(text)` | Sets the caption, plays a slow wait faster, waits, and writes a log line.                                                                                       |
| `t.clipboard.clear()`, `t.clipboard.read()`                      | Clears and reads the clipboard. The engine puts the user's clipboard back after the tour.                                                                       |

## Rules for scenes

Each rule comes from a take that failed.

- Find a target by its identity, for example the newest code block. Then use
  `{ scroll: true }` to bring it into view. Do not choose a target from the
  visible elements only. When the newest element is below the fold, that
  filter picks an older element.
- Check the result of each action, for example the clipboard after Copy, the
  URL after a link or the field after a menu item. A click alone proves
  nothing.
- Pick each native menu item with `t.pickMenuItem()`. A menu opens with the
  item under the pointer highlighted, so a count of Down keys can pick the
  wrong item. Give a prefix that only one item has: "Add to" picked
  "Add to context" before "Add to To-do".
- Put each slow wait (an answer from a server, a search) in `t.fast()`, and
  tell the viewer in the caption.
- Write each caption as one short sentence about what the viewer sees.
- If a scene works only with special input, such as a URL in a prompt, the
  product has a gap. Fix the product, not the tour. An offset (`fx`, `fy`,
  `dx`, `dy`) that the product needs to act on the right item is the same
  gap. For example, "Add to To-do" took the next message, because the app
  read the click point in the wrong coordinates. Check the result of the
  action, not the click.
- Record with the default settings. If the user's profile has a setting that
  changes a scene, set the default in `prepare()` and put the user's value
  back in `restore()`. Report what the other value breaks as a product issue.
- In `restore()`, use `t.main()` or `t.run()`. Do not use `t.click()`, `t.key()`
  or other input, because it fails when another app is in front.
- Use `t.runId` in the names of the items that the tour makes. Then a scene
  does not pick an item from an earlier run.
- After the action of a caption, wait more than 1 second with `t.sleep()` on
  the result. A guide takes the screenshot of a step at the last such wait,
  before the scene cleans up. Keep a wait after the cleanup at 1 second or
  less. A caption with no long wait gets the screenshot at the next caption.
- A caption that makes sense only in a video, such as a sped-up wait, goes
  under `if (!t.opt.guide)`.

## Troubleshooting

| Symptom                                         | Cause and fix                                                                                                                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `hid: the terminal has no Accessibility access` | Give the terminal the Accessibility permission. Start the terminal again.                                                      |
| The video is black or shows only the desktop    | Give the terminal the Screen Recording permission.                                                                             |
| `The point is outside the window`               | The element is off screen. Use `{ scroll: true }`, or make the layout fit the window.                                          |
| `The menu did not open`                         | The right-click missed its target, or a setting turns the menu off. The engine turns the message context menu on for the tour. |
| `not found: ...`                                | The control is not there. Read the `fail` screenshot of the scene.                                                             |
| `the click ... did not reach the app`           | macOS dropped the press. The engine sent it one more time. If the log shows this often, look for a window that takes focus.    |
