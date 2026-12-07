import path from 'node:path';

import { app, webContents } from 'electron';

import { handle } from '../../ipc/main';
import { openWorkspaceLink } from '../../servers/main/openWorkspaceLink';
import { select } from '../../store';
import type { NewTodo, Todo, TodoChanges } from '../common';
import type { TodoStore } from './store';
import { openTodoStore } from './store';

/** The To-do list ships with the agent, as a Developer Mode experiment, for now. */
export const isTodosEnabled = () =>
  select(({ isDeveloperModeEnabled }) => isDeveloperModeEnabled);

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
  if (!isTodosEnabled())
    throw new Error('The To-do list needs Developer Mode.');
};

/** The list for other parts of the app, such as the context menu and the agent tools. */
export const todoService = {
  list: (filter?: { workspaceUrl?: string; open?: boolean; limit?: number }) =>
    getStore().list(filter),
  get: (id: string) => getStore().get(id),
  add: (todo: NewTodo): Todo => {
    const added = getStore().add(todo);
    notifyChanged();
    return added;
  },
  update: (id: string, changes: TodoChanges): Todo | undefined => {
    const updated = getStore().update(id, changes);
    if (updated) notifyChanged();
    return updated;
  },
  remove: (id: string) => {
    getStore().remove(id);
    notifyChanged();
  },
};

export const setupTodos = () => {
  handle('todos/list', async (_, workspaceUrl) => {
    requireEnabled();
    return todoService.list({ workspaceUrl });
  });
  handle('todos/add', async (_, todo) => {
    requireEnabled();
    return todoService.add({ ...todo, createdBy: 'user' });
  });
  handle('todos/update', async (_, id, changes) => {
    requireEnabled();
    return todoService.update(id, changes) ?? null;
  });
  handle('todos/remove', async (_, id) => {
    requireEnabled();
    todoService.remove(id);
  });
  handle('todos/open', async (_, id) => {
    requireEnabled();
    const permalink = getStore().get(id)?.permalink;
    if (permalink) await openWorkspaceLink(permalink);
  });
  app.once('will-quit', () => store?.close());
};
