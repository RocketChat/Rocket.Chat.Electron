# Agent experimental features

Each feature on this page, except the list "What the agent remembers", has its
own switch in **Settings > Agent > Experimental features**. A switch that the
user never changed is on, unless its entry says that it is off by default. When
the user turns a switch off, the agent panel works as it did before the feature.

Each entry gives the switch, what the user sees, how to try the feature, the
commit, the checks that prove it, and the known limits.

## Send while the agent works

- **Switch**: "Send while the agent works" (`queueWhileWorking` in
  `AgentSettings`).
- **What the user sees**: while the agent answers, the Send button stays on
  next to Stop. Send, or Enter, puts the prompt in a "Queued" row above the
  composer and empties the composer. Each row shows its prompt, an Edit
  button, and a "Remove from queue" button. On hover or keyboard focus, the
  row also shows its place ("1 of 2"), up and down arrows that move it in
  the queue, and "Send now". Tab still reaches these controls. A row whose text is cut, or that has more than
  one line, shows an arrow that opens the full prompt (a click on the text
  does the same). Edit puts the prompt in the composer, and the row stays in
  its place as "Editing in the composer" with a Cancel button. That prompt
  does not start while it is edited. Send puts the changed text back in the
  same place during an answer, or sends it at once when no answer runs.
  Cancel leaves the queued prompt as it was. When the edit ends, with Send,
  with Cancel or with a switch to another conversation, the composer gets back
  what it held before Edit. One line under the rows says that the first starts when
  the answer ends and that Esc stops the answer. When the answer ends, the
  first queued prompt starts by itself. The next one starts when that answer
  ends. Escape in the composer stops the answer. Stop or Escape also pauses
  the queue: the queued prompts stay, a "Paused" line with a "Resume queue"
  button shows above them, and the hint says that nothing starts until you
  resume the queue or send. Resume queue starts the first queued prompt. Send
  puts the new prompt last in the queue and starts the first one. When you
  remove the last queued prompt, the pause ends. "Send now" on a queued row
  starts that prompt before the others. During an answer, it stops the
  answer first, and the other queued prompts stay in their order and go on
  when that prompt's answer ends. In a paused queue, it starts that prompt,
  and the others wait until you resume the queue or send. The queue is saved
  with its conversation. After a reload of the panel or a quit of the app, the
  prompts are back in their order, and the queue is paused, so nothing goes
  out by itself. When the panel and the agent window show the same
  conversation, the one where the queue started runs it, also after a change
  in the other one. The other one shows it as paused until you resume it
  there. Stop or Send now in one of them holds the queue in the other one.
- **How to try it**: open a conversation, send a prompt, and while the answer
  streams, type a second prompt and press Enter. The "Queued" row shows. When
  the first answer ends, the second prompt goes out.
- **Commits**:
  `feat(agent): queue a prompt sent while the agent answers`,
  `feat(agent): stop the answer with Escape in the composer`,
  `feat(agent): edit and read a queued prompt before it starts`,
  `feat(agent): reorder queued prompts and edit one in its place`,
  `feat(agent): hold the queue after Stop until Resume or the next Send`,
  `feat(agent): send a queued prompt now`,
  `feat(agent): show queued-row place, move and Send now on hover or focus`,
  `fix(agent): say that Send now on a queued prompt stops the answer`,
  `fix(agent): name the prompt that Send now sent in the stop line`,
  `fix(agent): name the queue key that the feature map lists`,
  `test(agent): expect the sent-now slot in the cancel call of another user's conversation`,
  `feat(agent): keep queued prompts after a reload or a quit`.
- **Checks**: `src/ui/components/AgentView/Composer.spec.tsx` checks Send
  during an answer with the switch on and off, the queued rows with their
  place, Edit and remove buttons, the full-text toggle and its arrow (only on
  a cut or multi-line row), the move arrows (none past either end), the
  editing row with Cancel, the hint line, and Escape.
  `src/ui/components/AgentView/useQueuedPrompts.spec.tsx` checks the new order
  after a move and that an edited prompt is held while the others start. It
  also checks that a new view shows the saved prompts in order and paused,
  without a removed one, and shows none with the switch off.
  `src/agent/main/store.main.spec.ts` checks that the queue survives a new
  start and is deleted with its conversation, and
  `src/agent/main/index.main.spec.ts` that a queued prompt that two views
  start goes out once.
  `src/ui/components/AgentView/index.spec.tsx` checks that a queued prompt
  starts when the answer ends, that an edited prompt keeps its place, that
  Cancel gives back the earlier composer text, and that Send during an answer
  puts the changed text in the same place. It also checks that Stop holds the
  queue, that Resume queue starts the first prompt, and that Send after Stop
  starts the first prompt and queues the new one. It checks that Send now
  stops the answer and starts that prompt next, and that the others stay
  queued. It also checks that Send now in a paused queue starts only that
  prompt.
  `src/ui/components/AgentView/QueuedPrompts.spec.tsx` checks the Paused line,
  its hint and Resume queue, and that each row but the edited one offers Send
  now. With the switch off, Send goes out at once, as
  before.
