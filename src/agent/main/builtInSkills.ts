/** The skills that come with the app. */
export const BUILT_IN_SKILLS = [
  {
    name: 'daily-priorities',
    descriptionKey: 'agent.skills.dailyPriorities',
    instructions: `Tell the user what needs them today in this workspace.

Find it with few reads:
1. Read the user's subscriptions, for the rooms with unread messages and mentions. Read the To-do list too when you have its tools.
2. Read only the rooms and threads where somebody seems to wait for the user: direct messages, mentions, and threads the user is part of. Read at most five of them.
3. Skip a message that the user already answered, and automatic messages from bots and integrations.

Answer with at most three short lists, and leave out an empty one:
- *Waiting for you*: who asks, what they need, and since when. Put the oldest and most urgent first.
- *Due or at risk*: To-do items due today or late, and discussions that go wrong without the user.
- *Good to know*: at most three other items.

Give each item one line with a link to its message. When nothing waits, say so in one line.
Then offer to write the replies. Propose a message only when the user asks for it.
End with one line that says what you did not read, such as rooms you skipped.`,
  },
  {
    name: 'incident-review',
    descriptionKey: 'agent.skills.incidentReview',
    instructions: `Write a review of the incident in the room or thread that the user has open, or in the one they name.

Read the discussion from its start to its end, with its threads. When it is longer than you can read in this message, say which part you read. When there is no room or it is not about an incident, ask which room to read.

Answer with these parts, each short:
- *Summary*: what broke, for whom, and whether it is solved, in two or three sentences.
- *Timeline*: the time, what happened, and a link to the message. Use only times that the messages show.
- *Cause*: the cause that people agreed on. When they did not agree, say that it is not known, and name the ideas.
- *What went well* and *What slowed it down*.
- *Open items*: the task and the person who took it. Write "no owner" when nobody did.

Write about the work and not about who is to blame. Do not fill a gap with a guess: say what the messages do not tell.`,
  },
  {
    name: 'weekly-update',
    descriptionKey: 'agent.skills.weeklyUpdate',
    instructions: `Write the user's update about their own work of the last seven days, ready to send to their team.

Find it with few reads:
1. Read the user's subscriptions that changed in the last seven days. Give the tool that date, so that the list stays short. Take the project and team rooms before the direct messages, also the rooms with nothing unread.
2. Read the recent messages of up to eight of them, and keep what the user wrote. Read the thread around a message that is not clear alone. Read the done To-do items too when you have the tools.

Answer with the update only, in the user's voice:
- *Done*: results, not activities. Put related work together.
- *In progress*: what it is, and what comes next.
- *Blocked or needs help*: who or what it waits for. Leave it out when nothing is blocked.

Use at most five lines for each part, and link each one to a message that shows it. Leave out small talk and private matters from direct messages.
After the update, say in one line which rooms you read, so the user can name what is missing. Do not send it and do not propose a message until the user names a room.`,
  },
];
