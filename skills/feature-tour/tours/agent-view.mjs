// A tour of the agent view (Help > Developer Mode). It opens a public room from the Home page of
// the workspace, follows the answer's links into a thread, and asks about each. Then it asks about
// the direct messages with a test user, so the answer shows mentions, links, a table and code.
// The Home page of --server must link #react-native, and that room needs a message with replies.
//
//   node skills/feature-tour/scripts/record.mjs skills/feature-tour/tours/agent-view.mjs \
//     --server chat.example.com --user test.user [--other second.example.com] [--model "<name>"]
//
// The `ask` scene must run before the scenes that read its answer.
// The demo conversations stay in the dev profile. Delete them in the app when you are done.
// The To-do list has its own tour (todos.mjs), so this tour turns it off for the take.
//
// The scenes type and wait one step after another, by design.
/* eslint-disable no-await-in-loop */

// The tester guide for internal testers:
//   ... agent-view.mjs --server <host> --user <user> --guide \
//     --scenes intro,starters,room,picker,history,usersetup
export const guide = {
  title: 'Local agent in Rocket.Chat Desktop',
  intro: `<p>Ask questions about your workspace from the desktop app. Your own coding agent (Claude Code, Codex, Grok or OpenCode) answers from the workspace messages. The agent can only read the workspace. It cannot send, edit or delete anything.</p>
<h2>Set up (about 5 minutes)</h2>
<ol>
<li>Install the test build. The installers for macOS, Windows and Linux are at the top of <b>github.com/RocketChat/Rocket.Chat.Electron/pull/3700</b>.</li>
<li>Install an agent and log in to it. Claude Code is the easiest: the agent view can install it and start the login for you. Codex, Grok and OpenCode are off by default. When one of them is installed, the model picker offers to turn it on.</li>
<li>In the app menu, select <b>Help &gt; Developer Mode</b>.</li>
<li>Select the <b>Agent</b> button (stars icon) in the top bar.</li>
<li>If a setup screen shows, follow its steps.</li>
<li>Select <b>Open personal access tokens</b>. Create a token in the workspace, then paste the token and your user ID in the agent view and select <b>Save</b>.</li>
</ol>`,
  sections: {
    intro: 'Ask about the workspace',
    starters: 'Ask about the workspace',
    room: 'Ask about the workspace',
    picker: 'Ask about the workspace',
    history: 'Find your conversations',
    usersetup: 'Settings',
  },
  // The dev profile can differ from the defaults that a tester sees.
  notes: {
    'Settings > Agent turns each agent on or off':
      'For a new install, the default access is Supervised: the agent asks before it runs a command.',
    'Use my Claude Code setup loads your CLAUDE.md, skills and MCP servers':
      'The switch is off by default. With it on, your own permission rules decide which tools run without a question.',
  },
  outro: `<h2>Also try</h2>
<ol><li>Right-click a message in the workspace and select <b>Send to agent</b>. The message goes to the composer as a link.</li>
<li>Type <b>#</b> in the composer to add a room, or <b>@</b> to mention a person.</li></ol>
<h2>Feedback</h2>
<p>Reply in the thread with what worked, what did not, and a screenshot. If an answer is wrong, send the question you asked. To turn the feature off, clear <b>Help &gt; Developer Mode</b>.</p>`,
};

export const options = {
  'user': {
    type: 'string',
    required: true,
    description:
      'A test user. The signed-in user has a direct message with it.',
  },
  'other': {
    type: 'string',
    description:
      'A second workspace for the "follows" scene. Without it, the scene is skipped.',
  },
  'model': {
    type: 'string',
    description:
      'The model to pick. Without it, the scene shows the picker only.',
  },
  'prompt': {
    type: 'string',
    default:
      'Who called whom in my direct messages with {user}, and when? Name each person as @username, link the first call, and end with a table: date, caller, result.',
    description: 'The first prompt. {user} becomes an @mention of --user.',
  },
  'follow-up': {
    type: 'string',
    default: 'Show that table as JSON.',
    description: 'The second prompt. Its answer must have a code block.',
  },
  'answer-timeout': {
    type: 'string',
    default: '300',
    description: 'Seconds to wait for each answer.',
  },
};