- **Known limits**:
  - The saved queue is plain text in the conversation database on this
    device, like the conversation itself. It is deleted with its conversation.
  - After a restart, nothing in the conversation list marks a conversation
    that has queued prompts. They show when you open it.
  - Stop holds the queue. The queued prompts wait until Resume queue or the
    next Send.
  - Send now stops the answer and then starts the prompt. It does not add the
    prompt to the running answer. The stopped answer shows "You stopped the
    answer to send:" and the start of that prompt (at most 60 characters,
    on one line). A narrow panel cuts the line with an ellipsis, and its
    tooltip shows all of it. A plain Stop still shows "You stopped the
    answer".
  - The composer edits one queued prompt at a time. A switch to another
    conversation ends the edit, and the prompt stays queued as it was.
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
- **Commits**:
  `feat(agent): undo the send of a message card for 5 seconds`,
  `fix(agent): keep the first Send and strict question answers`.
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
  - A send that the agent makes by itself (the "Send messages"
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

## Follow-ups

- **Switch**: "Follow-ups" (`followUps` in `AgentSettings`).
- **What the user sees**: the Skills menu of the composer has
  `/follow-ups`. It lists the messages of the last 7 days that mention the
  user and that the user did not answer yet: who asks, what they need, the
  room and a link to the message. The agent then writes a reply for each of
  the first three, on message cards. Nothing goes out until the user clicks
  Send on a card.
- **How to try it**: type `/` in the composer, pick `follow-ups` and send.
- **Commits**: `feat(agent): list the mentions that wait for an answer`.
- **Checks**: `src/agent/main/followUps.main.spec.ts` checks the filter: a
  later answer of the user in the room, in the same thread or in a thread
  that the mention started removes a mention; an answer before it, an answer
  in another thread, and messages of other people do not. Mentions older
  than 7 days, the user's own messages and system messages are left out. It
  also checks that the skill and the `get_follow_ups` tool are there with
  the switch on or absent, and gone with it off.
  `src/agent/main/skills.main.spec.ts` lists the new skill.
- **Known limits**:
  - Only direct mentions (`@username`) count. `@here`, `@all` and messages
    in a direct message room without a mention do not.
  - An answer counts only when the user wrote a message. A reaction does not.
  - The app reads the mentions of the 10 rooms that changed last in the 7
    days, and the user's own messages in at most 8 rooms with mentions. A
    workspace allows 10 such reads a minute by default. The agent says how
    many rooms it did not check: the rooms past these limits and the rooms
    whose read or search the workspace refused.
  - A session that started with the switch off has no tool until a new
    conversation starts.

## Questions with options

- **Switch**: "Questions with options" (`askQuestions` in `AgentSettings`).
- **What the user sees**: when Claude Code asks the user to choose, the
  question shows on a card above the composer, so it stays in view while
  the agent waits. The card shows the question once and each option with a
  round mark, a number key cap and its description. A click on an option,
  or its number key (1-9) when no text field has focus, marks the option
  and answers, and the agent goes on in the same turn. Alt with the number
  works in a text field. A Skip button leaves the question unanswered, and
  the arrow at the start of the card folds it to the question line. When
  the agent takes a typed answer, the card says so, and the composer's Send
  button becomes Answer: the text in the composer goes to the question, not
  to a new prompt. Stop still ends the turn. When the agent asks several
  questions at a time, the card shows '1 of 2' and a Previous button; a
  question that the user goes back to shows its earlier answer as picked,
  with a Next button that keeps it. The answered question stays in the
  transcript as "Answered: <option>", once, with the last answer.
- **How to try it**: with Claude Code, send "Ask me to pick one of 3 options
  with your question tool, then say which one I picked."
- **Commits**:
  `feat(agent): answer the agent's questions on option cards`,
  `feat(agent): dock the agent's question above the composer`,
  `feat(agent): step through the agent's questions and answer from the composer`,
  `fix(agent): keep the first Send and strict question answers`.
- **Checks**: `src/agent/main/manager.main.spec.ts` sends a question form
  like the Claude adapter: with the switch on or absent, a card with the
  options shows and a click on Beta ends the same turn with "You chose
  Beta"; with the switch off, the app does not offer forms and the agent
  asks in its answer text. `src/agent/main/questions.main.spec.ts` checks
  several questions, a multi-select, Skip, a withdrawn card and a form that
  a click cannot answer, option descriptions, typed answers, and Previous
  and Next with the earlier answer.
  `src/ui/components/AgentView/QuestionCard.spec.tsx` checks the docked card:
  the question once, marks, key caps and descriptions, number keys, Skip,
  folding, '1 of 2' with Previous and Next, and that the transcript leaves
  out the docked question and keeps one answer for each question.
  `src/ui/components/AgentView/index.spec.tsx` checks that the composer
  text answers a waiting question in the same turn.
  `src/ui/components/AgentView/PermissionRow.spec.tsx` checks the answered
  card.
- **Known limits**:
  - A multi-select question takes one option per click.
  - A typed answer goes only to an agent that offers an "Other" field
    (Claude Code does). For other forms Send stays a new prompt.
  - The answer to the last question goes to the agent at once: there is
    no Previous after it.
  - Codex does not use this path: its questions stay as before.
  - A conversation whose agent started with the switch off keeps the old
    behavior until its agent starts again.

## Try again after a failed answer

- **Switch**: "Try again after a failed answer" (`retryFailedAnswers` in
  `AgentSettings`). It is on by default.
- **What the user sees**: when the last answer fails because of the
  connection, a usage limit, the selected model or an error of the agent, its
  message has a Try again button. One click sends the same prompt again, with
  its links, images, mentions and open room. A second click sends nothing.
- **Selected model**: when the agent cannot use the selected model, the
  message also has Choose a model, which opens the model menu of the composer.
  Try again then uses the new model.
- **No button**: an older failure, a failure that the same prompt cannot get
  past (login, workspace, working folder, a question that is too long), and a
  run that a schedule, the morning brief or a watch started.
- **With the switch off**: the message has only its text and Details, and the
  user sends the message again by hand.
- **How to try it**: ask the agent something, and end its process during the
  answer. Click Try again.
- **Commits**: `feat(agent): try a failed answer again with one click`.
- **Checks**: `src/ui/components/AgentView/TranscriptLog.spec.tsx` checks each
  kind of failure, the last failure only, and the switch.
  `src/ui/components/AgentView/index.spec.tsx` checks the prompt that goes out
  and a double click. `src/agent/main/manager.main.spec.ts` checks the mark on
  the runs that the app starts.
- **Known limits**: the prompt shows a second time in the conversation. A run
  that the app started before this feature has no mark, so its failure shows
  the button.

## Continue cut answers

- **Switch**: "Continue cut answers" (`resumeTurns` in `AgentSettings`).
- **What the user sees**: when the app quits, crashes or restarts during an
  answer, the conversation shows a warning notice at the next start. It says
  if the app quit or stopped unexpectedly, and when. The notice has two buttons.
  Continue asks the agent to finish the answer in the same conversation.
  Dismiss keeps the answer as it is. After either one, the notice becomes a
  plain line of history. Until then, the conversation list shows "Answer
  cut off" on that conversation, also after another restart. The buttons
  show only while nothing came after the cut answer and no answer runs.
  At the start, one notice above the agent view lists every cut answer
  ("2 answers cut off"). It says the cause and the time once, then gives
  one line per answer: the conversation title and the prompt that the user
  sent (only the title when the title is that prompt). Open shows the
  conversation with only its own notice. Resume all continues each answer.
  Dismiss keeps all the answers as they are and clears their marks, as each
  conversation's Dismiss does.
- **How to try it**: send a prompt that takes some time, quit the app
  during the answer, and start it again. The conversation list marks the
  conversation. Open it and click Continue or Dismiss.
- **Commits**: `feat(agent): continue an answer that the app closed during`,
  `feat(agent): mark a cut answer in the list and let the user dismiss it`,
  `feat(agent): list every cut answer at start, with its cause and time, and resume them all`,
  `feat(agent): name each cut answer by its prompt and say the cause once`,
  `fix(agent): name an answer cut again by the prompt of the user`.
- **Checks**: `src/agent/main/manager.main.spec.ts` quits during a turn
  that waits for the user: with the switch on or absent, the next start
  shows one note, and a new turn in the same conversation answers; a
  finished turn leaves no note; with the switch off, no note shows.
  `src/ui/components/AgentView/TranscriptLog.spec.tsx` checks that the
  notice with Continue and Dismiss shows only on the last cut turn, not
  during an answer, and not with the switch off or after Dismiss, and that
  each click calls its action. `src/agent/main/activity.main.spec.ts` keeps
  the cut mark across a restart and clears it when a turn runs.
  `CutNotice.spec.tsx` checks one cause line, the title and prompt rows,
  and that no answer text shows. `AgentView/index.spec.tsx` checks Resume
  all, that Open hides the start notice, that its Dismiss clears each cut
  mark, and that no notice shows with the switch off.
  `src/agent/main/index.main.spec.ts` drops a saved cut mark when the
  switch is off. `ConversationRow.spec.tsx` checks the "Answer cut off"
  mark.
- **Known limits**:
  - The app keeps the list of turns in progress, not their text. The
    Continue prompt asks the agent to go on from what its session holds.
  - A reload of the window alone does not cut an answer: the answer runs in
    the main process and goes on.
  - A turn that the app started by itself, such as the morning brief, also
    gets the note.
  - A change of the switch applies at the next start of the app.
  - The start notice gives the cause and time of the latest cut. A cut
    answer that an earlier run left and that the user did not dismiss shows
    under that line too.

## Resume cut answers on start

- **Switch**: "Resume cut answers on start" (`resumeOnStart` in
  `AgentSettings`). Off by default. It shows under "Continue cut answers",
  only while that switch is on.
- **What the user sees**: when the app quits or crashes during an answer, the
  next start asks the agent to finish it, with no click. The conversation
  shows "Resumed 1 answer." before the new answer. Some answers keep the
  notice of "Continue cut answers" and wait for a click: an answer of Grok,
  which never asks before it uses a tool; a run that nobody watches
  (scheduled task, morning brief or watch), which would come back with the
  user's own access; and an answer that is cut again after the app resumed
  it, so a crash does not repeat at each start.
- **How to try it**: turn the switch on, send a prompt that takes some time,
  quit the app during the answer, and start it again. Open the conversation.
- **Commits**: `feat(agent): resume cut answers when the app starts`.
- **Checks**: `src/agent/main/resumeOnStart.main.spec.ts` checks both switch
  states, one resume per answer, the wait for the workspace, and that nothing
  starts after the user acts first or the app quits.
  `src/agent/main/index.main.spec.ts` checks both switch states from the
  start of the app. `src/agent/main/manager.main.spec.ts` checks which
  answers need a click, and that the user's message goes out once.
  `AgentView/index.spec.tsx` checks that a queue that Stop holds stays held.
  `AgentSection.spec.tsx` and `TranscriptLog.spec.tsx` check the switch and
  the note. Dev app on macOS with Claude Code: a restart during an answer,
  with the switch on, on again (cut again) and off.
- **Known limits**:
  - The app waits up to 5 minutes for the workspace to load with the same
    user logged in and the computer online. After that, the notice stays.
  - The resumed answer runs with the access mode of its conversation. A
    question about a tool waits for the user.
  - Pause all and quiet hours do not hold it, because the user started the
    answer.
  - Checked in the running app only on macOS with Claude Code, not with Codex
    or OpenCode, and not on Windows or Linux.

## Scheduled tasks

- **Switch**: "Scheduled tasks" (`scheduledTasks` in `AgentSettings`; the
  tasks are in `scheduledTaskList`).
- **What the user sees**: below the switch, a list of tasks. Each task is a
  prompt or a `/skill`. Its row shows a short name (the first line of the
  prompt), its days and time, its next run and its last run with the result
  (Running, Answered or Failed). The row has Run now, Pause (Resume), Edit and
  Delete, Open conversation when the task ran, and Show instructions when the
  prompt is longer than its name. Below the list, "Schedule a task" opens a
  form that adds a task: the prompt, the time, the repeat and the days
  (Monday to Friday at first). The repeat is "Once a day" (the default) or
  every 1, 2, 4 or 8 hours (`everyHours` on the task). A repeating task starts
  at its time and again after each period until midnight, and its row shows
  "every N hours from" that time. The form closes on Cancel or after Add. Edit
  opens the same form in the place of the row, with the values of the task.
  Save keeps the task and its last run, and Cancel changes nothing. A new time,
  repeat or day counts from the moment of Save: a start that already passed
  today does not run. At its time, the
  app opens a new conversation that runs the task with nobody watching, and
  the turn notification shows when the answer ends. A conversation that a task
  started shows a clock mark in the list and in its header. With the switch
  off, the list, the last runs and the marks do not show.
- **Check-ins**: the form has a box "Check-in: read my unread mentions and
  notify me only when something is urgent" (`onlyUrgent` on the task, off by
  default). A check-in adds a fixed step to its prompt: read the unread
  mentions and direct messages, and end the answer with the line
  `URGENT: yes` or `URGENT: no`. Only `URGENT: yes` gives a notification ("A
  check-in found something urgent"). Any other answer gives no notification
  and a line in the log, and the last run shows "Nothing urgent, no
  notification" ("Urgent, you were notified" for an urgent one). A failure
  still notifies. Each row has the box "Check-in: notifies only when
  something is urgent", so a task becomes a check-in or stops being one
  without a new task. With the box off, the task notifies each answer, as
  before.
- **How to try it**: add a task with a short prompt and a time one or two
  minutes ahead, on today. Wait for the conversation, or click Run now. For a
  check-in, tick its box and click Run now. For a repeat, choose "Every hour"
  with a time a minute ahead, and read the next run after the first one.
- **Commits**:
  `feat(agent): run the user's scheduled tasks at their time`,
  `feat(agent): show each scheduled task's last run and mark the conversations it started`,
  `feat(agent): show the next run of each scheduled task`,
  `feat(agent): open the scheduled task form from a Schedule a task button`,
  `feat(agent): notify a check-in only when its answer is urgent`,
  `feat(agent): repeat a scheduled task every few hours`,
  `fix(i18n): add the pt-BR many forms of the hourly schedule texts`,
  `feat(agent): say when no scheduled task exists and why Add task is off`,
  `feat(agent): edit a scheduled task`.
- **Checks**: `src/agent/main/brief.main.spec.ts` (`dueTasks`): a task is
  due once a day, on its days, at its time or later; not while it is paused,
  not on the day it was added after its time, and never with the switch off.
  A task every N hours is due once at each start; the starts missed while
  the app was closed run once; a start inside the quiet hours waits and runs
  once when they end.
  `src/agent/main/index.main.spec.ts` ("scheduled tasks"): Run now opens a
  conversation that runs the task unattended; with fake timers, the minute
  check starts a due task once, skips a paused one and keeps when it ran, and
  starts nothing with the switch off. The same spec gives the last run of
  each task with its result, and no runs or marks with the switch off.
  `src/agent/main/store.main.spec.ts`: the store keeps the task that started
  a conversation. `AgentScheduledTasks.spec.tsx`: the last run and Open
  conversation, the short name and Show instructions, Pause and Delete with
  text, and the add form that stays closed until "Schedule a task" and
  closes on Cancel or after Add. Edit shows the values of the task, keeps its
  id, moves `since` only when the schedule changes, and changes nothing on
  Cancel. `AgentSection.spec.tsx`: "Schedule a task"
  shows with the switch on and hides with it off. `ConversationRow.spec.tsx`: the clock mark.
  Check-ins: `brief.main.spec.ts` (`isUrgentAnswer`) reads only the last
  line; `index.main.spec.ts` ("check-ins"): Run now adds the check-in step to
  an unattended (read-only) turn, an urgent answer notifies, a non-urgent
  answer is silent with a log line and the run result `quiet`, and a task
  with the box off or the switch off notifies as before.
  `AgentScheduledTasks.spec.tsx`: the box adds `onlyUrgent`, the row box
  turns it on and off, the row shows the quiet result, the repeat adds
  `everyHours` and shows in the schedule line, and `nextRun` gives the next
  start of a repeating task.
- **Known limits**:
  - A task runs with the agent of the morning brief: the default agent when it
    asks before it acts. Its workspace is in "Choose the workspace of a
    scheduled task".
  - Its agent only reads. What it proposes waits on a card for the user.
  - Each run gets the current date and time in its prompt, so that it does not
    ask to run a shell command for them. Any other shell command still waits
    for the user's permission.
  - A task does not run while the computer sleeps or the app is closed. It
    runs at the next check that same day when the app opens later.
  - A repeating task stops at midnight and starts again at its time on its
    next day. Starts that the app missed run once, not once for each.
  - The agent decides what is urgent. An answer without the last line counts
    as not urgent, so a check-in fails toward silence.

## Choose the workspace of a scheduled task

- **Switch**: "Choose the workspace of a scheduled task" (`taskWorkspace` in
  `AgentSettings`; the choice is `workspaceUrl` on the task). It is on by
  default.
- **What the user sees**: with two or more connected workspaces, the form of a
  scheduled task has a Workspace menu, and the row of each task says "Runs in"
  and the workspace. The task runs there at its time and with Run now. The menu
  starts with the first connected workspace. Two workspaces with the same name
  also show their URL.
- **A disconnected workspace**: the task waits and never runs in another
  workspace. Its row says which workspace is not connected, shows no next run,
  and Run now is off. Edit offers the connected workspaces, also when only one
  is left.
- **Tasks from before this feature**: a task with no chosen workspace runs in
  the first connected one, as before. Save in the Edit form keeps the workspace
  that the form shows.
- **With one connected workspace**: the menu and the "Runs in" line do not show.
- **With the switch off**: each task runs in the first connected workspace. The
  saved choices stay and apply again with the switch on.
- **How to try it**: connect the agent to two workspaces, add a task for the
  second one and click Run now. The conversation opens in the second workspace.
- **Commits**: `feat(agent): choose the workspace of a scheduled task`.
- **Checks**: `src/agent/main/index.main.spec.ts` ("with two workspaces"): Run
  now and the schedule start in the chosen workspace, a task with no choice
  starts in the first one, a task with a disconnected workspace starts nowhere
  and starts after a new connection, and both switch states.
  `AgentScheduledTasks.spec.tsx` ("AgentScheduledTasks workspace"): the menu,
  the row and Edit. `AgentSection.spec.tsx`: the switch.
- **Known limits**:
  - A start that waits for its workspace runs when the agent connects again on
    the same day. On a later day, the task runs at its next start.
  - The row knows only whether the agent is connected. When the user is logged
    out of the workspace, or it does not load, the task also waits, but the row
    does not say so.
  - A task that was added with one connected workspace has no chosen workspace,
    so it follows the first connected one.
  - Not checked in the running app.

## Starter routines for scheduled tasks

- **Switch**: "Starter routines for scheduled tasks" (`scheduledTaskStarters` in
  `AgentSettings`, on when absent).
- **What the user sees**: the add form of a scheduled task ("Schedule a task")
  offers three starters above its prompt, under the line "Start from a
  routine": End-of-day wrap (weekdays at 17:00), Weekly highlights (Friday at
  16:00) and Recap of chosen rooms (every day at 09:00). A click fills in the
  prompt, the days and the time. Nothing is saved: the user still edits all
  three and clicks Add. Each starter has one line under its button that says
  what it does and when it runs. The prompt is a multi-line field, in the add
  form and the Edit form, that grows up to 12rem and then scrolls. Enter adds a
  line and saves nothing. The recap prompt has a place in brackets, "[room
  names here, separated by commas]", where the user writes the rooms. The click
  selects that place, so the next key replaces it. While the prompt still holds
  that place, Add is disabled and a line under the field asks for the room
  names. The check reads the brackets of the recap prompt in the app language.
  The starters show only while the prompt is empty, so a click never replaces
  typed text. Clearing the prompt shows them again. The Edit form does not offer
  them. The prompts only read and propose; none asks the agent to send. With the
  switch off, the prompt stays the one-line field in both forms, and the room
  check is off.
