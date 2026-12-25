# Desktop agent

This page is for workspace administrators and for testers. It explains what the
desktop agent does, what it needs, where its data goes and how to remove it.

## What it is

The agent is a panel in Rocket.Chat Desktop. The user asks a question, and a
coding agent on the same computer answers it with the messages of the
workspace. The app does not include an AI model. It starts a program that the
user installed, with the user's own account:

| Name in the app | Program     | On by default |
| --------------- | ----------- | ------------- |
| Claude Agent    | Claude Code | Yes           |
| Codex           | Codex       | Yes           |
| Grok            | Grok        | No            |
| OpenCode        | OpenCode 2  | No            |

The agent is **experimental**. Its features, settings and stored data can change
between releases. It is off until the user turns on Developer Mode.

[Agent experimental features](agent-experimental-features.md) describes each
switch in **App settings > Agent > Experimental features**.

## Turn it on

1. Select **Help > Developer Mode**.
2. Select the **Agent** button (stars icon) in the top bar of the app.
3. If the setup screen shows, install Claude Code or log in to it. For another
   agent, open **App settings > Agent > Agents**, turn on the agent, and run the
   command that its status shows.
4. On **Connect the agent to this workspace**, read the notice about the data,
   and select **Authorize in the workspace**. Then select **Authorize**.

These places also open the agent or use it. They need Developer Mode too:

- **Agent** in the menu of the workspace name, when the workspace switcher is
  set to **Titlebar** (**View > Workspace switcher**).
- **Send to agent** and **Add to To-do** in the right-click menu of a message.
- The **Agent** section of **App settings**.

## Turn it off for all users

