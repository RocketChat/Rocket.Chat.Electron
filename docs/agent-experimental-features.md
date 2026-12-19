# Agent experimental features

Each feature on this page has its own switch in **Settings > Agent >
Experimental features**. A switch that the user never changed is on. When the
user turns a switch off, the agent panel works as it did before the feature.

Each entry gives the switch, what the user sees, how to try the feature, the
commit, the checks that prove it, and the known limits.

## Send while the agent works

- **Switch**: "Send while the agent works" (`queueWhileWorking` in
  `AgentSettings`).
- **What the user sees**: while the agent answers, the Send button stays on
  next to Stop. Send, or Enter, puts the prompt in a "Queued" row above the
  composer and empties the composer. Each row has a button that removes it.
  When the answer ends, the first queued prompt starts by itself. The next
  one starts when that answer ends. Escape in the composer stops the answer.
- **How to try it**: open a conversation, send a prompt, and while the answer
  streams, type a second prompt and press Enter. The "Queued" row shows. When
  the first answer ends, the second prompt goes out.
- **Commits**: `feat(agent): queue a prompt sent while the agent answers`,
  `feat(agent): stop the answer with Escape in the composer`.
- **Checks**: `src/ui/components/AgentView/Composer.spec.tsx` checks Send
  during an answer with the switch on and off, the queued row and its remove
  button, and Escape. `src/ui/components/AgentView/index.spec.tsx` checks that a queued
  prompt starts when the answer ends. With the switch off, Send goes out at
  once, as before.
- **Known limits**:
  - The queue lives in the panel. A reload of the panel or a quit of the app
    drops the queued prompts.
  - Stop ends the answer, so the next queued prompt starts. Remove it first to
    keep it from going out.
  - When a queued prompt cannot start, it goes back first in the queue and the
    panel shows the error. It tries again when the next answer ends, or the
    user removes it and sends it again.

## Undo send

- **Switch**: "Undo send" (`undoSend` in `AgentSettings`).
- **What the user sees**: after a click on Send on a message card that the
  agent wrote, the buttons change to "Sending in 5 seconds" and Undo. Undo
  gives the card back with its text, and nothing goes out. After 5 seconds,
  the message goes out once, and the card shows "Sending…" and then "Sent".
- **How to try it**: ask the agent to write a message to your own direct
  message room. Click Send on the card, then click Undo. Click Send again
  and wait 5 seconds.
- **Commits**: `feat(agent): undo the send of a message card for 5 seconds`.
- **Checks**: `src/ui/components/AgentView/ProposalRow.spec.tsx`, with fake
  timers: Undo within 5 seconds sends nothing and gives back the Send button,
  the message goes out once after 5 seconds, and a card that leaves the
  screen during the 5 seconds still sends once. The older specs of the file
  run with the switch off and send at once, as before.
- **Known limits**:
  - The wait lives in the card. When the card leaves the screen during the 5
    seconds (another conversation, a closed panel), the message goes out at
    once. When the app quits or the window reloads during the 5 seconds, the
    message does not go out, and the card shows Send again.
  - Only the card that the user clicked shows Undo. The same card in the
    other agent window shows Send during the 5 seconds.
  - A send that the agent makes by itself (the "Let the agent send messages"
    switch) has no Undo.

## Choose agent notifications

- **Switch**: "Choose agent notifications" (`notificationChoice` in
  `AgentSettings`). It shows the choice "Only when it needs me"
  (`notifyOnlyWhenNeeded`, off by default).
- **What the user sees**: the app already tells the user, with a desktop
  notification, when a turn has its answer ("Answer ready"), waits for a
  permission or cannot finish, while the user does not look at that
  conversation in a focused window. A click opens the agent panel on that
  conversation. With "Only when it needs me" on, "Answer ready" does not
  come. The permission and failure notifications still come.
- **How to try it**: in Settings > Agent > Experimental features, turn on
  "Only when it needs me". Send a short prompt and move to another app
  before the answer ends: no notification comes. Ask for a tool that needs
  your permission: "The agent needs your permission" comes.
- **Commits**: `feat(agent): let the user mute the answer-ready notification`.
- **Checks**: `src/agent/main/activity.main.spec.ts` (`wantsTurnNotice`):
  all three notices with no choice, no "answered" notice with "Only when it
  needs me", and all three again when the switch is off.
- **Known limits**:
  - The choice applies to all conversations.
  - It has no sound setting and no "Never" option.
