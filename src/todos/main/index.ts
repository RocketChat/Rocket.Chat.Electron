import path from 'node:path';

import {
  app,
  BrowserWindow,
  dialog,
  Notification,
  powerMonitor,
  webContents,
} from 'electron';
import i18next from 'i18next';

import { handle } from '../../ipc/main';
import { loggers } from '../../logging/scopes';
import { openWorkspaceLink } from '../../servers/main/openWorkspaceLink';
import { select } from '../../store';
import { getRootWindow } from '../../ui/main/rootWindow';
import { getWebContentsByServerUrl } from '../../ui/main/serverView';
import { selectIsDeveloperModeEnabled } from '../../ui/selectors';
import type {
  NamedList,
  NewTodo,
  Todo,
  TodoChanges,
  TodoOwner,
} from '../common';
import type { TodoStore } from './store';
import { openTodoStore } from './store';
import { readInView } from './view';
import { viewUserOf, watchViewUsers } from './viewUsers';
import type { LastReply } from './watch';
import { LAST_REPLY, verdictFor, watchedSince } from './watch';

const CHECK_EVERY_MS = 60_000;
// shortcut: asks the workspace about a few items each minute, so its request limit
// stays free for the user. A long list waits some minutes for its turn; listen to
// the web client when it reports thread replies.
const THREADS_PER_CHECK = 3;
// shortcut: an older reminder than these loses its click; no system event tells
// when a reminder left the notification center.
const REMINDERS_KEPT = 20;
// Nobody waits for an answer while the user is away from the computer.
const AWAY_AFTER_SECONDS = 300;
// Nobody waits for the thread watch either, so a slow workspace gets time to answer.
const WATCH_ANSWER_TIMEOUT_MS = 20_000;

/** The To-do list ships with the agent, as a Developer Mode experiment, for now; the user can turn it off. */
export const isTodosEnabled = () =>
  select(
    (state) =>
      selectIsDeveloperModeEnabled(state) && state.agentSettings.todosEnabled
  );

/** Whether the agent can put suggestions on the list, and the list shows them. */
export const areSuggestionsEnabled = () =>
  select(({ agentSettings }) => agentSettings.suggestedTodos ?? true);

let store: TodoStore | null = null;
const getStore = () => {
  store ??= openTodoStore(
    path.join(app.getPath('userData'), 'todos', 'todos.db')
  );
  return store;
};

/** Tells every app window that the list changed; the windows that show it read it again. */
const notifyChanged = () => {
  for (const contents of webContents.getAllWebContents()) {
    if (contents.getType() === 'window' && !contents.isDestroyed()) {
      contents.send('todos/changed');
    }
  }
};

const requireEnabled = () => {
  if (!isTodosEnabled()) throw new Error('The To-do list is off.');
};

/**
 * The users logged in to the workspaces the app has: only their items show, remind and
 * reach the agent. Items from before items had a user go to the first one seen here.
 */
const owners = (): TodoOwner[] =>
  select(({ servers }) => servers).flatMap(({ url }) => {
    const userId = viewUserOf(url);
    if (!userId) return [];
    const owner = { workspaceUrl: url, userId };
    getStore().claim(owner);
    return [owner];
  });

const ownersIn = (workspaceUrl?: string) =>
  owners().filter(
    (owner) => !workspaceUrl || owner.workspaceUrl === workspaceUrl
  );

/** The item, only while its user is logged in to its workspace. */
const getOwn = (id: string): Todo | undefined => {
  const users = owners();
  const item = getStore().get(id);
  return users.some(
    ({ workspaceUrl, userId }) =>
      item?.workspaceUrl === workspaceUrl && item.userId === userId
  )
    ? item
    : undefined;
};

/** The list for other parts of the app, such as the context menu and the agent tools. */
export const todoService = {
  /** The user whose items the service gives for this workspace now. */
  userOf: (workspaceUrl: string) => viewUserOf(workspaceUrl),
  list: ({
    workspaceUrl,
    ...filter
  }: { workspaceUrl?: string; open?: boolean; limit?: number } = {}) =>
    getStore().list(ownersIn(workspaceUrl), filter),
  get: getOwn,
  add: (todo: NewTodo): Todo => {
    const [owner] = ownersIn(todo.workspaceUrl);
    if (!owner) throw new Error('Log in to this workspace first.');
    const added = getStore().add({ ...todo, ...owner });
    notifyChanged();
    return added;
  },
  update: (
    id: string,
    changes: TodoChanges,
    by: Todo['createdBy']
  ): Todo | undefined => {
    const updated = getOwn(id) && getStore().update(id, changes, by);
    if (updated) notifyChanged();
    return updated;
  },
  remove: (id: string) => {
    if (!getOwn(id)) return;
    getStore().remove(id);
    notifyChanged();
  },
  lists: (): NamedList[] => getStore().lists(owners()),
  saveList: (id: string | null, name: string): NamedList | undefined => {
    const saved = getStore().saveList(id, name);
    if (saved) notifyChanged();
    return saved;
  },
  removeList: (id: string) => {
    getStore().removeList(owners(), id);
    notifyChanged();
  },
};

/** Shows the message of an item, if it has one. */
const open = async (id: string) => {
  const todo = getOwn(id);
  // The user saw why the item came back; a reply of their own still offers it as done.
  if (todo?.nudge === 'due' || todo?.nudge === 'reply') {
    getStore().nudge(id, null);
    notifyChanged();
  }
  if (todo?.permalink) await openWorkspaceLink(todo.permalink);
};

// The system drops a notification that nothing holds, and its click with it.
const reminders = new Set<Notification>();

