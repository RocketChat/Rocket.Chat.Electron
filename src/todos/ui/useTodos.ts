import { ipcRenderer } from 'electron';
import { useCallback, useEffect, useState } from 'react';

import { invoke } from '../../ipc/renderer';
import type { Todo } from '../common';

/** The To-do list of a workspace, read again each time it changes. */
export const useTodos = (workspaceUrl: string | null | undefined) => {
  const [todos, setTodos] = useState<Todo[]>([]);
  const reload = useCallback(() => {
    if (!workspaceUrl) {
      setTodos([]);
      return () => undefined;
    }
    let isCurrent = true;
    invoke('todos/list', workspaceUrl)
      .then((list) => isCurrent && setTodos(list))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, [workspaceUrl]);

  useEffect(() => {
    let cancel = reload();
    const listener = () => {
      cancel();
      cancel = reload();
    };
    ipcRenderer.on('todos/changed', listener);
    return () => {
      cancel();
      ipcRenderer.removeListener('todos/changed', listener);
    };
  }, [reload]);

  return todos;
};
