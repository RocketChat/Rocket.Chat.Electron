// A tour of the To-do list in the agent panel (Help > Developer Mode). It adds messages of a
// public room from the message menu, adds a task, sets items aside, files them in a list, and
// hands them to the agent. The Home page of --server must link #react-native.
//
//   node skills/feature-tour/scripts/record.mjs skills/feature-tour/tours/todos.mjs \
//     --server chat.example.com
//
// The tour removes the To-do items and lists that it made when it ends, unless --keep is given.
// It acts only on the ids that it made in the same run. Back up userData/todos/todos.db first.
// The agent conversations that it makes stay in the dev profile. Delete them in the app.
//
// The scenes type and wait one step after another, by design.
/* eslint-disable no-await-in-loop */

export const guide = {
  title: 'To-do list in Rocket.Chat Desktop',
  intro: `<p>Keep the messages that you must answer on a list until they are done. The list is a tab of the agent panel. Your agent can read the list, add items and check which ones you already answered.</p>
<h2>Set up</h2>
<ol>
<li>Install the test build. The installers for macOS, Windows and Linux are at the top of <b>github.com/RocketChat/Rocket.Chat.Electron/pull/3700</b>.</li>
<li>In the app menu, select <b>Help &gt; Developer Mode</b>.</li>
<li>Select the <b>Agent</b> button (stars icon) in the top bar. The To-do tab is beside the conversations.</li>
</ol>`,
  sections: {
    intro: 'Open the list',
    add: 'Add items',
    task: 'Add items',
    note: 'Add items',
    open: 'Add items',
    later: 'Set items aside',
    done: 'Set items aside',
    waiting: 'Set items aside',
    lists: 'Lists',
    ask: 'Work with the agent',
    agentadd: 'Work with the agent',
    review: 'Work with the agent',
    settings: 'Settings',
  },
  outro: `<h2>Feedback</h2>
<p>Reply in the thread with what worked, what did not, and a screenshot. To turn the list off, clear <b>Settings &gt; Agent &gt; To-do list</b>.</p>`,
};

export const options = {
  'list': {
    type: 'string',
    default: 'Release 4.20',
    description: 'The name of the list that the tour makes.',
  },
  'task': {
    type: 'string',
    default: 'Send the release notes to QA',
    description: 'The task that the tour types.',
  },
  'keep': {
    type: 'boolean',
    default: false,
    description: 'Keep the To-do items and lists that the tour made.',
  },
  'answer-timeout': {
    type: 'string',
    default: '300',
    description: 'Seconds to wait for each answer of the agent.',
  },
};

