import { ipcRenderer } from 'electron';
import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';

import { invoke } from '../../ipc/renderer';
import type { RootState } from '../../store/rootReducer';
import { useServers } from '../../ui/components/hooks/useServers';
import type { NamedList, Todo } from '../common';

/** Whether the user keeps the To-do list on, in the agent settings. */
export const useIsTodoListEnabled = () =>
  useSelector(({ agentSettings }: RootState) => agentSettings.todosEnabled);

/** Whether the agent can suggest items, and the list shows them; on until the user turns it off. */
export const useAreSuggestionsEnabled = () =>
  useSelector(
    ({ agentSettings }: RootState) => agentSettings.suggestedTodos ?? true
  );

/** What a channel answers, read again each time the To-do list changes; empty while off. */
const useTodoData = <T>(
  channel: 'todos/list' | 'todos/lists',
  isEnabled: boolean
) => {
  const [data, setData] = useState<T[]>([]);

  useEffect(() => {
    if (!isEnabled) {
      setData([]);
      return undefined;
    }
    // Only the answer to the last request counts: an older one can arrive after it.
    let latest = 0;
    const load = () => {
      const request = ++latest;
      invoke(channel)
        .then((answer) => request === latest && setData(answer as T[]))
        .catch(() => undefined);
    };
    load();
    ipcRenderer.on('todos/changed', load);
    return () => {
      latest += 1;
      ipcRenderer.removeListener('todos/changed', load);
    };
  }, [channel, isEnabled]);

  return data;
};

/**
 * The To-do items of every workspace the app has, read again each time the list
 * changes. It reads nothing while the list is off.
 */
export const useTodos = (isEnabled = true) => {
  const todos = useTodoData<Todo>('todos/list', isEnabled);
  const servers = useServers();
  const showsSuggestions = useAreSuggestionsEnabled();

  // A removed workspace hides its items, as it hides its conversations.
  return todos.filter(
    ({ workspaceUrl, suggested }) =>
      servers.some(({ url }) => url === workspaceUrl) &&
      (showsSuggestions || !suggested)
  );
};

/** The named lists of the To-do list, read again each time the list changes. */
export const useTodoLists = (isEnabled = true) =>
  useTodoData<NamedList>('todos/lists', isEnabled);