Set `isDeveloperModeEnabled` to `false` in `overridden-settings.json`. See
[Lock Developer Mode](enterprise-deployment.md#lock-developer-mode) for the
folders and the rules.

The lock also applies to a user who had turned Developer Mode on before.

An administrator of the workspace can also stop the agent on the server, for
all desktop apps at once. Do one of these:

- Turn off MCP in **Administration > AI Center > MCP**.
- Remove the `access-mcp` permission from a role in
  **Administration > Permissions**.

To stop only new connections, turn off **Allow dynamic client registration**.

## Requirements

In the workspace:

- Rocket.Chat 9.0.0 or later. An older version has no OAuth for the agent.
- A license with the AI add-on.
- **Administration > AI Center > MCP**: **Enable MCP endpoint** on. It is off by
  default.
- In the same place, **Allow dynamic client registration** on. It is off by
  default. The app registers itself in the workspace with it.
- The `access-mcp` permission for the roles of the users. By default only the
  `admin` role has it.
- Optional: **Expose extended MCP toolset** on. Without it, the agent reads the
  room list, the latest messages of a room, message links and threads that a
  link opens. With it, the agent can also search messages and propose more
  actions.

On the computer:

- One of the agents above, installed and logged in by the user. The agent uses
  the plan or the API key of that user.
- A system keychain. See [Limits by platform](#limits-by-platform).

The user must also be logged in to the workspace in the app. The agent works
only while the workspace is logged in as the user who authorized it.

## What data goes where

### To the AI provider

The program of the chosen agent sends these to its AI provider, under the
user's own account with that provider:

- The prompts and images of the user.
- The messages, files and room details that the agent reads to answer.
- **How I work**, the saved notes and the instructions that the user wrote.

The program connects to its provider by itself, and the terms of that provider
apply. The connect screen says so before the user authorizes the agent.

### To the workspace

The app calls the workspace as the user. The local program does not get the
token of the user. It talks to a gate in the app, on `127.0.0.1`, and the gate
decides which calls go to the workspace.

### On the computer

The app keeps this data in its user data folder:

- Windows: `%APPDATA%\Rocket.Chat\`
- macOS: `~/Library/Application Support/Rocket.Chat/`
- Linux: `~/.config/Rocket.Chat/`

| Data                                                                                                 | Path                     | Encrypted                   |
| ---------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------- |
| Conversations (prompts, answers, and the name and input of each step), drafts and queued prompts     | `agent/conversations.db` | No                          |
| Tokens of the MCP servers that the user added                                                        | `agent/conversations.db` | Yes, by the system keychain |
| Tokens of the workspace                                                                              | `config.json`            | Yes, by the system keychain |
| Agent settings, **How I work**, saved notes, scheduled tasks, watches                                | `config.json`            | No                          |
| To-do items, with the text of the message. An end-to-end encrypted message is saved without its text | `todos/todos.db`         | No                          |
| Skills of the user                                                                                   | `agent/skills/`          | No                          |
| Default working folder of the agent                                                                  | `agent/workspace/`       | No                          |

A person or a program that can read the files of the user can read the rows
that are not encrypted. Use disk encryption on computers where this matters.

Each coding agent can also keep its own history in its own folder. The app does
not read or delete that history.

### When a workspace is removed

- The tokens of that workspace are deleted from the computer.
- Its conversations and To-do items stay on the disk, and the app hides them.
  They show again when the user adds the workspace and connects the same user.
- Saved notes, scheduled tasks and watches stay too.

To delete them, see [Remove access and data](#remove-access-and-data).

## What the agent can do in the workspace

The agent reads what the user can read. By default it changes nothing in the
workspace without a click:

| The agent wants to                             | What happens by default                                                                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Send a message                                 | It shows a card with **Send**, **Send later**, **Edit** and **Save as draft**. **Send** waits 5 seconds and shows **Undo**. |
| Do an action, such as adding people to a room  | It shows a card with **Approve** and **Deny**.                                                                              |
| Delete a message                               | It shows a card with the author, the time and the text of the message, and with **Delete** and **Deny**.                    |
| Watch a room                                   | It shows a card with **Approve** and **Deny**.                                                                              |
| Run a command or change a file on the computer | **Supervised** access asks first.                                                                                           |

These switches let it act without a card. All of them are **off** by default.
They are in **App settings > Agent > New conversations**, under
**Default access**, and in the access menu of each conversation:

- **Save drafts** and **Send messages**.
- **Act without asking**: **React and mark**, **Join and add people**
  and **Rooms and teams**. Any other action always shows a card.

With **Send messages** on, **Supervised** access still asks before each send.

The agent never gets the workspace tools that delete, remove, ban, mute, archive
or leave. No switch turns them on.

The app has its own tool to delete one message. It always shows a card for each
message, and no switch lets it act without the card. The app reads what the card
shows from the workspace, not from the agent. The workspace decides which
messages the user can delete, with the same permissions and settings as in the
room. The app checks these before it shows the card, and the agent says why when
the user cannot delete the message. In a read-only room, the refusal of the
workspace shows on the card after **Delete**. A deletion cannot be undone. The tool refuses an encrypted message,
because the card cannot show its text. It also refuses a message that opens a
discussion, because the workspace deletes the discussion with it.

**Use my Claude Agent setup** is off by default. When it is on, the agent loads
the user's own settings, hooks, plugins and MCP servers. Then the permission
rules in that setup decide which tools run without a question.

Messages from other people can contain text that tries to give orders to the
agent. The cards and **Supervised** access limit what such text can do. Keep
**Send messages** and **Full access** off for users who read messages from
people that they do not trust.

## What runs while nobody watches

| Feature                                          | Starts by itself                                | Where to stop it in **App settings > Agent** | Held by **Pause all** |
| ------------------------------------------------ | ----------------------------------------------- | -------------------------------------------- | --------------------- |
| **Scheduled tasks**                              | At the time of each task                        | The switch, or **Pause** on a task           | Yes                   |
| **Morning brief** (off by default)               | Monday to Friday, at its time                   | The switch                                   | Yes                   |
| **Watches**                                      | When a new message matches                      | The switch, or **Pause** on a watch          | Yes                   |
| **Send later**                                   | At the time that the user chose                 | The switch, or **Cancel** on the message     | No                    |
| **Resume cut answers on start** (off by default) | At the next start of the app                    | The switch                                   | No                    |
| **Automatic titles**                             | After the first answer                          | The switch                                   | No                    |
| **Send while the agent works**                   | A queued prompt, when the answer before it ends | The switch, or **Remove from queue**         | No                    |

Scheduled tasks, the morning brief and watches run with **Supervised** access
and without the switches above. They only read, and what they propose waits on a
card. Grok never runs them. They run without the launch arguments and without
the agent setup of the user. Codex also has no shell there, so it cannot read
the code folders.

To stop them:

- **Pause all** holds the first three. It is in
  **App settings > Agent > Experimental features**, in
  **Quiet hours and Pause all**.
- **Help > Developer Mode** off stops all of them, and stops each answer that
  runs. The scheduled messages do not go out.
- When the app is closed, nothing runs. A message that missed its time does not
  go out later by itself.

## Limits by platform

- **Grok** never asks before it acts. On macOS and Linux, **Supervised** access
  runs it in a sandbox where it can read files but cannot change them, except in
  temporary folders. On Windows it has no sandbox, so it can change files on the
  computer in each access mode. The app shows a warning. Grok cannot get
  **Send messages**.
- **Linux**: the app needs a system keyring, such as GNOME Keyring or KWallet.
  Without one, the app refuses to save the tokens, and the agent cannot connect.
  **Open terminal** on the login screen does not work on Linux. Run
  `claude auth login` in a terminal, and select **Check again**.
- **All platforms**: the OAuth of the workspace has no scopes for the agent. The
  consent screen says that the app gets full access to the account, and that is
  what the token allows. The limits on this page are limits of the desktop app,
  not of the token.
- The setup screen guides the user only for Claude Code. For the other agents,
  the settings show the status and the command.
- **Code folders**: Claude Agent and OpenCode refuse to change these folders with
  their file tools. A script or a shell command still can. Codex and Grok are
  only told not to change them.

## Remove access and data

To take the access away from one workspace, open
**App settings > Agent > Workspace access** and select **Revoke access**. The app
deletes the tokens from the computer. The next read of a running answer fails.
The app does not tell the workspace, so the registration of the app stays there.
To also stop access on the server, see
[Turn it off for all users](#turn-it-off-for-all-users).

To delete data:

- One conversation: right-click it in the list, select **Delete conversation…**,
  and confirm. Its drafts, queued prompts, scheduled messages and watches go
  with it.
- Saved notes and **How I work**: **App settings > Agent**, in
  **What the agent remembers**.
- All agent data: quit the app, and delete the `agent` and `todos` folders in the
  user data folder. The tokens, the notes and the schedules are in `config.json`
  and stay, so revoke the access and delete the notes first.
- All data of the app: **Help > Reset app data**. This also signs the user out of
  each workspace. The Mac App Store version does not have this item.

To keep a conversation but make the agent forget it, select the percent of
the context beside **Send**, then **Clear context**. The menu of the conversation
has it too. The messages stay on the screen, and the next
message starts a new session of the agent.

To keep long conversations small without a click, choose a smaller share in
**App settings > Agent > Shorten long conversations**. The default is 50%.

The history that a coding agent keeps in its own folder stays. Delete it with
that program.

## Dictation

Dictation is a separate experimental feature, and it also needs Developer Mode.
The user presses a shortcut in a text field, speaks, and presses the shortcut
again. The text goes in the field. The user sends it.

- **Platforms**: Macs with Apple silicon and Windows on x64. The section does
  not show on other computers.
- **Turn it on**: **App settings > Dictation**. It is off by default. The default
  shortcut is Command+Shift+Space on macOS and Ctrl+Shift+Space on Windows.
- **Speech stays on the computer**: a local process turns the speech into text.
  The app does not send the audio to a server and does not save it.
- **Model download**: the user selects **Download model**. The app downloads the
  file from `huggingface.co`, checks its SHA-256 hash, and keeps it in
  `speech/models/` in the user data folder. The sizes are from 46 MB to 886 MB.
  A network that blocks `huggingface.co` blocks the download.
- **Remove it**: select **Remove model** for each model, and turn off
  **Dictation**.