/** Tells the user that the time of these items came; a click shows the message, or the app. */
const remind = (due: Todo[]) => {
  if (!Notification.isSupported()) return;
  const [first] = due;
  const only = due.length === 1 ? first : undefined;
  const reminder = new Notification({
    title: only
      ? i18next.t('todos.notification.due')
      : i18next.t('todos.notification.dueMany', { count: due.length }),
    body: only?.excerpt ?? only?.note ?? only?.roomName,
  });
  reminders.add(reminder);
  if (reminders.size > REMINDERS_KEPT)
    reminders.delete(reminders.values().next().value as Notification);
  reminder.on('click', () => {
    reminders.delete(reminder);
    // A task has no message to show, and the item can be gone by now: the app still comes up.
    Promise.all([
      only && open(only.id),
      getRootWindow().then((window) => window.show()),
    ]).catch(() => undefined);
  });
  reminder.show();
};

// The waiting items and the other items each take their turns by themselves.
const turns = { waiting: 0, other: 0 };
const nextOf = (items: Todo[], count: number, group: keyof typeof turns) =>
  Array.from(
    { length: Math.min(count, items.length) },
    () => items[turns[group]++ % items.length]
  );

/** Looks at the threads of the next few open items, and marks what changed for the user. */
const watchThreads = async () => {
  const watched = todoService
    .list({ open: true, limit: -1 })
    // A suggestion is not the user's item yet, so its thread is not followed.
    .filter(({ messageId, suggested }) => messageId && !suggested);
  const waiting = watched.filter(({ waitingFor }) => waitingFor !== undefined);
  const others = watched.filter(({ waitingFor }) => waitingFor === undefined);
  // A reply moves only a waiting item, so those go first; one place stays for the others.
  const first = nextOf(
    waiting,
    THREADS_PER_CHECK - (others.length > 0 ? 1 : 0),
    'waiting'
  );
  const batch = [
    ...first,
    ...nextOf(others, THREADS_PER_CHECK - first.length, 'other'),
  ];
  const marked = await Promise.all(
    batch.map(async (todo) => {
      const view = getWebContentsByServerUrl(todo.workspaceUrl);
      if (!view || view.isDestroyed()) return false;
      const last = await readInView<LastReply>(
        view,
        todo.workspaceUrl,
        LAST_REPLY,
        [todo.messageId, watchedSince(todo)],
        WATCH_ANSWER_TIMEOUT_MS
      );
      // The user can change the item while the workspace answers: the answer is then old.
      const current = getOwn(todo.id);
      if (!current || current.parkedAt !== todo.parkedAt) return false;
      const verdict = verdictFor(current, last);
      return verdict !== undefined && !!getStore().nudge(todo.id, verdict);
    })
  );
  if (marked.includes(true)) notifyChanged();
};

// Logs a failing check once, not each minute while its cause lasts.
let checkFailing = false;

/** Brings back the items whose time came, and follows the threads of the open ones. */
const check = () => {
  if (!isTodosEnabled()) return;
  try {
    // An item of a user who is not logged in keeps its time, and reminds after the login.
    const due = getStore().takeDue(owners());
    if (due.length > 0) {
      notifyChanged();
      remind(due);
    }
    if (powerMonitor.getSystemIdleState(AWAY_AFTER_SECONDS) === 'active')
      watchThreads().catch(() => undefined);
    checkFailing = false;
  } catch (error) {
    if (!checkFailing) loggers.ui.warn('The To-do check failed:', error);
    checkFailing = true;
  }
};

/** The items stay, but what the list grouped is lost, so the user says yes first. */
const askToRemoveList = async (parent: BrowserWindow, name: string) => {
  const { response } = await dialog.showMessageBox(parent, {
    type: 'question',
    message: i18next.t('todos.lists.deleteQuestion', { list: name }),
    detail: i18next.t('todos.lists.deleteDetail'),
    buttons: [i18next.t('todos.lists.delete'), i18next.t('todos.cancel')],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  return response === 0;
};

export const setupTodos = () => {
  handle('todos/list', async () => {
    requireEnabled();
    // The panel shows every item, also the old done ones.
    return todoService.list({ limit: -1 });
  });
  handle('todos/add', async (_, todo) => {
    requireEnabled();
    return todoService.add({ ...todo, createdBy: 'user' });
  });
  handle('todos/update', async (_, id, changes) => {
    requireEnabled();
    return todoService.update(id, changes, 'user') ?? null;
  });
  handle('todos/remove', async (_, id) => {
    requireEnabled();
    todoService.remove(id);
  });
  handle('todos/open', async (_, id) => {
    requireEnabled();
    await open(id);
  });
  handle('todos/lists', async () => {
    requireEnabled();
    return todoService.lists();
  });
  handle('todos/save-list', async (_, id, name) => {
    requireEnabled();
    return todoService.saveList(id, name) ?? null;
  });
  handle('todos/remove-list', async (sender, id) => {
    requireEnabled();
    const list = todoService.lists().find((item) => item.id === id);
    if (!list) return;
    const hasItems = todoService
      .list({ limit: -1 })
      .some(({ listId }) => listId === id);
    // The question shows on the window that asked: the agent window has no parent.
    const parent =
      BrowserWindow.fromWebContents(sender) ?? (await getRootWindow());
    if (hasItems && !(await askToRemoveList(parent, list.name))) return;
    todoService.removeList(id);
  });
  // Another login shows the items of another user.
  watchViewUsers(notifyChanged);
  const timer = setInterval(check, CHECK_EVERY_MS);
  app.once('will-quit', () => {
    clearInterval(timer);
    store?.close();
  });
};
