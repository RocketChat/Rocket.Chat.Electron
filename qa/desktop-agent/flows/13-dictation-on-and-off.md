---
id: AGENT-QA-013
title: Turn dictation on, use it and turn it off
platforms: [macos, windows]
priority: release
qase:
  suite: Desktop agent
  priority: high
  severity: major
  status: actual
  automation: manual
  qase_id: null
requires: [installed_branch_build, developer_mode_on, apple_silicon_or_windows_x64, microphone, huggingface_reachable]
test_links: []
expected_result: Dictation puts the spoken words in the message field only when it is on and a model is downloaded, and works without a network after the download.
---

# Turn dictation on, use it and turn it off

## Review Basis

- Comparison range: `dev` to `feat/desktop-agent`. This is a partial surface
  review of the release risks.
- Changed surface: `Dictation` section of App settings, model download, shortcut in text fields.
- User-visible risk: The microphone starts when the user did not ask for it, or the speech leaves the computer.
- Hypothesis: Dictation is off by default and runs on the computer.
- Smallest useful proof: One dictation with the network off.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Click in the message field of a room and press the shortcut. | A profile that never used dictation. Command+Shift+Space on macOS, Ctrl+Shift+Space on Windows | Nothing shows, and the microphone does not start. | Press the shortcut and check the field. |
| 2 | Press Command+, (macOS) or Ctrl+, (Windows). In the left list, click `Dictation` (microphone icon). Turn on `Dictation`. |  | `Shortcut` and `Speech models` show. Each model has a size and `Not downloaded`. | Turn on the switch and read the models. |
| 3 | On the smallest model, click `Download model`. Then select this model. | The model with `Fastest, lowest accuracy` | `Downloading` shows with the progress. Then the model shows `Downloaded` and `In use`. | Download and select the model. |
| 4 | Disconnect the computer from the network. Go to the main window, click in the message field of a room that is open, and press the shortcut. |  | If the system asks for the microphone, allow it. A red label `● Listening…` shows near the field. | Turn off the network and start dictation. |
| 5 | Say one sentence and press the shortcut again. | `This is a test of dictation` | `Transcribing…` shows. Then the text is in the message field. No message is sent. | Speak or play a sound file, and read the field. |
| 6 | Connect the network. Turn off `Dictation` in `App settings`, and press the shortcut in the message field. |  | Nothing shows, and the microphone does not start. | Turn it off and press the shortcut. |
| 7 | Turn on `Dictation`, and click `Remove model` on the downloaded model. |  | The model shows `Not downloaded`. The folder `speech/models` in the user data folder of the app does not have the file. | Remove the model and list the folder. |

## Evidence

- Screenshot of the `Dictation` section after step 3.
- Screenshot of the message field after step 5.

## Failure Signals

- The microphone starts while dictation is off.
- The text is not in the field with the network off.
- The message is sent without the user.
- The section shows on Linux, on an Intel Mac or on Windows arm64.