- **How to try it**: open Schedule a task, read the line under each starter and
  click each one. Check the prompt, the days and the time, change one, and
  click Add. Then clear the room names in the recap prompt: Add turns off until
  the room names are written. Then turn the switch off: the form opens with an
  empty prompt, a one-line field and no starters.
- **Commits**: `feat(agent): offer starter routines in the scheduled task form`,
  `fix(agent): select the room names to fill in of the recap routine`,
  `feat(agent): explain the starters and block Add until rooms are named`,
  `fix(agent): show the prompt of a scheduled task at the width of its form`.
- **Checks**: `AgentScheduledTasks.spec.tsx` ("AgentScheduledTasks starters"):
  the three starters show in the add form only while the prompt is empty, a
  click fills the prompt, days and time and calls no save, Add saves the
  starter values, typed text hides them, the Edit form has none, the switch off
  gives the old form, and the English recap prompt keeps the bracket place and
  the section and link asks. The same spec checks each starter's line, the
  multi-line field in both forms and its width, that Enter saves nothing, that Add and Save
  stay off while the recap prompt holds the placeholder in en, pt-BR and de-DE,
  and that the switch off does not block Add. `AgentSection.spec.tsx`: the
  switch is on by default, turns the starters off, and the add form has none
  with it off.
- **Known limits**:
  - The starters fill the days and the time, but not the repeat or the
    check-in box. A repeat or a check-in that the user set before a click stays.
  - Clearing the prompt brings the starters back, but the days and the time
    that a starter set stay until the user changes them.
  - The room check finds the brackets of the recap prompt. A translation that
    drops the brackets turns the check off, and the spec checks en, pt-BR and
    de-DE only.
  - The form does not check the bracket text. A recap that keeps it is saved
    and runs as written.

## Watches

- **Switch**: "Watches" (`watches` in `AgentSettings`; the watches are in
  `watchList`).
- **What the user sees**: ask the agent "tell me when someone says release
  in #general". The agent shows a "Watches: watch a room" card with the room
  and the condition (a keyword, a mention of the user, or both). A click on
  Approve adds the watch. Each minute the app reads the new messages of each
  watched room. A new message that matches wakes the agent in the same
  conversation, with nobody watching. The conversation shows "New message in
  general for your watch", the agent says what was said and whether it needs
  the user, and the turn notification shows when the answer ends. Below the
  switch, Settings lists the watches, each with Pause (Resume) and Delete.
- **How to try it**: in a conversation, ask the agent to watch your DM with
  yourself for a word, approve the card, then send a message with that word
  in that DM. Within a minute the conversation answers.
- **Commits**:
  `feat(agent): wake the agent when a watched room gets a matching message`,
  `fix(agent): run a watch wake with the least access`,
  `feat(agent): read the thread of a watched thread mention`.