// A value as JavaScript source for the app to run. The escapes keep a "</script>" or a line separator in the value from ending the code.
const js = (value) =>
  JSON.stringify(value).replace(
    /[<>/\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

const COMPOSER = `document.querySelector('[data-agent-panel] textarea')`;
const conversationRow = (text) =>
  `[...document.querySelectorAll('ul[aria-label="Conversations"] > li [role=button]')].find((b) => visible(b) && b.innerText.includes(${js(text)}))`;
const SEPARATOR = `document.querySelector('[role=separator][aria-label="Resize the agent panel"]')`;
const demoTitle = (t) => `Demo ${t.runId}: direct messages with @${t.opt.user}`;
const firstPromptRow = (t) => conversationRow(t.opt.prompt.slice(0, 18));

// The panel starts each take at the same width. The separator takes arrow keys, 16 px each.
const PANEL_WIDTH = 460;
const setPanelWidth = (t) =>
  t.main(`
const width = await wc.executeJavaScript(${js(`(() => { const p = document.querySelector('[data-agent-panel]'); const s = ${SEPARATOR}; if (!p || !s || !s.getClientRects().length) return null; s.focus(); return p.getBoundingClientRect().width; })()`)});
if (width === null) return null;
const presses = Math.round((width - ${PANEL_WIDTH}) / 16);
for (let i = 0; i < Math.abs(presses); i++) {
  const keyCode = presses > 0 ? 'Right' : 'Left';
  wc.sendInputEvent({ type: 'keyDown', keyCode });
  wc.sendInputEvent({ type: 'keyUp', keyCode });
  await new Promise((r) => setTimeout(r, 15));
}
return presses;`);

const isStop = `(b) => visible(b) && b.getAttribute('aria-label') === 'Stop'`;
// The model picker opens from the composer toolbar. Its title names the agent.
const MODEL_BUTTON = `[...document.querySelectorAll('[data-agent-panel] button[aria-haspopup=dialog]')].find((b) => visible(b) && !b.disabled)`;
const PICKER = `document.querySelector('[role=dialog][aria-label="Model"]')`;
const railTab = (name) =>
  `[...document.querySelectorAll('[role=dialog] [role=toolbar][aria-label="Agent"] button')].find((b) => visible(b) && !b.disabled && (b.title ?? '').startsWith(${js(name)}))`;
// The usage meters of the open agent tab. Each title starts with the agent's name.
const meters = (name) =>
  `[...document.querySelectorAll(${js(`[role=dialog] [title^="${name} · "]`)})].filter(visible)`;
const REMOVE_ROOM = `[...document.querySelectorAll('[data-agent-panel] button[aria-label^="Remove from context:"]')].find(visible)`;
const ADD_ROOM = `[...document.querySelectorAll('[data-agent-panel] [aria-label^="Add to context:"]')].find(visible)`;
const ROOM_STARTER = 'Summarize what was said here.';
// A public room that the Home page of the workspace links.
const ROOM = 'react-native';
// Waits for the agent turn to end. The wait plays faster in the video.
const waitForTurn = async (t) => {
  t.ui(
    `await waitFor(() => [...document.querySelectorAll('[data-agent-panel] button')].find(${isStop}), 'Stop button', 30000);`
  );
  await t.sleep(6000);
  // A guide shows the answer, not the wait.
  if (!t.opt.guide)
    await t.caption(`Waiting for the agent (sped up ${t.opt.speed}×)`);
  await t.fast(() =>
    t.ui(
      `await waitFor(() => ![...document.querySelectorAll('[data-agent-panel] button')].find(${isStop}) && document.body, 'the end of the turn', ${Number(t.opt['answer-timeout']) * 1000});`
    )
  );
  await t.sleep(1500);
};

// An option of the @ and # popup whose name or second line is one of these texts.
const popupOption = (...texts) =>
  `[...document.querySelectorAll('[role=listbox][aria-busy=false] [role=option]')].find((o) => visible(o) && [...o.querySelectorAll('*')].some((e) => !e.children.length && ${js(texts)}.includes(e.textContent.trim())))`;

// The To-do list is off for the take, so it shows nowhere in this video.
let todoListWasOn = false;
const setTodoList = (t, on) =>
  t.main(
    `await electron.ipcMain._invokeHandlers.get('redux/action-dispatched')({ sender: wc }, { type: 'agent/settings-changed', payload: { todosEnabled: ${on} } }); await new Promise((r) => setTimeout(r, 600));`
  );

// The take runs with the default Claude Code setup: "Use my Claude Code setup" is off for new
// users. With it on, a large set of the user's own MCP servers puts the workspace tools behind
// tool search, and the first workspace call of a turn can fail.
let claudeUserSetupWasOn = false;
const readProviders = (t) =>
  t.main(
    `return JSON.parse(process.mainModule.require('fs').readFileSync(electron.app.getPath('userData') + '/config.json', 'utf8')).agentSettings?.providers ?? null;`
  );
const setClaudeUserSetup = (t, providers, on) =>
  t.main(
    `await electron.ipcMain._invokeHandlers.get('redux/action-dispatched')({ sender: wc }, { type: 'agent/settings-changed', payload: { providers: ${js({ ...providers, claude: { ...providers.claude, userSetup: on } })} } }); await new Promise((r) => setTimeout(r, 600));`
  );
let providersBefore = null;

// Types the prompt and picks the --user mention from the suggestions.
const typeWithMentions = async (t, text) => {
  const { user } = t.opt;
  let afterMention = false;
  for (const part of text.split(/(\{user\})/)) {
    if (part !== '{user}') {
      if (part) t.type(afterMention ? part.replace(/^ /, '') : part);
      afterMention = false;
      continue;
    }
    t.type(`@${user}`);
    try {
      const option = popupOption(`@${user}`, user);
      // A workspace can take several seconds to search one username.
      await t.fast(() => t.at('main', option, { timeout: 30000 }));
      await t.sleep(700);
      t.click('main', option);
      afterMention = true;
    } catch {
      t.step(`@${user} is not a suggestion: keep it as text`);
      t.key('escape');
    }
  }
};

/** The remove buttons of the quotes and links in the composer. A take can leave them in a draft. */
const CHIP_REMOVERS = `[...document.querySelectorAll('[data-agent-panel] [title^="Remove link:"], [data-agent-panel] [aria-label="Remove quote"], [data-agent-panel] [title="Remove quote"]')].filter(visible)`;

const clearComposer = (t) => {
  t.click('main', COMPOSER, { fx: 0.9 });
  t.key('a', 'cmd');
  t.key('delete');
};

export const prepare = async (t) => {
  const { user } = t.opt;
  todoListWasOn = t.main(
    `try { await electron.ipcMain._invokeHandlers.get('todos/list')({ sender: wc }); return true; } catch { return false; }`
  );
  if (todoListWasOn) setTodoList(t, false);
  providersBefore = readProviders(t);
  claudeUserSetupWasOn = providersBefore?.claude?.userSetup === true;
  if (claudeUserSetupWasOn) setClaudeUserSetup(t, providersBefore, false);
  const hasDirectMessage = t.run(
    'page',
    `const h = { 'X-User-Id': localStorage.getItem('Meteor.userId'), 'X-Auth-Token': localStorage.getItem('Meteor.loginToken') };
const ims = await fetch('/api/v1/im.list?count=300', { headers: h }).then((r) => r.json());
return (ims.ims ?? []).some((r) => (r.usernames ?? []).length === 2 && r.usernames.includes(${js(user)}));`
  );
  if (!hasDirectMessage) {
    throw new Error(
      `There is no direct message with @${user} in ${t.opt.server}.`
    );
  }
  // Each conversation from before this take stays blurred, also in search results, which show
  // matched text. Only the conversations that this take makes are readable.
  const oldIds = t.main(
    `const list = await electron.ipcMain._invokeHandlers.get('agent/list-conversations')({ sender: wc }, ${js(`https://${t.opt.server}/`)}); return list.map((c) => c.id);`
  );
  if (!oldIds.length) {
    throw new Error(
      `No conversations were found for https://${t.opt.server}/, so the tour cannot tell which ones to blur.`
    );
  }
  t.ui(`
byLabel('Show as side panel')?.click();
await sleep(300);
if (visible(document.querySelector('ul[aria-label="Conversations"]'))) byLabel('Conversations')?.click();
window.__demoOld = new Set(${js(oldIds)});
// A row of the list holds no conversation id; the React key of its card does.
const idOf = (li) => {
  let fiber = li[Object.keys(li).find((k) => k.startsWith('__reactFiber$'))];
  for (let i = 0; fiber && i < 8; i++, fiber = fiber.return) if (fiber.key) return fiber.key;
  return null;
};
clearInterval(window.__demoBlur);
window.__demoBlur = setInterval(() => {
  for (const li of document.querySelectorAll('ul[aria-label="Conversations"] > li')) {
    const id = li.querySelector('button') ? idOf(li) : null;
    li.style.filter = li.querySelector('button') && (!id || window.__demoOld.has(id)) ? 'blur(6px)' : '';
  }
}, 80);
if (!byLabel('Close the agent panel')) { byLabel('Agent')?.click(); await sleep(1500); }
byLabel('New conversation')?.click();
await sleep(600);
for (let i = 0; i < 10 && ${CHIP_REMOVERS}.length; i++) { ${CHIP_REMOVERS}[0].click(); await sleep(150); }`);
  setPanelWidth(t);
  if (t.scenes.includes('intro'))
    t.ui(`byLabel('Close the agent panel')?.click();`);
};

export const restore = async (t) => {
  t.ui(
    `clearInterval(window.__demoBlur); for (const li of document.querySelectorAll('ul[aria-label="Conversations"] > li')) li.style.filter = '';`
  );
  t.ui(
    `if (byLabel('Show as side panel')) { byLabel('Show as side panel').click(); await sleep(600); }`
  );
  setPanelWidth(t);
  if (todoListWasOn) setTodoList(t, true);
  if (claudeUserSetupWasOn) setClaudeUserSetup(t, providersBefore, true);
};

export const scenes = {
  async intro(t) {
    await t.caption(
      'The Agent button opens a side panel next to the workspace'
    );
    await t.sleep(2500);
    t.click('main', t.label('Agent'));
    await t.sleep(2200);
    if (
      !t.ui(`return visible(document.querySelector('[data-agent-panel]'));`)
    ) {
      const state = t.ui(
        `const p = document.querySelector('[data-agent-panel]'); return { panel: p && getComputedStyle(p).display, close: !!byLabel('Close the agent panel'), expand: !!byLabel('Expand'), focused: document.activeElement?.getAttribute('aria-label') };`
      );
      throw new Error(`The agent panel did not open: ${JSON.stringify(state)}`);
    }
    await t.caption('Drag the edge to resize the panel');
    const edge = t.at('main', SEPARATOR);
    t.hid('drag', edge.x, edge.y, edge.x - 120, edge.y);
    await t.sleep(1500);
  },

  async starters(t) {
    await t.caption('A new conversation offers starter prompts');
    t.click('main', t.label('New conversation'));
    await t.sleep(1200);
    if (t.ui(`return !!${COMPOSER}?.value`)) clearComposer(t);
    const chip = (n) =>
      `[...document.querySelectorAll('[data-agent-panel] .rcx-chip')].filter(visible)[${n}]`;
    t.move('main', chip(2));
    await t.sleep(700);
    t.move('main', chip(1));
    await t.sleep(700);
    await t.caption(
      'A click puts the prompt in the composer. It does not send it.'
    );
    t.click('main', chip(0));
    await t.sleep(2200);
    if (!t.ui(`return !!${COMPOSER}?.value`))
      throw new Error('The starter prompt is not in the composer.');
    clearComposer(t);
    await t.sleep(800);
  },

  async room(t) {
    // The Home page of the workspace links a public room.
    if (!t.run('page', `return location.pathname.startsWith('/home');`)) {
      t.run(
        'page',
        `history.pushState({ path: '/home' }, '', '/home'); dispatchEvent(new PopStateEvent('popstate', { state: { path: '/home' } }));`
      );
      await t.sleep(1500);
    }
    await t.caption('Open a room in the workspace');
    const roomLink = `[...document.querySelectorAll('a')].find((a) => visible(a) && a.textContent.trim() === ${js(`#${ROOM}`)})`;
    t.click('page', roomLink, { scroll: true });
    t.run(
      'page',
      `await waitFor(() => location.pathname === ${js(`/channel/${ROOM}`)} && document.body, 'the room', 15000);`
    );
    await t.caption(
      'The open room shows in the composer and goes with each message'
    );
    t.ui(
      `await waitFor(() => ${REMOVE_ROOM}, 'the open room in the composer', 10000);`
    );
    t.move('main', `${REMOVE_ROOM}.parentElement`, { fx: 0.35 });
    await t.sleep(2400);
    await t.caption('The starter prompts now ask about that room');
    const starter = `[...document.querySelectorAll('[data-agent-panel] .rcx-chip')].find((c) => visible(c) && c.textContent.trim() === ${js(ROOM_STARTER)})`;
    t.move('main', starter);
    await t.sleep(1800);
    t.click('main', starter);
    t.ui(
      `await waitFor(() => ${COMPOSER}?.value === ${js(ROOM_STARTER)} && document.body, 'the starter prompt in the composer', 5000);`
    );
    await t.sleep(1000);
    await t.caption('No link to paste: the open room goes with the prompt');
    t.click('main', t.label('Send'));
    await waitForTurn(t);
    await t.caption('The answer is about the open room');
    await t.sleep(3500);
  },

  async rooms(t) {
    await t.caption('Type # to search the rooms of the workspace');
    t.click('main', COMPOSER, { fx: 0.3 });
    t.type('#react-n');
    // Other rooms share the name, so the option must be this room exactly.
    const option = popupOption(ROOM, `#${ROOM}`);
    // A workspace can take several seconds to search.
    await t.fast(() => t.at('main', option, { timeout: 30000 }));
    await t.sleep(1500);
    t.click('main', option);
    try {
      t.ui(
        `await waitFor(() => ${COMPOSER}?.value.startsWith(${js(`#${ROOM} `)}) && document.body, 'the room in the composer', 5000);`
      );
      await t.caption('The room goes into the message');
      await t.sleep(2000);
    } finally {
      // A later prompt must not carry the room text.
      t.key('escape');
      clearComposer(t);
      await t.sleep(600);
    }
  },

  async links(t) {
    const CHIPS = `[...document.querySelectorAll('[data-agent-panel] a[data-agent-chip-kind="message"]')]`;
    const msgIds = t.ui(
      `return ${CHIPS}.map((a) => new URL(a.href).searchParams.get('msg'));`
    );
    // The answer links messages. One with replies leads into its thread.
    const replies = t.run(
      'page',
      `const h = { 'X-User-Id': localStorage.getItem('Meteor.userId'), 'X-Auth-Token': localStorage.getItem('Meteor.loginToken') };
const out = [];
for (const id of ${js(msgIds)}) {
  const r = id ? await fetch('/api/v1/chat.getMessage?msgId=' + id, { headers: h }).then((res) => res.json()) : {};
  out.push(r.message?.tcount ?? 0);
}
return out;`
    );
    const plain = replies.flatMap((n, i) => (n ? [] : [i])).slice(0, 2);
    const withThread = replies.findIndex((n) => n > 0);
    if (withThread < 0) throw new Error('No linked message has replies.');
    const open = async (i) => {
      const chip = `${CHIPS}[${i}]`;
      t.move('main', chip, { scroll: true });
      await t.sleep(900);
      t.click('main', chip);
      t.run(
        'page',
        `await waitFor(() => new URLSearchParams(location.search).get('msg') === ${js(msgIds[i])} && document.body, 'the linked message', 10000);`
      );
      await t.sleep(2600);
    };
    await t.caption(
      'Links in an answer open in the workspace, not in the browser'
    );
    for (const i of plain) await open(i);
    await t.caption('This message has replies: open its thread');
    // A linked reply opens its thread, which stays open: close it, so the room shows the message.
    t.run(
      'page',
      `if (location.pathname.includes('/thread/')) { const path = ${js(`/channel/${ROOM}`)}; history.pushState({ path }, '', path); dispatchEvent(new PopStateEvent('popstate', { state: { path } })); await waitFor(() => !location.pathname.includes('/thread/') && document.body, 'the closed thread', 10000); }`
    );
    await open(withThread);
    const viewThread = `[...document.querySelectorAll(${js(`[id="${msgIds[withThread]}"] button`)})].find((b) => visible(b) && b.textContent.trim() === 'View thread')`;
    // The link of a message with replies can open its thread by itself.
    if (!t.run('page', `return location.pathname.includes('/thread/');`))
      t.click('page', viewThread, { scroll: true });
    t.run(
      'page',
      `await waitFor(() => location.pathname.includes('/thread/') && document.body, 'the thread', 10000);`
    );
    await t.sleep(2000);
    await t.caption('Ask about the thread: it goes with the message');
    t.click('main', t.label('New conversation'));
    t.ui(
      `await waitFor(() => ${REMOVE_ROOM}?.getAttribute('aria-label').endsWith('Thread') && document.body, 'the thread in the composer', 10000);`
    );
    t.move('main', `${REMOVE_ROOM}.parentElement`, { fx: 0.35 });
    await t.sleep(1800);
    const starter = `[...document.querySelectorAll('[data-agent-panel] .rcx-chip')].find((c) => visible(c) && c.textContent.trim() === ${js(ROOM_STARTER)})`;
    t.click('main', starter);
    t.ui(
      `await waitFor(() => ${COMPOSER}?.value === ${js(ROOM_STARTER)} && document.body, 'the starter prompt in the composer', 5000);`
    );
    await t.sleep(800);
    t.click('main', t.label('Send'));
    await waitForTurn(t);
    await t.caption('The answer is about that thread');
    await t.sleep(3500);
  },

  async picker(t) {
    await t.caption('One model picker for every agent');
    // A conversation keeps its agent, so the picker opens in a new one to switch agents.
    t.click('main', t.label('New conversation'));
    await t.sleep(1000);
    t.click('main', MODEL_BUTTON, { timeout: 30000 });
    t.ui(`await waitFor(() => ${PICKER}, 'the model picker', 5000);`);
    await t.sleep(1500);
    const claude = meters('Claude Code');
    if (t.exists(`${claude}[0]`)) {
      await t.caption('Under the models: how much of the plan is left');
      t.move('main', `${claude}[0]`);
      await t.sleep(2600);
      t.move('main', `${claude}.at(-1)`);
      await t.sleep(2200);
    } else {
      t.step('no Claude Code usage: skip the meters');
    }
    if (t.exists(railTab('Codex'))) {
      await t.caption('The rail switches between agents');
      t.click('main', railTab('Codex'));
      t.ui(
        `await waitFor(() => document.querySelector('[role=dialog] [role=listbox][aria-label="Codex"]'), 'the Codex models', 5000);`
      );
      await t.sleep(2400);
      t.click('main', railTab('Claude Code'));
      t.ui(
        `await waitFor(() => document.querySelector('[role=dialog] [role=listbox][aria-label="Claude Code"]'), 'the Claude Code models', 5000);`
      );
      await t.sleep(1000);
    }
    if (t.opt.model) {
      await t.caption('Pick the model and its effort');
      t.click(
        'main',
        `[...document.querySelectorAll('[role=dialog] [role=option]')].find((o) => visible(o) && o.textContent.trim().startsWith(${js(t.opt.model)}))`
      );
      await t.sleep(1000);
    }
    t.key('escape');
    t.ui(
      `await waitFor(() => !${PICKER} && document.body, 'the picker to close', 5000);`
    );
    await t.sleep(600);
  },

  async ask(t) {
    if (t.exists(REMOVE_ROOM)) {
      await t.caption(
        'This question is not about the open room: its cross removes it'
      );
      t.move('main', `${REMOVE_ROOM}.parentElement`, { fx: 0.35 });
      await t.sleep(1400);
      t.click('main', REMOVE_ROOM);
      t.ui(`await waitFor(() => ${ADD_ROOM}, 'the removed room', 5000);`);
      await t.sleep(1800);
    }
    await t.caption('Type @ to mention a person');
    t.click('main', COMPOSER, { fx: 0.3 });
    await typeWithMentions(t, t.opt.prompt);
    await t.sleep(900);
    t.key('return');
  },

  async working(t) {
    await t.caption(
      'Each step reads in plain words, and the status line counts the time'
    );
    await waitForTurn(t);
  },

  async fold(t) {
    await t.caption('A finished turn folds its work into one row');
    const summary = `[...document.querySelectorAll('[data-turn-work] > summary')].at(-1)`;
    t.click('main', summary, { scroll: true });
    await t.sleep(2800);
    t.click('main', summary);
    await t.sleep(1000);
  },

  async usercard(t) {
    const { user } = t.opt;
    await t.caption("Hover a name to see the person's user card");
    // The first mention: the answer names the person first, above the table rows.
    const name = `[...document.querySelectorAll('[data-agent-panel] [data-uid]')].find((e) => ${js([`@${user}`, user])}.includes(e.textContent.trim()))`;
    if (!t.exists(name)) {
      t.step(`no @${user} in the answer: skip the user card`);
      return;
    }
    // The card is core's user card, with a Direct message action.
    const dmButton = `[...document.querySelectorAll('button')].find((b) => visible(b) && (b.textContent.includes('Direct message') || [b.title, b.getAttribute('aria-label')].includes('Direct message')))`;
    // The card opens in a layer outside the panel: the top of that layer must name the user.
    const card = `(() => { const b = ${dmButton}; if (!b) return null; const panel = document.querySelector('[data-agent-panel]'); let c = b; while (c.parentElement && !c.parentElement.contains(panel)) c = c.parentElement; return c.textContent.includes(${js(user)}) ? c : null; })()`;
    // The path to the name can cross other names, and the card of one of them can open and stay.
    for (let attempt = 1; ; attempt++) {
      t.move('main', name, { scroll: true });
      try {
        t.ui(
          `await waitFor(() => ${card}, 'the user card with a Direct message button', 6000);`
        );
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        t.step('another card opened: move away and hover the name again');
        t.move('main', COMPOSER, { fx: 0.5 });
        await t.sleep(1200);
      }
    }
    await t.sleep(2500);
    await t.caption('The card opens a direct message in the workspace');
    t.click('main', dmButton);
    await t.sleep(3200);
    if (!t.run('page', `return location.pathname.startsWith('/direct/');`)) {
      throw new Error('The workspace does not show the direct message.');
    }
  },

  async jump(t) {
    await t.caption('Scroll up, then Jump to latest goes back to the end');
    t.move('main', `document.querySelector('[data-agent-panel] [role=log]')`, {
      fy: 0.4,
    });
    t.hid('scroll', 500);
    await t.sleep(400);
    t.hid('scroll', 500);
    await t.sleep(1200);
    // A record of the scroll state, to tell a missing button from a scroll that did not happen.
    console.log(
      '[jump]',
      JSON.stringify(
        t.ui(
          `const all = [...document.querySelectorAll('[data-agent-panel] *')].filter((e) => e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)); return { scrollers: all.map((e) => [e.getAttribute('role'), Math.round(e.scrollHeight - e.scrollTop - e.clientHeight)]), pill: [...document.querySelectorAll('[data-agent-panel] button')].some((b) => visible(b) && b.textContent.includes('Jump to latest')) };`
        )
      )
    );
    // The button has text and no label.
    t.click(
      'main',
      `[...document.querySelectorAll('[data-agent-panel] button')].find((b) => visible(b) && b.textContent.trim().endsWith('Jump to latest'))`
    );
    await t.sleep(1600);
  },

  async reply(t) {
    await t.caption('An answer has Copy and Reply');
    // The Copy and Reply buttons show while the pointer is over the answer.
    const answer = `[...document.querySelectorAll('[data-agent-panel] [data-agent-answer]')].at(-1)?.firstElementChild`;
    t.move('main', answer, { scroll: true });
    await t.sleep(1000);
    const reply = `[...document.querySelectorAll('[data-agent-panel] button[aria-label="Reply"]')].filter(visible).at(-1)`;
    t.move('main', reply);
    await t.sleep(600);
    t.click('main', reply);
    await t.sleep(1800);
    await t.caption('Reply puts the answer in the composer as a quote');
    await t.sleep(1200);
    t.click('main', t.label('Remove quote'));
    await t.sleep(800);
  },

  async code(t) {
    await t.caption('Ask a follow-up in the same conversation');
    t.click('main', COMPOSER, { fx: 0.3 });
    t.type(t.opt['follow-up']);
    await t.sleep(600);
    t.key('return');
    await waitForTurn(t);
    await t.caption('Code blocks use the workspace code colors and have Copy');
    // The newest code block, also below the fold. A filter for visible blocks picks an older one.
    const copy = `[...document.querySelectorAll('[data-agent-panel] [data-agent-block-bar] button')].at(-1)`;
    if (!t.exists(copy)) {
      t.step('no code block in the answer: skip');
      return;
    }
    t.move('main', copy, { scroll: true });
    await t.sleep(800);
    t.clipboard.clear();
    t.click('main', copy);
    await t.sleep(2000);
    const copied = t.clipboard.read();
    t.step(`copied: ${copied.slice(0, 60).replace(/\s+/g, ' ')}`);
    if (!copied.trim()) throw new Error('Copy put nothing on the clipboard.');
  },

  async recall(t) {
    await t.caption(
      'In an empty composer, ArrowUp brings back the last prompt'
    );
    t.click('main', COMPOSER, { fx: 0.3 });
    await t.sleep(400);
    t.key('up');
    await t.sleep(2000);
    t.key('a', 'cmd');
    t.key('delete');
    await t.caption('Each conversation keeps its own draft');
    t.type('Ask who missed the call');
    await t.sleep(900);
    t.click('main', t.label('New conversation'));
    await t.sleep(1600);
    t.click('main', t.label('Conversations'));
    await t.sleep(1200);
    t.click('main', firstPromptRow(t));
    await t.sleep(2400);
    if (!t.ui(`return ${COMPOSER}?.value === 'Ask who missed the call';`)) {
      throw new Error('The draft did not come back.');
    }
    clearComposer(t);
    await t.sleep(600);
  },

  async manage(t) {
    const title = demoTitle(t);
    await t.caption('Rename and pin conversations from their menu');
    t.click('main', t.label('Conversations'));
    await t.sleep(1200);
    t.rclick('main', firstPromptRow(t));
    await t.pickMenuItem('Re');
    t.ui(
      `await waitFor(() => document.activeElement?.getAttribute('aria-label') === 'Rename' && document.activeElement, 'the rename field', 5000);`
    );
    await t.sleep(500);
    t.key('a', 'cmd');
    t.type(title);
    t.key('return');
    await t.sleep(1500);
    t.rclick('main', conversationRow(title));
    await t.pickMenuItem('Pi');
    await t.caption('A pinned conversation stays at the top of the list');
    t.ui(
      `await waitFor(() => [...document.querySelectorAll('ul[aria-label="Conversations"] > li')].find((li) => li.innerText.includes(${js(title)}) && li.querySelector('[title="Pinned"]')), 'the pin icon', 5000);`
    );
    await t.sleep(2500);
    await t.caption('The same menu unpins it');
    t.rclick('main', conversationRow(title));
    await t.pickMenuItem('Un');
    await t.sleep(1800);
    await t.caption('Search finds words in titles, prompts and answers');
    t.click('main', `document.querySelector('input[aria-label="Search"]')`);
    t.type('call');
    await t.sleep(2800);
    t.key('a', 'cmd');
    t.key('delete');
    await t.sleep(800);
    t.click('main', conversationRow(title));
    await t.sleep(1200);
  },

  async follows(t) {
    if (!t.opt.other) {
      t.step('no --other workspace: skip');
      return;
    }
    await t.caption('The side panel follows the selected workspace tab');
    const tab = (host) =>
      `[...document.querySelectorAll('button')].find((b) => visible(b) && (b.getAttribute('aria-label') ?? '').includes(${js(`://${host}`)}))`;
    t.click('main', tab(t.opt.other));
    await t.sleep(3200);
    t.click('main', tab(t.opt.server));
    await t.sleep(2200);
  },

  async expand(t) {
    await t.caption(
      'Expand gives the agent the full area, with a workspace selector'
    );
    t.click('main', t.label('Expand'));
    await t.sleep(1500);
    if (
      !t.ui(
        `return visible(document.querySelector('ul[aria-label="Conversations"]'));`
      )
    ) {
      t.click('main', t.label('Conversations'));
    }
    await t.sleep(2800);
    t.click('main', t.label('Show as side panel'));
    await t.sleep(1500);
    if (
      t.ui(
        `return visible(document.querySelector('ul[aria-label="Conversations"]'));`
      )
    ) {
      t.click('main', conversationRow(demoTitle(t)));
      await t.sleep(1000);
    }
  },

  async history(t) {
    await t.caption('The back arrow opens the list of conversations');
    t.click('main', t.label('Conversations'));
    t.ui(
      `await waitFor(() => visible(document.querySelector('ul[aria-label="Conversations"]')) && document.body, 'the conversation list', 5000);`
    );
    await t.sleep(1500);
    await t.caption('Each conversation shows the room where it started');
    // The tour blurs the rows from before it; a tag of this run's conversation is clear.
    const tag = `[...document.querySelectorAll('ul[aria-label="Conversations"] > li .rcx-tag')].find((tag) => visible(tag) && !tag.closest('li').style.filter)`;
    t.move('main', tag);
    await t.sleep(2200);
    t.click('main', tag);
    t.ui(
      `await waitFor(() => !visible(document.querySelector('ul[aria-label="Conversations"]')) && document.body, 'the conversation', 5000);`
    );
    await t.sleep(1000);
  },

  async usersetup(t) {
    await t.caption('Settings > Agent turns each agent on or off');
    t.main(`
electron.Menu.getApplicationMenu().getMenuItemById('settings').click();
for (let i = 0; i < 50 && !settingsWindow(); i++) await new Promise((r) => setTimeout(r, 100));
const settings = settingsWindow();
if (!settings) throw new Error('The Settings window did not open.');
// The recording shows the main window only, so Settings opens over it.
const b = win.getBounds();
settings.setBounds({ x: b.x + 60, y: b.y + 60, width: b.width - 120, height: b.height - 120 });
settings.focus();
await new Promise((r) => setTimeout(r, 1200));`);
    t.click(
      'settings',
      `document.getElementById('settings-section-tab-agent')`
    );
    t.run(
      'settings',
      `await waitFor(() => byLabel('Claude Code launch options'), 'the Claude Code block', 5000);`
    );
    await t.sleep(1800);
    await t.caption(
      'Use my Claude Code setup loads your CLAUDE.md, skills and MCP servers'
    );
    t.click('settings', t.label('Claude Code launch options'), {
      scroll: true,
    });
    const toggle = `[...document.querySelectorAll('label')].find((l) => visible(l) && l.textContent.trim() === 'Use my Claude Code setup')`;
    t.run(
      'settings',
      `await waitFor(() => ${toggle}, 'the user setup switch', 5000);`
    );
    // The options open with an animation: scroll after it, then point.
    await t.sleep(800);
    t.run('settings', `${toggle}.scrollIntoView({ block: 'center' });`);
    await t.sleep(800);
    t.move('settings', toggle);
    await t.sleep(3500);
    t.main(`settingsWindow()?.close();`);
    await t.sleep(800);
  },

  async sendto(t) {
    if (!t.run('page', `return location.pathname.startsWith('/direct/');`)) {
      t.step(
        'the workspace does not show the direct message: skip Send to agent'
      );
      return;
    }
    await t.caption('Right-click a message: Send to agent');
    // A short text message, such as "teste" or "asdasd", not a call card.
    t.rclick(
      'page',
      `(() => { const all = [...document.querySelectorAll('[aria-roledescription=message]')].filter((e) => { const r = e.getBoundingClientRect(); return visible(e) && r.top > 80 && r.bottom < innerHeight - 120; }); const text = all.filter((e) => !/call/i.test(e.innerText)); const pick = text.filter((e) => /\\b(teste|oi|asd\\w*|dasd\\w*)\\s*$/i.test(e.innerText.trim())).at(-1) ?? text.at(-1) ?? all.at(-1); return pick?.querySelector('[data-qa-type=message-body]') ?? pick; })()`,
      { fx: 0.3, fy: 0.6 }
    );
    await t.pickMenuItem('Send to');
    await t.sleep(1500);
    await t.caption('The message arrives as a link in the composer');
    const link = `document.querySelector('[data-agent-panel] [title^="Remove link:"]')`;
    if (!t.exists(link))
      throw new Error('The message link is not in the composer.');
    await t.sleep(2500);
    // Send to agent also quotes the selected text. Remove each item, so the draft stays empty.
    for (let i = 0; i < 5 && t.exists(`${CHIP_REMOVERS}[0]`); i++) {
      t.click('main', `${CHIP_REMOVERS}[0]`);
      await t.sleep(600);
    }
    if (t.exists(`${CHIP_REMOVERS}[0]`))
      throw new Error('A quote or a link stays in the composer.');
  },

  async outro(t) {
    await t.caption('Agent view: on in Help > Developer Mode');
    await t.sleep(3000);
    await t.caption('');
    await t.sleep(800);
  },
};
