import {
  Chevron,
  ContextualbarEmptyContent,
  Icon,
  ItemGroup,
  ItemGroupHeader,
  ItemGroupTitle,
  ItemMeta,
  TextInput,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { invoke } from '../../ipc/renderer';
import type { Todo } from '../common';
import { TodoRow } from './TodoRow';
import { TodoPane } from './layout/TodoPane';
import { TodoSection } from './layout/TodoSection';
import { TodoToolbar } from './layout/TodoToolbar';
import { useTodos } from './useTodos';

type TodoListProps = {
  workspaceUrl: string | null;
  /** Hands the item to the agent; the list shows the action only when it is given. */
  onAskAgent?: (todo: Todo) => void;
};

const DONE_SHOWN = 50;

/** The messages and tasks the user wants to come back to, in one workspace. */
export const TodoList = ({ workspaceUrl, onAskAgent }: TodoListProps) => {
  const { t } = useTranslation();
  const todos = useTodos(workspaceUrl);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isDoneShown, setIsDoneShown] = useState(false);
  const [draft, setDraft] = useState('');
  // The item whose note is still unsaved: Enter and the blur that follows both end the
  // edit, and only the first one saves.
  const unsavedNote = useRef<string | null>(null);

  const open = todos.filter(({ doneAt }) => !doneAt);
  const done = todos.filter(({ doneAt }) => doneAt);

  const update = (id: string, changes: { note?: string; done?: boolean }) =>
    invoke('todos/update', id, changes).catch(() => undefined);

  const editNote = (id: string | null) => {
    unsavedNote.current = id;
    setEditingId(id);
  };

  const saveNote = (todo: Todo, note: string) => {
    if (unsavedNote.current !== todo.id) return;
    editNote(null);
    if (note !== (todo.note ?? '')) update(todo.id, { note });
  };

  const addDraft = () => {
    const note = draft.trim();
    if (!note || !workspaceUrl) return;
    setDraft('');
    invoke('todos/add', { workspaceUrl, note }).catch(() => undefined);
  };

  const renderRow = (todo: Todo) => (
    <TodoRow
      key={todo.id}
      todo={todo}
      isEditing={editingId === todo.id}
      onToggle={() => update(todo.id, { done: !todo.doneAt })}
      onOpen={() => invoke('todos/open', todo.id).catch(() => undefined)}
      onEdit={() => editNote(todo.id)}
      onSaveNote={(note) => saveNote(todo, note)}
      onCancelEdit={() => editNote(null)}
      onRemove={() => invoke('todos/remove', todo.id).catch(() => undefined)}
      onAskAgent={onAskAgent && (() => onAskAgent(todo))}
    />
  );

  return (
    <TodoPane>
      <TodoToolbar>
        <TextInput
          small
          value={draft}
          placeholder={t('todos.addPlaceholder')}
          aria-label={t('todos.addPlaceholder')}
          startAddon={<Icon name='plus' size='x16' />}
          onChange={(event) =>
            setDraft((event.target as HTMLInputElement).value)
          }
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              addDraft();
            }
          }}
        />
      </TodoToolbar>
      {open.length === 0 ? (
        <ContextualbarEmptyContent
          icon='check'
          title={t('todos.empty')}
          subtitle={t('todos.emptyHint')}
        />
      ) : (
        <TodoSection>
          <ItemGroup is='ul'>
            <ItemGroupHeader is='li' aria-hidden>
              <ItemGroupTitle>{t('todos.openGroup')}</ItemGroupTitle>
              <ItemMeta>{open.length}</ItemMeta>
            </ItemGroupHeader>
            {open.map(renderRow)}
          </ItemGroup>
        </TodoSection>
      )}
      {done.length > 0 && (
        <TodoSection>
          {/* The header opens and closes the group, so it sits outside the list. */}
          <ItemGroupHeader>
            <ItemGroupTitle
              is='button'
              type='button'
              aria-expanded={isDoneShown}
              onClick={() => setIsDoneShown((shown) => !shown)}
            >
              <Chevron size='x16' right={!isDoneShown} down={isDoneShown} />
              {t('todos.done')}
            </ItemGroupTitle>
            <ItemMeta>{done.length}</ItemMeta>
          </ItemGroupHeader>
          {isDoneShown && (
            <ItemGroup is='ul' aria-label={t('todos.done')}>
              {done.slice(0, DONE_SHOWN).map(renderRow)}
            </ItemGroup>
          )}
        </TodoSection>
      )}
    </TodoPane>
  );
};