- **Checks**: `src/agent/main/watches.main.spec.ts`: what matches (keyword
  in any case, mention, not a system message, not a message from before the
  watch, not the user's own message except in their DM with themselves),
  the room read after the last check that skips an edit of an older message,
  and the tool, which only proposes the watch on a card, refuses a watch with
  no condition, and is absent with the switch off.
  `src/agent/main/manager.main.spec.ts` ("workspace actions"): approving the
  card adds the watch for this conversation; a denied card or the switch off
  adds none, and a ninth active watch on a workspace is refused.
  `src/agent/main/index.main.spec.ts` ("watches"): with fake
  timers, a matching message starts one unattended turn in the watch's
  conversation, once; a message without the keyword, a paused watch and the
  switch off start none; a conversation that still answers gets the same
  messages at the next check, and so does a wake that its conversation never
  showed; three of those in a row notify once and stop; a turn that fails
  after the conversation showed it is not started again; three refused checks
  in a row mark the watch as unreadable, a network fault does not, and a check
  that reads the room clears the mark.
  `src/agent/main/manager.main.spec.ts`: a wake whose agent cannot start
  shows its message and an error row, and a prompt that the store cannot
  save shows nothing and does not block the next one.
- **Known limits**:
  - The app checks each watched room once a minute, so an answer can come a
    minute late. It does not check while the app is closed; at the next start
    it reads what came since the last check.
  - A wake whose agent cannot start or fails (turned off, login, usage limit,
    network) shows an error row and a notification. The app does not send
    those messages to the agent again, so ask again or read the room.
  - A wake that the app cannot save in the conversation is tried again at the
    next check. After three in a row, the app shows a notification and that
    watch waits for the next start, which reads the same messages.
  - The app tells the agent of a wake, a scheduled task or the morning brief to
    use the workspace tools and no shell command, so a question about the code
    folders gets an answer without git. The answer says what was not checked.
    The agent still asks before each command that it runs.
  - A quit or a crash during a wake shows the cut answer at the next start.
    With "Continue cut answers" off, only the message of the wake stays, with
    no answer and no mark.
  - A watch that cannot read its room, for example after a logout, a removed
    access or a deleted room, tries again each minute. After three refused
    checks in a row, its row in Settings says so, and the text goes away after
    the next check that reads the room. A network fault does not count. The
    count is kept in memory, so a restart starts it again. It keeps its place,
    so no message is lost.
  - A wake passes on at most the 10 newest matching messages of one check.
    The agent is told how many older matches it left out and tells the user.
    The app keeps no other matches, and it reads every message the server
    returns for the room since the last check.
  - The user's own messages wake a watch only in their DM with themselves.
  - Its agent only reads. What it proposes waits on a card for the user.
  - A workspace has at most 8 active watches, because each one reads its
    room once a minute and a workspace allows 10 such reads a minute by
    default. The card of a ninth watch fails and says so, and Settings does
    not resume a paused watch past the limit.
  - A watch cannot be edited; delete it and ask the agent again. Deleting the
    conversation deletes its watches.

## Keep the computer awake

- **Switch**: "Keep the computer awake" (`keepAwake` in `AgentSettings`).
- **What the user sees**: while a turn runs (a prompt of the user, a
  scheduled task or a watch wake), the computer does not go to sleep, so a
  long answer or a task at night ends. The app holds Electron's
  `prevent-app-suspension` power save blocker from the first running turn
  until the last one ends. The display can still turn off.
- **How to try it**: start a long turn, then run `pmset -g assertions` on
  macOS (or `powercfg /requests` on Windows). The list shows a
  PreventUserIdleSystemSleep assertion of the app while the turn runs, and
  none after it ends.
- **Commits**: `feat(agent): keep the computer awake while the agent works`.
- **Checks**: `src/agent/main/keepAwake.main.spec.ts`: one blocker from the
  first running turn while any turn runs, stopped when the last turn ends
  (answer, error, stop or a question), never started with the switch off,
  stopped and started again when the switch changes during a turn, and
  released at quit.
- **Known limits**:
  - A turn that waits for the user (a question or a permission card) does not
    keep the computer awake.
  - A closed lid still sleeps a laptop on battery; the operating system
    decides that.

## Instructions per conversation

- **Switch**: "Instructions per conversation" (`conversationInstructions` in
  `AgentSettings`).
- **What the user sees**: the menu of a conversation has Instructions. It
  opens a popover over the transcript with a text field, Save, Cancel and,
  for saved text, Remove. The transcript does not move. A conversation with
  instructions shows an "Instructions on" chip under the header, which opens
  the same popover, so the title keeps its width. Scheduled tasks start their
  own conversations and do not get the text; the popover says so. Each later message of that
  conversation carries the text in `<conversation_instructions>`, so an edit
  applies to the next turn and a compacted session keeps it. Other
  conversations do not get it, unless the user saves it as the default of a
  room (see below). The text stays in the `instructions` column of
  the conversation in the agent's SQLite store, at most 2000 characters.
- **How to try it**: on a conversation, choose Instructions, save "Answer in
  one word.", and ask a question there: the answer is one word. Ask the same
  question in another conversation: it answers in full.
- **Commits**: `feat(agent): keep instructions for each conversation`,
  `feat(agent): show conversation instructions as a chip and a popover`.
- **Checks**: `src/agent/main/manager.main.spec.ts` (the text is in the first
  and the second message of its conversation, not in another conversation,
  and not with the switch off), `src/agent/main/store.main.spec.ts` (the text
  stays after a reopen, empty text removes it) and
  `src/ui/components/AgentView/ConversationInstructions.spec.tsx`.
- **Known limits**:
  - A command of the agent (such as `/compact`) goes out alone, without the
    instructions.
  - With the switch off, the saved text stays in the store and comes back
    when the switch is on again.

## Default instructions for a room

- **Switch**: "Default instructions for a room" (`roomInstructions` in
  `AgentSettings`), below "Instructions per conversation", which it needs. It
  is on by default.
- **What the user sees**: with a room open in the workspace, the Instructions
  popover of a conversation has the part "Default for the open room" with the
  name of the room. "Save as default" keeps the text of the field for that
  room, and "Remove default" deletes it. Save and "Save as default" are
  separate: one changes the open conversation, the other only the default.
- **What a new conversation gets**: when the user starts a conversation while
  that room, or a thread in it, is open, the conversation gets its own copy of
  the default as its instructions. So it is in the first prompt, the
  "Instructions on" chip shows, and the user can change or remove the copy
  there. A later change of the default does not change that copy.
- **Whose default it is**: the default belongs to one user, one workspace and
  one room. The app keeps it by the ID of the room in the agent's SQLite
  store, so a renamed room keeps its default and another room that takes the
  old name does not get it. The text has at most 2000 characters.
- **Who can write it**: only a click on a button in the popover. No agent tool
  has access to it, and the app never fills it from a message or a room topic.
- **Runs that nobody watches**: scheduled tasks and the morning brief start
  their own conversations and do not get the default. A watch that wakes a
  conversation does not send the copy of the default either. When the user
  changes the text for that conversation, it is the text of the conversation,
  and a wake sends it as before.
- **With the switch off**: the popover does not have the part for the room,
  and new conversations start without a default. The saved defaults stay and
  come back with the switch. A conversation that already started keeps its
  copy.
- **How to try it**: open a room, open Instructions on a conversation, write
  "Answer in one word." and click "Save as default". Start a new conversation
  with that room open and ask a question: the answer is one word, and the chip
  shows. Open another room and ask in a new conversation: it answers in full.
- **Commits**: `feat(agent): save default instructions for a room`,
  `fix(agent): limit the wait for the default of a room`,
  `fix(agent): name a discussion by its title`,
  `fix(agent): show errors without the IPC prefix`.
- **Checks**: `src/agent/main/roomInstructions.main.spec.ts` (one user, one
  workspace, one room, a renamed room, a reused name, remove),
  `src/agent/main/manager.main.spec.ts` (the first prompt, a change for one
  conversation, a run that nobody watches), `src/agent/main/index.main.spec.ts`
  (a new conversation with the switch on and off, a workspace that does not
  answer), `src/agent/main/store.main.spec.ts` (the copy stays after a reopen),
  `src/ui/components/AgentView/ConversationInstructions.spec.tsx` (the
  popover), `src/ui/components/AgentView/index.spec.tsx` and
  `src/settingsWindow/sections/AgentSection.spec.tsx` (the switch).
- **Known limits**:
  - When the user removes the chip of the open room from the message, the new
    conversation does not get the default of that room.
  - A user with a default in the workspace starts a conversation in a channel
    or a private group only after the workspace gives the ID of the room. When
    it does not answer in 5 seconds, the panel shows an error, keeps the
    message in the composer and starts no conversation.
  - A watch wakes the saved session of its conversation, so the agent can
    still see the default in the earlier messages of that session.
  - No list shows all defaults. To remove one, open its room and the
    Instructions of any conversation.

## Context meter

- **Switch**: "Context meter" (`contextMeter` in `AgentSettings`).
- **What the user sees**: after the agent reports its usage, the header of
  the open conversation shows a small bar and the percent of the model's
  context that the session holds. Its tooltip gives the tokens in short
  numbers, for example "Context: 69.3K / 1M tokens (7%)". From 80% on, the
  bar and the percent turn to the warning color. In the side panel the
  header has no room for it, so the composer shows the percent beside Send.
  Each usage report of the agent updates it, also the report after a
  compaction. The side panel's conversation list shows no meter. A click on
  the meter opens a panel with the tokens used and free, what the context
  holds, what the app does when it fills up, and **Clear context**.
- **How to try it**: send a prompt in a conversation with Claude Code or
  Codex. When the answer ends, the header (or, in the side panel, the
  composer) shows the meter. Turn the switch off: the meter goes away.
- **Commits**:
  `feat(agent): show how much of the context a conversation holds`,
  `feat(agent): warn near the context limit and keep the panel title readable`,
  `docs: list the context meter switch in the feature map`.
- **Checks**: `src/agent/main/manager.main.spec.ts` (a usage report of the
  agent reaches the panel as a `context` event),
  `src/ui/components/AgentView/index.spec.tsx` (the percent of the last
  report, the meter beside Send in the side panel, no meter before a report,
  no meter with the switch off) and
  `src/ui/components/AgentView/ContextMeter.spec.tsx` (the token label, the
  warning from a shown 80%, the compact form).
- **Known limits**:
  - The meter shows only after a usage report since the app started. After
    a restart, a conversation shows no meter until its next turn.
  - An agent that sends no usage report shows no meter.
  - The meter has no mark at the compaction point: the agents' usage report
    gives only the tokens used and the context size.

## Plan list

- **Switch**: "Plan list" (`planList` in `AgentSettings`).
- **What the user sees**: when the agent writes a plan for a task, a Plan
  card above the message box lists its steps. A step not started shows an
  empty circle. The step in progress shows a half circle and bold text. A done
  step shows a check and muted text. The card header names the step that
  runs now, for example "Step 2 of 3: Write the summary". When no step runs
  (between two plan updates), it names the first step not started. Each plan
  update of the agent replaces the list. The arrow in the header collapses
  the card to one line, which keeps the same header. When all steps are
  done, the card collapses to one line "All done 3/3" by itself. The arrow
  opens it again.
- **What changes for the agent**: with the switch on, the app starts Claude
  Code with `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`. Claude Code turns its task
  tools off for models newer than the 4.x family, and this variable turns
  them on. The agent then makes more tool calls and uses more tokens. The
  switch text in Settings says so. Codex writes its plan without a change.
- **How to try it**: ask Claude Code for a task of three steps, for example
  "Make a plan of 3 steps and do them one by one". The card shows the three
  steps and marks each one done as the agent completes it. Turn the switch
  off: the card goes away.
- **Commits**:
  `feat(agent): show the steps of the agent's plan`,
  `feat(agent): name the running step in the plan header`,
  `feat(agent): mark the running plan step and fold a finished plan`,
  `fix(agent): keep answer text apart around task list updates`,
  `docs(agent): say that the Plan list switch gives Claude Code its task tools`.
- **Checks**: `src/agent/main/manager.main.spec.ts` (a plan update of the
  agent reaches the panel as a `plan` event),
  `src/agent/main/codex.main.spec.ts` (a Codex `turn/plan/updated`
  notification becomes a plan update) and
  `src/ui/components/AgentView/index.spec.tsx` (the steps and their status,
  a later update marks them done, the running step icon and weight, done
  steps not struck through, the header names the running step or else the
  first step not started, no step named when all are done, the All done
  line, collapse, no plan of another
  conversation,
  no plan with the switch off).
- **Known limits**:
  - The plan shows only after a plan update since the app started. After a
    restart, a conversation shows no plan until the agent updates it.
  - An agent that writes no plan shows no card. Claude Code writes one for a
    task of several steps, not for a short question.
  - The variable is not a documented setting of Claude Code. A Claude Code
    or SDK update can remove it. Then Claude Code writes no plan, no Plan
    card shows, and the app shows no error.

## Quiet hours and Pause all

- **Switch**: "Quiet hours and Pause all" (`unattendedLimits` in
  `AgentSettings`). The settings under it are `pauseUnattended` and
  `quietHours` (`enabled`, `start`, `end`).
- **What the user sees**: under the switch, indented as one group, a "Pause
  all" switch and a "Quiet hours" switch with From and Until times on one
  row. The text of the main switch says what is held, once. A line
  reads the range, for example "10:00 PM to 7:00 AM the next day". While Pause
  all is on, the times are disabled and a line says that they are off because
  Pause all is on. They come back unchanged when it goes off.
  While Pause all is on, or
  inside the quiet hours, no scheduled task, morning brief or watch wake
  starts. The main log says once why the runs wait, and once when they can
  run again. A run that waits starts at the first check (once a minute) after
  the pause or the quiet hours end, also when that is a later day. A watch
  reads the messages that came
  while it waited. Run now on a task still works. A Send later message is not
  held, because the user chose its time. Quiet hours with an Until
  before the From go past midnight.
- **How to try it**: turn Pause all on and give a scheduled task a time one
  minute from now: the time passes and no conversation starts. Turn Pause all
  off: the task starts at the next check.
- **Commits**:
  `feat(agent): hold scheduled runs with Pause all and quiet hours`,
  `feat(agent): show when quiet hours end and what Pause all holds`,
  `fix(agent): run what waited overnight when the hold ends`,
  `fix(agent): say why the quiet hours are off during Pause all`,
  `docs(agent): list the quiet-hours From and Until controls in the feature map`.
- **Checks**: `src/agent/main/brief.main.spec.ts` (Pause all, quiet hours
  before and after midnight, their end, a start equal to the end, the switch
  off) and `src/agent/main/index.main.spec.ts` (a task due in the quiet hours
  starts when they end, also the next day and after a pause of days, once;
  a Friday task on Saturday; Pause all holds a task, the brief and a watch;
  the switch off ignores Pause all). `src/settingsWindow/sections/AgentUnattendedLimits.spec.tsx`
  (the group, the disabled times and their reason, the unchanged times after
  a pause, the range over midnight, the text).
- **Known limits**:
  - A held start belongs to its own day. A weekday task held on Friday night
    runs on Saturday morning, and nothing runs on Sunday.
  - A task runs once after a hold, also when several of its starts passed.
  - The app counts last night's quiet hours also when the app was closed or
    the computer slept. A start missed on an earlier day with no hold does not
    run, as before.
  - With the switch off, the saved settings stay and come back when the
    switch is on again.

## More MCP servers

- **Switch**: "More MCP servers" (`extraMcpServers` in `AgentSettings`). The
  list is `mcpServerList` (`id`, `name`, `url`, `enabled`, `hasToken`). The
  tokens are in the agent store under `mcpServerTokens`, by server id, as
  `{ url, token }` with the token encrypted with `safeStorage`. A session
  sends a token only to the URL that it was saved for. A token needs https,
  or http to localhost. The list holds at most 20 servers.
- **What the user sees**: under the switch, the servers that the user added,
  each with its URL, a switch and Delete, and a form with a name, an HTTP URL
  and an optional token. A new conversation that the user starts gets each
  enabled server next to the workspace server, for every agent. The agent asks
  before each call to one of their tools, as for any tool that is not the
  workspace's, unless the conversation's access mode lets it act.
- **How to try it**: start a local HTTP MCP server, add it with its URL, and
  start a new conversation. Ask the agent to use one of its tools: a
  permission card shows, and after Allow the call shows in the transcript.
- **Commits**:
  `feat(agent): add the user's own MCP servers to new conversations`,
  `fix(agent): keep MCP server tokens on the host the user gave them to`.
- **Checks**: `src/agent/main/mcpServers.main.spec.ts` (an enabled server
  with its bearer header, a server that is off, the switch off, a token that
  cannot be read, a reserved name, a URL that changed after the token was
  saved, a token over http to another computer, `rocketchat`, the full
  list, the name and URL checks),
  `src/agent/main/manager.main.spec.ts` (a run that nobody watches gets only
  the workspace server, a session that the user starts gets both, and a call
  to their tool waits for the user), `src/agent/main/index.main.spec.ts` (the
  token is encrypted in the store and is not in the settings, a reserved name
  is refused).
- **Known limits**:
  - Only HTTP servers. A server that needs OAuth or a local command (stdio)
    cannot be added.
  - A scheduled task, the morning brief and a watch do not get the servers.
    A conversation that such a run started gets them at the next message of
    the user, which starts a new session.
  - A conversation that is open gets a change of the list only when its
    session starts again.
  - With the switch off, the list and the tokens stay saved and come back
    when the switch is on again.

## Suggested tasks

- **Switch**: "Suggested tasks" (`suggestedTodos` in `AgentSettings`).
- **What the user sees**: the To-do list has a "Suggest tasks" button beside
  Review. It opens a new conversation with a prompt in the composer that asks
  the agent for tasks in the rooms of the last 7 days: what people asked of
  the user, deadlines and promises. The agent adds each one with `add_todo`
  and `suggest: true`. The suggestions show above the tabs, under
  "N suggestions", each with its message text, its room and its author. A
  click on the text opens the message. Accept makes the suggestion a normal
  To-do item in Now. Dismiss removes it. The tab counts and the badge on the
  agent button do not count suggestions.
- **How to try it**: open the To-do tab, click Suggest tasks, and send the
  prompt. When the answer ends, the suggestions show in the To-do tab.
- **Commits**: `feat(agent): suggest To-do items found in the user's rooms`.
- **Checks**: `src/todos/main/store.main.spec.ts` checks that a suggestion
  keeps its link, that an edit keeps it a suggestion, that Accept clears the
  mark, and that the user's own add of the same item accepts it.
  `src/todos/main/agentTools.main.spec.ts` checks that `add_todo` stores a
  suggestion with its link and refuses one while the switch is off.
  `src/todos/ui/TodoList.spec.tsx` checks the section, the room link, Accept,
  Dismiss and the button, and that the switch off hides the suggestions and
  the button.
- **Known limits**:
  - Dismiss deletes the suggestion, so a later run can suggest the same
    message again.
  - The prompt waits in the composer, as the Review prompt does. The user
    sends it.
  - The thread watch does not follow a suggestion until the user accepts it.

## Ask about this thread

- **Switch**: "Ask about this thread" (`askAboutThread` in `AgentSettings`).
- **What the user sees**: the Send to agent menu of a message (right-click,
  Developer Mode) has the item Ask about this thread. It opens a new
  conversation, also when a conversation of the same workspace is open. The
  composer holds a chip for the message and the prompt "Read this whole
  thread, then propose a reply that I can send in it." The agent gets the link
  to the message (with the thread in it when the message is in the thread
  panel). The agent reads the thread
  with its read tools and gives the reply on a proposal card. Nothing goes to
  the room until the user clicks Send on the card.
- **Thread replies that wake a watch**: a watch can wake the agent for a
  reply in a thread. An example is a mention of the user by another person in
  a thread of a watched room. Then the wake also asks the agent to read that
  whole thread first. Any reply goes on a proposal card for that thread. The
  wake runs as every watch wake does: read-only, with no send or draft tool.
  The user's own replies wake nothing. With the switch off, the wake has no
  thread step.
- **How to try it**: right-click a message in a thread, choose Send to agent >
  Ask about this thread, and send the prompt.
- **Commits**: `feat(agent): ask the agent about a thread from the message menu`.
- **Checks**: `src/ui/main/serverView/popupMenu.spec.ts` checks that the item
  hands off a new conversation with the thread link and the prompt, and that
  the switch off hides the item. `src/agent/main/watches.main.spec.ts` and
  `src/agent/main/index.main.spec.ts` check the thread step of a watch wake,
  on and off, and that the user's own thread reply wakes nothing.
- **Known limits**:

  - The prompt waits in the composer, as the other Send to agent prompts do.
    The user sends it.
  - A message in the room (not in the thread panel) gives a link to the
    message only. The agent finds its thread from the message.
  - The agent has no account, so nobody can mention it. A mention of the user
    starts a turn only in a room that the user watches for mentions.

- **The chip of a message**: every Send to agent item that takes a message
  shows it as this chip, in the composer and in the sent message. The chip has
  the author and the first words, and its tooltip has the username, the room
  and the whole text. The desktop reads the message with the agent's login when
  the chip comes into sight, and keeps the text only in memory. Until the text
  loads, and for a message that cannot be read, the chip names the room. For an
  encrypted message, and for an attachment with no name or description, it
  shows the author and what the message is.
  `src/ui/components/AgentView/LinkChip.spec.tsx` and
  `src/agent/main/messages.main.spec.ts` check this. The chip keeps the first
  text it read until the panel reloads, also after an edit of the message.

## Translate

- **Switch**: "Translate" (`translateMessage` in `AgentSettings`).
- **What the user sees**: the Send to agent menu of a message (right-click,
  Developer Mode) has a Translate item, after Draft a reply. It opens a new
  conversation in the agent panel, so the open conversation and its draft do
  not change. The composer holds a chip for the message,
  with the selected text as a quote, and the prompt "Translate this into
  English. If it is already in English, say so instead." The language name
  is the app's language. The agent answers in the panel. Nothing goes to the
  room, and the room composer does not change.
- **How to try it**: right-click a message, choose Send to agent > Translate,
  and send the prompt.
- **Commits**: `feat(agent): translate a message from the message menu`,
  `fix(agent): start a new conversation for Translate`.
- **Checks**: `src/ui/main/serverView/popupMenu.spec.ts` checks that the item
  hands the message over to a new conversation with the translate prompt in
  the app language, and
  that the switch off leaves out the item.
- **Known limits**:
  - The prompt waits in the composer, as the other Send to agent prompts do.
    The user sends it.
  - The agent decides whether the message is already in the app language. No
    spec checks that answer.

## Search past conversations

- **Switch**: "Search past conversations" (`pastConversations` in
  `AgentSettings`). It is off by default.
- **What the user sees**: with the switch on, a new conversation gives the
  agent a read-only tool, `search_past_conversations`. When the user refers
  to something from an earlier conversation, the agent searches the titles,
  prompts and answers of the user's other agent conversations on this
  computer. The call shows as a tool row ("search past conversations") in the
  work of the turn, and the answer names the conversation that it found.
- **What the agent gets**: at most 8 conversations, the newest first. Each
  has its title, the date of its last change and about 300 characters around
  the first match. The current conversation and the conversations of other
  workspace users are left out. The text that it finds goes to the agent of
  the current conversation, which can be another provider than the agent of
  the earlier conversation. This is why the switch is off by default.
- **How to try it**: turn the switch on, start a new conversation, and ask
  about a word from an earlier conversation.
- **Commits**: `feat(agent): let the agent search past conversations`.
- **Checks**: `src/agent/main/pastConversations.main.spec.ts` checks that
  the tool is there only with the switch on, and that a call after the switch
  goes off fails. It also checks that the search finds titles and messages in
  any case, newest first, leaves out the current conversation and other users,
  and caps the results at 8 with about 300 characters each.
- **Known limits**:
  - The search finds a word or phrase as written. It does not find a word
    with another meaning or form.
  - A session that started with the switch off has no tool until a new
    conversation starts.

## Saved notes

- **Switch**: "Saved notes" (`savedNotes` in `AgentSettings`). It is on by
  default.
- **What the user sees**: when the user asks the agent to remember a fact, the
  conversation shows the card "Note to remember" with the note. The user can
  edit it. Only a click on Save keeps it. Settings > Agent > What the agent
  remembers lists each saved note with its workspace, its date, Edit and
  Delete. Undo brings a deleted note back for 10 seconds.
- **What the agent gets**: the first prompt of each new conversation has the
  saved notes of the same user in the same workspace, also in a run that the
  app starts by itself. The tool `propose_note` only shows the card, and a run
  that nobody watches does not have it.
- **With the switch off**: the agent has no tool and gets no notes, and the
  list hides them. The notes stay in the settings and come back with the
  switch.
- **How to try it**: write "Remember that releases ship on Tuesdays", and click
  Save on the card. In a new conversation, ask when releases ship.
- **Commits**: `feat(agent): remember a note that the user saved`.
- **Checks**: `src/agent/main/notes.main.spec.ts` (the tool and the choice of
  the notes), `src/agent/main/manager.main.spec.ts` (no save without a click,
  another workspace, delete, a run that nobody watches, the switch off, the
  limit), `src/agent/main/transcript.main.spec.ts` (the prompt),
  `src/ui/components/AgentView/SavedNoteRow.spec.tsx` (the card) and
  `src/settingsWindow/sections/AgentSection.spec.tsx` (the list and the
  switch).
- **Known limits**:
  - A conversation that is open keeps the notes it started with. An edit or a
    delete counts from the next new conversation.
  - A note has at most 300 characters, and a user can keep 50 notes in one
    workspace.
  - The notes are plain text in the settings file, as "How I work" is.
  - Agents that take notes of their own can still do so. The app asks them to
    use the card in place of their own notes.
  - A hook or a plugin that the user added to an agent can carry the text of one
    session into the next one, also a note that the user deleted. The app does
    not see it.

## Keep out of past conversations

- **Switch**: "Keep out of past conversations" (`keepOut` in `AgentSettings`).
  It is on by default.
- **What the user sees**: the menu of a conversation has Keep out of past
  conversations. The conversation then shows a crossed-out eye in the list and
  in the header of the open conversation. A screen reader reads "Kept out of
  past conversations" after its title in the list, and for the eye in the
  header.
  The same menu then has Allow in past conversations, which takes the mark
  away. The mark stays after a restart.
- **What the mark does**: `search_past_conversations` gives nothing of a
  marked conversation: no title, no text, and no part in the number of further
  matches. It counts at once, also in sessions that are open. "What the agent
  remembers" does not count the conversation, and an open Settings window
  counts again when it gets the focus. The user's own list search still
  finds it.
- **The notes of the agents**: Claude Code, Codex and Grok can take notes by
  themselves in one session and read them in the next ones. While at least one
  conversation is marked, the app starts them without these notes, for reading
  and for writing. This also covers a note from before the mark. The sessions
  that are open start again on their next prompt. OpenCode takes no notes.
- **With the switch off**: only the menu item goes away. The marks still
  count and show. To take a mark away, turn the switch on again.
- **How to try it**: turn "Search past conversations" on. Mark a conversation
  that has a rare word, and ask about that word in a new conversation.
- **Commits**: `feat(agent): keep a conversation out of past conversations`,
  `fix(settings): count past conversations again on focus`.
- **Checks**: `src/agent/main/pastConversations.main.spec.ts` (the search, the
  number of further matches, an open session), `src/agent/main/store.main.spec.ts`
  (a database from before the mark, a reopen, the user's own search),
  `src/agent/main/index.main.spec.ts` (the menu, both switch states, the
  restart of the agents), `src/agent/main/providers.main.spec.ts` (the notes of
  each agent), `src/settingsWindow/sections/AgentSection.spec.tsx` (the switch
  and the count) and `src/ui/components/AgentView/ConversationRow.spec.tsx`
  (the mark).
- **Known limits**:
  - What another conversation got before the mark stays in that conversation.
  - What the user saved or sent from the conversation is not part of the mark:
    "How I work", To-do items, workspace messages and files.
  - The history is plain text on the disk. An agent whose access mode lets it
    read files outside its folder can read the files of the app and its own
    session files, as before.
  - The mark covers the agents that the app starts. The same agent in a
    terminal can still use its own notes and session files.
  - The user's own MCP servers and agent plugins can keep a memory of their
    own, which the app does not see.

## What the agent remembers

- **Switch**: none for the list. It only shows and stops what carries over,
  so it is always in Settings > Agent, below "How I work". The "Past
  conversations" item follows the switch "Search past conversations".
- **What the user sees**: the items that a new conversation can use from
  earlier ones, each with a way to stop it:

  - "How I work": its text, the date it was last saved, and a Delete button. A
    text saved before the date existed shows no date.
  - The saved notes, while "Saved notes" is on: each with its workspace, its
    date, Edit and Delete.
  - "Past conversations", only while "Search past conversations" is on: the
    number of conversations on this computer that the agent can search, and a
    Turn off button.

  With no item, the list says that the agent remembers nothing between
  conversations.

- **What Delete does**: it clears "How I work", so the next conversation
  starts without it. Conversations that are open keep what they got at their
  start. For 10 seconds, Undo brings the text and its date back.
- **What Turn off does**: it turns "Search past conversations" off, so the
  search stops at once, also in open conversations. The switch turns it on
  again.
- **Not in the list**: the profile cards of people that the agent names are
  a cache for the cards in the panel. No agent gets them.
- **Commits**: `feat(agent): list what the agent remembers about the user`,
  `feat(agent): list the past conversations the agent can search`,
  `feat(agent): undo the delete of How I work`.
- **Checks**: `src/settingsWindow/sections/AgentSection.spec.tsx` checks the
  item with its date and Delete, that Delete clears the saved text and its
  date, and the empty line. It also checks Undo within its time and not after
  it, and the "Past conversations" item with its count, with Turn off, and
  absent with the switch off. `src/agent/main/transcript.main.spec.ts` checks
  that an empty "How I work" sends nothing to the agent.
- **Known limits**:
  - The count is the total of all workspaces where the user is logged in. One
    search covers only the workspace of its conversation, and the item says so.
  - The count leaves out the conversations that the user keeps out.
  - The count is read when the item shows. A conversation that starts while
    Settings is open changes it the next time that the Agent tab opens.
  - Undo goes away when the user leaves the Agent tab.

## Send later

- **Switch**: "Send later" (`sendLater` in `AgentSettings`).
- **What the user sees**: a message card that the agent wrote gets a Send
  later button. It asks for a date and a time, one hour ahead at first. After
  a click on Schedule, the card shows "Scheduled for" with the time and a
  Cancel button. The "Scheduled messages" list over the conversations shows
  each message that waits, with a button to cancel it. A click on a message
  opens its conversation.
- **Change the time**: Change time, on the card and in the list, opens the
  same picker with the current time. The message waits at the old time until
  the user clicks Save time. Don't change closes the picker without a save.
  While the picker is open in the list, the row shows "Scheduled for" before
  the old time, and the button that cancels the message is hidden until the
  picker closes. The picker also offers "In an hour" and "Tomorrow at this
  time", and shows the chosen time as the card and the list write it.
- **At the time**: the app sends the message once, as the user, the same way
  as a click on Send. It checks each minute, so the message goes out within a
  minute after the time.
- **A missed time**: when the app was closed at the time, or the message is
  more than 2 minutes late (the computer slept or was offline), nothing goes
  out. A notification tells it, the list shows "Not sent", and the card has
  all its buttons again. The same happens when the workspace refuses the
  message or another user is logged in.
- **How to try it**: ask the agent to write a message to your own direct
  message room. Click Send later, choose a time 2 minutes ahead and click
  Schedule.
- **Off**: the cards have no Send later button and the list is gone. A
  message that was scheduled does not go out; its card has the Send button
  as before.
- **Commits**:
  `feat(agent): send a message card at a chosen time`,
  `feat(agent): name the scheduled messages in the delete dialog`,
  `feat(agent): change the time of a scheduled message`,
  `fix(agent): make the time controls of a scheduled message clear`,
  `fix(agent): hide the cancel button of a scheduled message while its time picker is open`.
- **Checks**: `src/agent/main/manager.main.spec.ts` (one send at the time,
  cancel, restart, missed time, offline, another user),
  `src/agent/main/index.main.spec.ts` (the check each minute, the delete
  dialog, both switch states), `src/ui/components/AgentView/ProposalRow.spec.tsx` (the card in
  both switch states) and
  `src/ui/components/AgentView/ScheduledMessages.spec.tsx` (the list).
- **Known limits**:
  - The app must be open and online at the time. The workspace does not keep
    the schedule.
  - Pause all and quiet hours do not hold these messages, because the user
    chose the time.
  - A deleted conversation takes its scheduled messages with it. The delete
    dialog says how many will not be sent.
  - To change the text, cancel the message and schedule it again.
  - The date field follows the system's date format, not the one of the app.
  - A missed message gets its new time on its card, not in the list.

## Find in conversation

- **Switch**: "Find in conversation" (`findInConversation` in
  `AgentSettings`). It is on by default.
- **What the user sees**: Cmd+F (Ctrl+F on Windows and Linux) in the agent
  opens a find bar over the open conversation. The bar shows the number of
  the current match and the total, such as "4 of 10". Each match in the
  prompts and answers is marked, and the current one has its own color. Enter
  and Shift+Enter go to the next and previous match and go round at the ends.
  A match in a folded "Worked for" row unfolds the row. Escape closes the bar
  and gives the focus back.
- **From the list search**: a conversation whose messages contain the words
  of the search opens with the find started on those words. A conversation
  that matches only by its title opens as before.
- **Which find the keys open**: in the full view and in the agent window, the
  find of the conversation. In the side panel, the find of the conversation
  while the focus is in the panel, else the find of the workspace page.
- **With the switch off**: the keys always open the find of the workspace
  page, and a list search only opens the conversation.
- **How to try it**: open a long conversation, click in it, press Cmd/Ctrl+F,
  and type a word. Then search for the word in the conversation list and open
  a result.
- **Commits**: `feat(agent): find words in the open conversation`,
  `fix(agent): keep the find bar under the conversation list`.
- **Checks**: `src/ui/components/AgentView/FindInConversation.spec.tsx`
  checks the count, next and previous, a folded match, no match, Escape, a
  streamed answer, a list search, who gets the keys, and that the list of the
  side panel covers the bar.
  `src/ui/components/ServersView/ServerPane.spec.tsx` checks that the
  workspace leaves the menu item to the agent.
- **Known limits**:
  - The find reads the prompts and the answers. It does not read tool calls,
    thoughts, cards or notes.
  - The list search reads the text as the agent wrote it, with its Markdown
    signs. The find reads the text on the screen. A search for the signs can
    open a conversation with "No matches".

## Archive conversations

- **Switch**: "Archive conversations" (`archiveConversations` in
  `AgentSettings`). It is on by default.
- **What the user sees**: the menu of a conversation has Archive. An archived
  conversation leaves the list. While at least one is archived, a button over
  the list, such as "Archived (3)", opens the Archived view. In that view the
  menu has Restore, which puts the conversation back at its place with its
  full history and its pin.
- **Search**: the list search finds archived conversations too, and marks
  them with an archive icon.
- **What restores a conversation**: Restore, a new prompt in it, and a watch
  that wakes its agent.
- **What still runs**: the scheduled messages of an archived conversation are
  sent at their time and stay in the Scheduled list. Its watches stay on.
- **What cannot be archived**: a conversation whose agent answers or waits for
  the user. The menu shows Archive disabled, with the reason.
- **With the switch off**: every conversation shows in the list, and the menu
  has no Archive. The app keeps which ones were archived, so they return to
  the Archived view when the switch is on again.
- **How to try it**: open the menu of a conversation, choose Archive, open
  "Archived", then choose Restore in the menu there.
- **Commits**: `feat(agent): archive conversations`.
- **Checks**: `src/agent/main/store.main.spec.ts` (a reopen, the order, the
  search, a scheduled message, a database from an earlier build),
  `src/agent/main/index.main.spec.ts` (the menu, a running answer, both switch
  states), `src/agent/main/manager.main.spec.ts` (a new prompt, a scheduled
  message) and `src/ui/components/AgentView/ConversationList.spec.tsx` (both
  lists, the search, both switch states).
- **Known limits**:
  - There is no archive of many conversations at once, and none by age.
  - The agent's own search of past conversations also reads the archived ones.
  - An archived conversation that is open stays open until the user leaves it.

## Group the runs of a scheduled task

- **Switch**: "Group the runs of a scheduled task" (`groupTaskRuns` in
  `AgentSettings`). It is on by default.
- **What the user sees**: a scheduled task that ran 2 or more times shows as one
  entry in the conversation list, with the task name and the count, such as
  "3 runs". A click opens the runs under it, newest first. A second click
  closes them.
- **Marks**: the closed entry shows that a run waits for the user, was cut off,
  has an unread answer or works. When the runs differ, it shows the first of
  these. A run that waits puts the entry at the top of the list.
- **What keeps its own row**: a pinned run, a run in the Archived view, a result
  of the list search, and the only run of a task.
- **Deleted tasks**: the runs of a deleted task stay together, under the title
  of the newest run.
- **With the switch off**: each run has its own row. This is also so while
  "Scheduled tasks" is off.
- **How to try it**: add a task in Settings > Agent, use Run now 2 times, then
  open the entry in the conversation list.
- **Commits**:
  `feat(agent): group the runs of a scheduled task`,
  `fix(i18n): add the missing Portuguese plural of the task run count`.
- **Checks**: `src/ui/components/AgentView/ConversationList.spec.tsx` (the
  order, the marks, the search, a pin, the archive, a deleted task, a single
  run, a rename, both switch states).
- **Known limits**:
  - The entry has no menu, so the runs are archived or deleted one at a time.
  - An entry that the user opened closes again when the list closes, except
    around the conversation that is open.
  - The morning brief is not a scheduled task, so its runs are not grouped.

## Needs you filter

- **Switch**: "Needs you filter" (`needsYouFilter` in `AgentSettings`). It is on
  by default.
- **What the user sees**: the conversation list has a Needs you button with the
  count of the conversations that wait for the user, for a permission or a
  question. A click shows only those, and the button is pressed while the filter
  is on. The filter ends when none waits, and the full list comes back. It also
  ends when the user opens a new conversation or the Archived view.
- **Search**: the list search works inside the filter.
- **With the switch off**: the list has no button, and each conversation shows
  in the order the list had before.
- **How to try it**: start two conversations whose agent asks a question or a
  permission, open the conversation list, and click Needs you. Answer one of
  them and the count drops to 1.
- **Commits**: `feat(agent): filter the list to the conversations that need the user`.
- **Checks**: `src/ui/components/AgentView/ConversationList.spec.tsx` (the count,
  the filter, one answer, none left, the search and the Archived view, the
  switch off).
- **Known limits**:
  - The button is hidden on the To-do tab.
  - The runs of a scheduled task keep their grouped entry under the filter, and
    the entry counts only the runs that wait.

## Automatic titles

- **Switch**: "Automatic titles" (`autoTitles` in `AgentSettings`). It is on by
  default.
- **What the user sees**: a new conversation first shows the start of the
  prompt as its title. After the first answer, the agent replaces it with a
  title of at most 6 words, in the language of the prompt. The conversation
  menu has Regenerate title, which writes a different one.
- **How it works**: the title comes from a separate, short session of the same
  agent. It gets the first 2000 characters of the first message and of its
  answer, uses the user's model at the lowest effort, and has no workspace
  tools. For Claude Code it also has no tools of its own and leaves no session
  file. The transcript and the session of the conversation do not change.
- **The user's own title**: a title that the user types is never replaced
  automatically. A rename while a title is being made stops that title. Only
  Regenerate title replaces a typed title.
- **When it fails**: the title that is there stays, and no error shows. The
  user can choose Regenerate title.
- **Which agents**: Claude Code, Codex and OpenCode. Grok never asks before it
  acts, and nobody watches the title session, so Grok writes no titles
  (`ASKS_BEFORE_TOOLS` in `src/agent/common.ts`, the same rule as the morning
  brief). The title of a Grok conversation stays the start of the prompt, and
  its menu has no Regenerate title.
- **What gets no automatic title**: scheduled tasks and the morning brief,
  which have their own titles, and conversations from before this feature.
  Regenerate title works for all of them, except with Grok.
- **With the switch off**: the title stays the start of the prompt, and the
  menu has no Regenerate title.
- **How to try it**: start a conversation with a long prompt and wait for the
  answer. Then right-click the conversation and choose Regenerate title.
- **Commits**: `feat(agent): give each new conversation a short title`,
  `fix(agent): do not let Grok write titles out of sight`.
- **Checks**: `src/agent/main/titles.main.spec.ts`,
  `src/agent/main/manager.main.spec.ts` (one title after the first answer, no
  transcript entry, a rename before and during, a failed and an empty reply,
  both switch states, each agent) and `src/agent/main/index.main.spec.ts` (the
  menu item, also for Grok).
- **Known limits**:
  - Each title is one more request, which counts in the plan of the agent.
  - The list shows no progress while a title is made.
  - A first answer that the user stopped gives no title. The next complete
    answer starts it, still from the first message.
  - Codex and OpenCode keep the title session in their own history.

## Switch conversations with Ctrl+Tab

- **Switch**: "Switch conversations with Ctrl+Tab" (`recentConversationKeys` in
  `AgentSettings`). It is on by default.
- **What the user sees**: in the agent, Ctrl+Tab opens the conversation that
  was open before. Ctrl+Tab again goes back to the first one. With Ctrl held,
  each Tab goes one conversation further back, and Ctrl+Shift+Tab goes the
  other way. The composer has the focus after each step.
- **The order**: the conversations that this agent view opened, the last one
  first, then the others, the last updated first. The order changes when the
  user releases Ctrl or the window loses the focus. Archived and deleted
  conversations are skipped, and only the current workspace counts.
- **Drafts and unread marks**: a draft stays with its conversation. A
  conversation that the user only passes keeps its unread mark.
- **Ctrl+Tab for workspaces**: on Windows and Linux, Ctrl+Tab is also Next
  Workspace. The agent takes the key only while it has the focus, also when it
  has one conversation. In a workspace, in a dialog or a menu of the agent,
  and everywhere else, the key still goes to the next workspace. On macOS,
  the shortcut of the next workspace uses Command, so the two never meet.
- **With the switch off**: Ctrl+Tab does what it did before.
- **How to try it**: open two conversations, click in the composer and press
  Ctrl+Tab two times.
- **Commits**: `feat(agent): switch conversations with Ctrl+Tab`.
- **Checks**: `src/ui/components/AgentView/index.spec.tsx` ("AgentView
  Ctrl+Tab") and `src/ui/main/menuBar.main.spec.ts` ("workspace shortcuts").
- **Known limits**:
  - The app does not remember the order after a restart. The list order counts
    then.
  - There is no list of the conversations while Ctrl is held.
  - Each agent view (the panel and the agent window) has its own order.

## Mark as unread

- **Switch**: "Mark as unread" (`markUnread` in `AgentSettings`). It is on by
  default.
- **What the user sees**: the menu of a conversation has Mark as unread. It
  brings back the dot that a new answer has, in the list and on the agent
  button. The dot stays after a restart. It goes away when the user opens the
  conversation again.
- **The open conversation**: it can be marked too. Its dot stays while it is
  open and after the user leaves it. A click on its row counts as opening it
  again.
- **What has no such item**: a conversation that works or waits for the user,
  an archived one, one that has the dot already, and one whose answer was cut
  off, because the unread mark would replace its "cut off" mark.
- **With the switch off**: the menu has no Mark as unread. A dot that is there
  stays until the user opens the conversation.
- **How to try it**: open the menu of a conversation in the list and choose
  Mark as unread. Open another conversation, then open the first one again.
- **Commits**: `feat(agent): mark a conversation as unread`.
- **Checks**: `src/agent/main/index.main.spec.ts` (the menu item, the saved
  mark, the open conversation, a turn that starts while the menu is open, both
  switch states, and an unread answer that a view shows),
  `src/ui/components/AgentView/index.spec.tsx` (the open conversation opened
  again from the list) and `src/settingsWindow/sections/AgentSection.spec.tsx`
  (the switch).
- **Known limits**:
  - A screen reader reads the dot as "New answer", also for a conversation that
    the user marked.
  - There is no "Mark as read". The user opens the conversation instead.

## Quote only the selected text

- **Switch**: "Quote only the selected text" (`quoteSelection` in
  `AgentSettings`). It is on by default.
- **What the user sees**: the user selects text in an answer, and a Quote
  button shows under the selection, or over it when there is no room under it.
  The button puts only that text in the composer as a quote and moves the focus
  there. Reply on that answer does the same. The text that is already in the
  composer stays.
- **With the keyboard**: Tab from the selected text goes to the Quote button.
  Escape closes the button, and a running answer goes on.
- **When the button goes away**: when the selection is cleared, while it is
  scrolled out of view, and when the user opens another conversation.
- **While an answer runs**: the conversation does not scroll with the new text
  as long as text in it is selected, so the selection and the button stay in
  view. It follows the answer again when the selection goes away, or with Jump
  to latest.
- **When Reply quotes the whole answer**: with no selection, with a selection in
  another message, and with one that starts or ends outside the answer. A
  selection over two answers or in a prompt shows no Quote button.
- **What the quote has**: the text as Copy gives it. A list item is one line,
  with no bullet or number. Code keeps its lines and its indent, and the
  language label over a code block is left out.
- **With the switch off**: there is no Quote button, and Reply always quotes the
  whole answer.
- **How to try it**: select one sentence of a long answer and choose Quote. Then
  do it again with Tab and Enter, and with Reply on the answer.
- **Commits**: `feat(agent): quote only the selected text of an answer`,
  `feat(agent): show a Quote button at the selected text of an answer` and
  `fix(agent): hold the conversation still while its text is selected`.
- **Checks**: `src/ui/components/AgentView/QuoteSelection.spec.tsx` (the button:
  its place, the keyboard, when it shows and goes away, the switch),
  `src/ui/components/AgentView/TranscriptLog.quote.spec.tsx` (Reply: one
  line, several lines, a list, a code block, a selection outside the answer, a
  triple click on the last paragraph, both switch states),
  `src/ui/components/AgentView/TranscriptLog.spec.tsx` (the view holds still
  while text is selected, both switch states) and
  `src/settingsWindow/sections/AgentSection.spec.tsx` (the switch).
- **Known limits**:
  - A quote of selected text has no Markdown: a link is only its label, and
    bold text is plain. A quote of the whole answer keeps the Markdown.
  - A new quote replaces the one that is in the composer, as before.
  - A selection that fills the whole visible part of the conversation leaves no
    room for the Quote button. The button shows when one end of the selection
    has room next to it. Reply works without that.

## Changes with no switch

These commits repair or test the panel as it was before the features, so they
have no switch:

- `fix(agent): end the turn when the agent stops at a permission card`
- `fix(agent): keep the new-conversation view inside a narrow panel`
- `fix(agent): fit the list tabs in the side panel header`
- `test(agent): fail when the Fuselage tab classes of the list header go away`
- `test(agent): keep Expand and Open in new window as side panel header buttons`
- `fix(agent): keep the manager off the database import path`
- `fix(agent): keep the new model name readable in a model change note`
- `test(todos): wait for a menu action to run before reading its field`
- `fix(agent): start the agent again after it loses its session`
- `fix(agent): bring back an unsent draft after a restart`
  - **What the user sees**: a text that was typed and not sent is in its own
    composer again after a restart, with its quote, links and mentions.
    Each conversation has its own draft, and so has a new conversation in
    each workspace. Nothing is sent. A sent or emptied draft does not come
    back, also when the panel and the agent window show the same
    conversation. Only the user who wrote a draft sees it. A deleted
    conversation deletes its draft.
  - **When it is saved**: after a pause of half a second in the typing, when
    the focus leaves the composer, when another conversation opens, and at a
    quit. A sent or emptied draft is deleted at once.
  - **How to try it**: type a text in a conversation and another one in a new
    conversation, quit the app and open it again.
  - **Checks**: `src/agent/main/drafts.main.spec.ts` (the pause, the flush, a
    sent draft), `src/agent/main/store.main.spec.ts` (a new start, a database
    from before the drafts, a deleted conversation),
    `src/agent/main/index.main.spec.ts` (another user, the quit),
    `src/ui/components/AgentView/useDrafts.spec.tsx` and
    `src/ui/components/AgentView/index.spec.tsx` ("AgentView drafts").
  - **Known limits**:
    - Attached images are not saved. The text comes back without them.
    - The draft is plain text in the conversation database on this device, as
      the conversations are.
    - A text typed before the app can read the login of the workspace is saved
      only after that.
    - While a queued prompt is edited, the composer holds that prompt. A quit
      then brings back the draft from before the edit, not the edited text.
