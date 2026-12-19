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