// A value as JavaScript source for the app to run. The escapes keep a "</script>" or a line separator in the value from ending the code.
const js = (value) =>
  JSON.stringify(value).replace(
    /[<>/\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );

// A public room that the Home page of the workspace links.
const ROOM = 'react-native';
const PANEL_WIDTH = 460;
const COMPOSER = `document.querySelector('[data-agent-panel] textarea')`;
const SEPARATOR = `document.querySelector('[role=separator][aria-label="Resize the agent panel"]')`;
// The Agent button names the count of the To-do list in its label, so it is found by the start of the label.
const AGENT_BUTTON = `[...document.querySelectorAll('button')].find((b) => visible(b) && (b.getAttribute('aria-label') ?? '').startsWith('Agent'))`;
const tab = (name) =>
  `[...document.querySelectorAll('[data-agent-panel] [role=tab]')].find((t) => visible(t) && t.textContent.trim().startsWith(${js(name)}))`;
// The id of a To-do item or a conversation is the React key of its row.
const KEY_OF = `((li) => { let f = li[Object.keys(li).find((k) => k.startsWith('__reactFiber$'))]; for (let i = 0; f && i < 8; i++, f = f.return) if (f.key) return f.key; return null; })`;
const row = (id) =>
  `[...document.querySelectorAll('[data-agent-panel] ul[aria-label] > li')].find((li) => ${KEY_OF}(li) === ${js(id)})`;
const inRow = (id, selector) => `${row(id)}?.querySelector(${js(selector)})`;
const menuItem = (text) =>
  `[...document.querySelectorAll('[role=menu] [role=menuitem]')].find((i) => visible(i) && i.textContent.trim() === ${js(text)})`;
const option = (text) =>
  `[...document.querySelectorAll('[role=listbox] [role=option]')].find((o) => visible(o) && o.textContent.trim() === ${js(text)})`;
const isStop = `(b) => visible(b) && b.getAttribute('aria-label') === 'Stop'`;
/** The remove buttons of the quotes and links in the composer. */
const CHIP_REMOVERS = `[...document.querySelectorAll('[data-agent-panel] [title^="Remove link:"], [data-agent-panel] [aria-label="Remove quote"]')].filter(visible)`;
// The last plain text line of a message that is on screen, clear of the room header and composer, and not a name or a link. Messages can be taller than the room.
const VISIBLE_LINE = `((m) => !/joined the channel|left the channel/.test(m.innerText) && [...m.querySelectorAll('*')].filter((c) => { const r = c.getBoundingClientRect(); return r.height > 0 && r.top > 110 && r.bottom < innerHeight - 170 && !c.closest('a, button, [data-uid]') && [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 12); }).at(-1))`;
// The messages of the open room with a line on screen.
const ROOM_MESSAGES = `[...document.querySelectorAll('[aria-roledescription=message]')].filter((e) => visible(e) && e.id && ${VISIBLE_LINE}(e))`;

const call = (t, channel, ...args) =>
  t.main(
    `return electron.ipcMain._invokeHandlers.get(${js(channel)})({ sender: wc }, ...${js(args)});`
  );
const isTodoListOn = (t) =>
  t.main(
    `try { await electron.ipcMain._invokeHandlers.get('todos/list')({ sender: wc }); return true; } catch { return false; }`
  );
const setTodoList = (t, on) =>
  t.main(
    `await electron.ipcMain._invokeHandlers.get('redux/action-dispatched')({ sender: wc }, { type: 'agent/settings-changed', payload: { todosEnabled: ${on} } }); await new Promise((r) => setTimeout(r, 600));`
  );

// The state from before the take. The tour removes only what it made, and puts back what an agent changed.
let before = null;
let turnedOn = false;

// The take runs with the default Claude Code setup: "Use my Claude Code setup" is off for new
// users. With it on, a large set of the user's own MCP servers puts the To-do and workspace
// tools behind tool search, and the first call of a turn can fail.
let providersBefore = null;
const readProviders = (t) =>
  t.main(
    `return JSON.parse(process.mainModule.require('fs').readFileSync(electron.app.getPath('userData') + '/config.json', 'utf8')).agentSettings?.providers ?? null;`
  );
const setClaudeUserSetup = (t, providers, on) =>
  t.main(
    `await electron.ipcMain._invokeHandlers.get('redux/action-dispatched')({ sender: wc }, { type: 'agent/settings-changed', payload: { providers: ${js({ ...providers, claude: { ...providers.claude, userSetup: on } })} } }); await new Promise((r) => setTimeout(r, 600));`
  );

const madeItems = (t) =>
  call(t, 'todos/list').filter(({ id }) => !before.items.has(id));
const waitForItem = async (t, test, what) => {
  for (let i = 0; i < 100; i++) {
    const item = madeItems(t).find(test);
    if (item) return item;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`not found: ${what}`);
};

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

// Waits for the agent turn to end. The wait plays faster in the video.
const waitForTurn = async (t) => {
  t.ui(
    `await waitFor(() => [...document.querySelectorAll('[data-agent-panel] button')].find(${isStop}), 'Stop button', 30000);`
  );
  await t.sleep(5000);
  if (!t.opt.guide)
    await t.caption(`Waiting for the agent (sped up ${t.opt.speed}×)`);
  await t.fast(() =>
    t.ui(
      `await waitFor(() => ![...document.querySelectorAll('[data-agent-panel] button')].find(${isStop}) && document.body, 'the end of the turn', ${Number(t.opt['answer-timeout']) * 1000});`
    )
  );
  await t.sleep(1500);
};

/** Opens the list of the side panel on the To-do tab. */
const openTodoTab = async (t) => {
  if (!t.exists(tab('To-do'))) t.click('main', t.label('Conversations'));
  t.ui(`await waitFor(() => ${tab('To-do')}, 'the To-do tab', 5000);`);
  if (t.ui(`return ${tab('To-do')}.getAttribute('aria-selected') !== 'true';`))
    t.click('main', tab('To-do'));
  t.ui(
    `await waitFor(() => document.querySelector('[data-agent-panel] input[aria-label="Add a task"]'), 'the To-do list', 5000);`
  );
};

const showView = async (t, name) => {
  t.click('main', tab(name));
  t.ui(
    `await waitFor(() => ${tab(name)}?.getAttribute('aria-selected') === 'true' && document.body, ${js(`the ${name} view`)}, 5000);`
  );
};

const pickFilter = async (t, name) => {
  t.click('main', t.label('List'));
  t.ui(
    `await waitFor(() => ${option(name)}, ${js(`the option ${name}`)}, 5000);`
  );
  await t.sleep(600);
  t.click('main', option(name));
  t.ui(
    `await waitFor(() => byLabel('List')?.textContent.trim().startsWith(${js(name)}) && document.body, 'the list filter', 5000);`
  );
};

const rowMenu = async (t, id, item) => {
  t.move('main', row(id), { fx: 0.4 });
  await t.sleep(500);
  t.click('main', inRow(id, 'button[title="More actions"]'));
  t.ui(
    `await waitFor(() => ${menuItem(item)}, ${js(`the item ${item}`)}, 5000);`
  );
  await t.sleep(700);
  t.click('main', menuItem(item));
};

/** Right-clicks a message of the open room and picks Add to To-do, in a list when lists exist. */
const addFromMessage = async (t, messageId, list) => {
  t.rclick(
    'page',
    `${VISIBLE_LINE}(document.getElementById(${js(messageId)}))`,
    { fx: 0.3 }
  );
  t.waitForMenu();
  t.type('Add to T');
  await t.sleep(400);
  if (call(t, 'todos/lists').length > 0) {
    // With lists, the item opens a submenu: the Inbox, then each list.
    t.key('right');
    await t.sleep(900);
    t.type(list ?? 'Inbox');
    await t.sleep(400);
  }
  t.key('return');
  return waitForItem(
    t,
    (item) => item.messageId === messageId,
    'the new To-do item'
  );
};

export const prepare = async (t) => {
  turnedOn = !isTodoListOn(t);
  if (turnedOn) setTodoList(t, true);
  providersBefore = readProviders(t);
  if (providersBefore?.claude?.userSetup === true)
    setClaudeUserSetup(t, providersBefore, false);
  before = {
    items: new Map(call(t, 'todos/list').map((item) => [item.id, item])),
    lists: new Set(call(t, 'todos/lists').map(({ id }) => id)),
  };
  if (call(t, 'todos/lists').some(({ name }) => name === t.opt.list)) {
    throw new Error(
      `A list named "${t.opt.list}" exists. Remove it, or pass another --list.`
    );
  }
  const oldConversations = call(
    t,
    'agent/list-conversations',
    `https://${t.opt.server}/`
  ).map(({ id }) => id);
  // Each item and conversation from before this take stays blurred. Only what this take makes is readable.
  t.ui(`
window.__demoOld = new Set(${js([...before.items.keys(), ...oldConversations])});
clearInterval(window.__demoBlur);
window.__demoBlur = setInterval(() => {
  for (const li of document.querySelectorAll('[data-agent-panel] ul[aria-label] > li')) {
    const id = ${KEY_OF}(li);
    li.style.filter = !id || window.__demoOld.has(id) ? 'blur(6px)' : '';
  }
}, 80);
byLabel('Show as side panel')?.click();
await sleep(300);
if (!byLabel('Close the agent panel')) { ${AGENT_BUTTON}?.click(); await sleep(1500); }
if (byLabel('Conversations')) { byLabel('Conversations').click(); await sleep(400); }
${tab('Conversations')}?.click();
await sleep(300);
byLabel('New conversation')?.click();
await sleep(600);
for (let i = 0; i < 10 && ${CHIP_REMOVERS}.length; i++) { ${CHIP_REMOVERS}[0].click(); await sleep(150); }`);
  setPanelWidth(t);
  // The room of the items, opened from the Home page.
  t.run(
    'page',
    `if (!location.pathname.startsWith('/home')) { history.pushState({ path: '/home' }, '', '/home'); dispatchEvent(new PopStateEvent('popstate', { state: { path: '/home' } })); }
const link = await waitFor(() => [...document.querySelectorAll('a')].find((a) => visible(a) && a.textContent.trim() === ${js(`#${ROOM}`)}), 'the room link on Home', 15000);
link.click();
await waitFor(() => location.pathname === ${js(`/channel/${ROOM}`)} && ${ROOM_MESSAGES}.length >= 2 && document.body, 'the messages of the room', 20000);`
  );
  if (t.scenes.includes('intro'))
    t.ui(`byLabel('Close the agent panel')?.click();`);
};

export const restore = async (t) => {
  t.ui(
    `clearInterval(window.__demoBlur); for (const li of document.querySelectorAll('[data-agent-panel] ul[aria-label] > li')) li.style.filter = '';`
  );
  if (before) {
    const items = call(t, 'todos/list');
    // An agent can change an item from before the take: put each change back.
    for (const item of items) {
      const old = before.items.get(item.id);
      if (!old) continue;
      const changes = {};
      if (!!old.doneAt !== !!item.doneAt) changes.done = !!old.doneAt;
      for (const field of ['note', 'listId', 'laterUntil', 'waitingFor']) {
        if (old[field] !== item[field]) changes[field] = old[field] ?? null;
      }
      if (Object.keys(changes).length) {
        t.step(
          `put back the changes of an earlier item: ${Object.keys(changes).join(', ')}`
        );
        call(t, 'todos/update', item.id, changes);
      }
    }
    if (!t.opt.keep) {
      // The items first: a list with items asks before it goes.
      for (const { id } of items.filter(({ id }) => !before.items.has(id)))
        call(t, 'todos/remove', id);
      for (const { id } of call(t, 'todos/lists').filter(
        ({ id }) => !before.lists.has(id)
      ))
        call(t, 'todos/remove-list', id);
    }
  }
  t.ui(
    `if (byLabel('Show as side panel')) { byLabel('Show as side panel').click(); await sleep(600); } ${tab('Conversations')}?.click();`
  );
  setPanelWidth(t);
  if (turnedOn) setTodoList(t, false);
  if (providersBefore?.claude?.userSetup === true)
    setClaudeUserSetup(t, providersBefore, true);
};

// The items that the scenes make, by role.
const made = {};

export const scenes = {
  async intro(t) {
    await t.caption(
      'The Agent button counts the To-do items that need you now'
    );
    t.move('main', AGENT_BUTTON);
    await t.sleep(2600);
    t.click('main', AGENT_BUTTON);
    t.ui(
      `await waitFor(() => visible(document.querySelector('[data-agent-panel]')) && document.body, 'the agent panel', 5000);`
    );
    await t.sleep(1000);
    await t.caption('The To-do tab sits beside the conversations');
    await openTodoTab(t);
    await t.sleep(2200);
  },

  async add(t) {
    await openTodoTab(t);
    await t.caption('Right-click a message: Add to To-do');
    const messageId = t.run('page', `return ${ROOM_MESSAGES}.at(-1).id;`);
    made.message = await addFromMessage(t, messageId);
    await t.caption('The item keeps the message, its room and its author');
    t.move('main', row(made.message.id), { fx: 0.4 });
    await t.sleep(2800);
  },

  async task(t) {
    await t.caption('Type a task, then press Enter');
    t.click(
      'main',
      `document.querySelector('[data-agent-panel] input[aria-label="Add a task"]')`
    );
    t.type(t.opt.task);
    await t.sleep(600);
    t.key('return');
    made.task = await waitForItem(
      t,
      (item) => item.note === t.opt.task && !item.permalink,
      'the new task'
    );
    await t.sleep(1800);
  },

  async note(t) {
    await t.caption('A note says what to do about the message');
    await rowMenu(t, made.message.id, 'Edit note');
    t.ui(
      `await waitFor(() => document.activeElement?.getAttribute('aria-label') === 'Note' && document.activeElement, 'the note field', 5000);`
    );
    t.type('Answer with the link to the setup docs');
    await t.sleep(500);
    t.key('return');
    await waitForItem(
      t,
      (item) => item.id === made.message.id && item.note,
      'the note'
    );
    await t.sleep(2200);
  },

  async open(t) {
    t.run(
      'page',
      `history.pushState({ path: '/home' }, '', '/home'); dispatchEvent(new PopStateEvent('popstate', { state: { path: '/home' } }));`
    );
    await t.sleep(1200);
    await t.caption('A click on the item opens the message again');
    t.click('main', inRow(made.message.id, 'button[title="Open the message"]'));
    t.run(
      'page',
      `await waitFor(() => location.pathname === ${js(`/channel/${ROOM}`)} && document.body, 'the message in its room', 15000);`
    );
    await t.sleep(2800);
  },

  async later(t) {
    await t.caption('Later sets an item aside until a date');
    await rowMenu(t, made.task.id, 'Later: tomorrow');
    await waitForItem(
      t,
      (item) => item.id === made.task.id && item.laterUntil,
      'the date of the task'
    );
    await t.sleep(1200);
    await t.caption('It comes back to Now at that time, with a reminder');
    await showView(t, 'Later');
    t.move('main', row(made.task.id), { fx: 0.4 });
    await t.sleep(2800);
  },

  async done(t) {
    await t.caption('Check an item when it is done');
    if (!t.exists(row(made.task.id))) await showView(t, 'Later');
    t.click('main', inRow(made.task.id, 'input[type=checkbox]'));
    await waitForItem(
      t,
      (item) => item.id === made.task.id && item.doneAt,
      'the done task'
    );
    await t.sleep(800);
    await showView(t, 'Done');
    await t.sleep(2400);
    await showView(t, 'Now');
    await t.sleep(600);
  },

  async waiting(t) {
    await t.caption('Waiting keeps what the item waits for');
    await rowMenu(t, made.message.id, 'Waiting for…');
    t.ui(
      `await waitFor(() => document.activeElement?.getAttribute('aria-label') === 'What do you wait for?' && document.activeElement, 'the waiting field', 5000);`
    );
    t.type('The docs team');
    await t.sleep(500);
    t.key('return');
    await waitForItem(
      t,
      (item) => item.id === made.message.id && item.waitingFor,
      'the waiting item'
    );
    await showView(t, 'Waiting');
    await t.caption('A reply in the thread of the message brings it back');
    t.move('main', row(made.message.id), { fx: 0.4 });
    await t.sleep(2800);
    await showView(t, 'Now');
    await t.sleep(600);
  },

  async lists(t) {
    await t.caption('Lists group the items');
    t.click('main', t.label('List actions'));
    t.ui(
      `await waitFor(() => ${menuItem('New list')}, 'the New list item', 5000);`
    );
    await t.sleep(600);
    t.click('main', menuItem('New list'));
    t.ui(
      `await waitFor(() => document.activeElement?.getAttribute('aria-label') === 'List name' && document.activeElement, 'the list name field', 5000);`
    );
    t.type(t.opt.list);
    await t.sleep(500);
    t.key('return');
    t.ui(
      `await waitFor(() => byLabel('List')?.textContent.trim().startsWith(${js(t.opt.list)}) && document.body, 'the new list in the filter', 5000);`
    );
    await t.sleep(1500);
    await t.caption('With lists, Add to To-do asks which list');
    const used = new Set(madeItems(t).map(({ messageId }) => messageId));
    const messageId = t.run(
      'page',
      `return ${ROOM_MESSAGES}.map((e) => e.id).filter((id) => !${js([...used])}.includes(id)).at(-1);`
    );
    made.listed = await addFromMessage(t, messageId, t.opt.list);
    if (!made.listed.listId) throw new Error('The item is not in the list.');
    t.move('main', row(made.listed.id), { fx: 0.4 });
    await t.sleep(2800);
  },

  async ask(t) {
    await t.caption('Ask the agent about an item');
    t.move('main', row(made.listed.id), { fx: 0.4 });
    await t.sleep(500);
    t.click(
      'main',
      inRow(made.listed.id, 'button[aria-label="Ask the agent"]')
    );
    t.ui(
      `await waitFor(() => document.querySelector('[data-agent-panel] [title^="Remove link:"]'), 'the message link in the composer', 5000);`
    );
    await t.caption('The message goes to the composer as a link');
    await t.sleep(2600);
    for (let i = 0; i < 5 && t.exists(`${CHIP_REMOVERS}[0]`); i++) {
      t.click('main', `${CHIP_REMOVERS}[0]`);
      await t.sleep(500);
    }
  },

  async agentadd(t) {
    await t.caption('The agent can add items, too');
    t.click('main', t.label('New conversation'));
    await t.sleep(1000);
    t.click('main', COMPOSER, { fx: 0.3 });
    t.type(
      `Find a question in this room that nobody answered and that is not on my To-do list yet. Add it to my To-do list, in the list "${t.opt.list}", with a note that says what to answer.`
    );
    await t.sleep(800);
    t.key('return');
    await waitForTurn(t);
    const added = madeItems(t).find((item) => item.createdBy === 'agent');
    if (!added) throw new Error('The agent added no To-do item.');
    made.agent = added;
    await t.caption('The agent filed the item in the list');
    await openTodoTab(t);
    if (
      t.ui(
        `return !byLabel('List')?.textContent.trim().startsWith(${js(t.opt.list)});`
      )
    )
      await pickFilter(t, t.opt.list);
    t.move('main', row(added.id), { fx: 0.4 });
    await t.sleep(3000);
  },

  async review(t) {
    await openTodoTab(t);
    await t.caption('Review asks the agent which items you already answered');
    const review = `[...document.querySelectorAll('[data-agent-panel] button')].find((b) => visible(b) && b.textContent.trim().endsWith('Review'))`;
    t.move('main', review);
    await t.sleep(1500);
    t.click('main', review);
    t.ui(
      `await waitFor(() => ${COMPOSER}?.value.includes(${js(t.opt.list)}) && document.body, 'the review prompt in the composer', 5000);`
    );
    await t.caption('The prompt names the list that the filter shows');
    await t.sleep(2600);
    t.click('main', t.label('Send'));
    await waitForTurn(t);
    await t.caption(
      'The agent reads each item and its thread, then says what is left'
    );
    await t.sleep(4000);
  },

  async settings(t) {
    await t.caption(
      'Search the settings for To-do: one switch turns the list off'
    );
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
      `document.querySelector('input[aria-label="Search settings"]')`
    );
    t.type('To-do');
    const toggle = `[...document.querySelectorAll('label')].find((l) => visible(l) && l.textContent.trim() === 'To-do list')`;
    t.run(
      'settings',
      `await waitFor(() => ${toggle}, 'the To-do list switch', 5000);`
    );
    t.move('settings', toggle, { scroll: true });
    await t.sleep(3500);
    t.main(`settingsWindow()?.close();`);
    await t.sleep(800);
  },

  async outro(t) {
    await t.caption(
      'To-do list: in the agent panel, with Help > Developer Mode'
    );
    await t.sleep(3000);
    await t.caption('');
    await t.sleep(800);
  },
};
