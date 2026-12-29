---
id: E2EESEARCH-QA-011
title: The history depth starts at 1 month
platforms: [macos, windows, linux]
priority: regression
qase:
  suite: E2EE local search
  priority: medium
  severity: minor
  status: actual
  automation: manual
  qase_id: null
requires: [e2eesearch_qa_001_passed, desktop_build_with_pull_request_3832]
test_links: []
expected_result: The setting refuses 0 and keeps its last value, and its text does not mention 0.
---

# The history depth starts at 1 month

## Review Basis

- Comparison range: RocketChat/Rocket.Chat.Electron#3832.
- Changed surface: The field `History depth (months)` in `App settings` > `Encrypted message search`.
- User-visible risk: The user sets 0 to index only new messages, but the app still indexes 1 month.
- Hypothesis: The field accepts 1 and larger numbers only.
- Smallest useful proof: Local UI repro. `settingsStore.main.spec.ts` covers a saved 0.

## Steps

| Step | Action | Test data | Expected result | Agent action |
| --- | --- | --- | --- | --- |
| 1 | Press Command+, (macOS) or Ctrl+, (Windows, Linux). In the left list of the `App settings` window, click `Encrypted message search`. Scroll down to `Indexing of old messages` and read the text below `History depth (months)`. |  | The text gives the default of 12 months. It does not say that 0 indexes only new messages. | Capture the text. |
| 2 | Click in the field below that text, select its value, type `0` and press Tab. | `0` | The field goes back to its last value, for example `12`. | Type 0 and read the value after the field loses the focus. |
| 3 | Type `1` in the same field and press Tab. Click `General` in the left list, then click `Encrypted message search` again. | `1` | The field shows `1`. | Read the saved value. |
| 4 | Type `12` in the field and press Tab, to restore the default. | `12` | The field shows `12`. | Restore the value. |

## Evidence

- Screenshot of the field after steps 2 and 3.

## Failure Signals

- The field keeps `0`.
- The text still says that 0 indexes only new messages.
