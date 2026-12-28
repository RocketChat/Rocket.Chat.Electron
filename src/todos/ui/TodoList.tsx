import {
  Button,
  ContextualbarEmptyContent,
  Icon,
  ItemGroup,
  Menu,
  MenuItem,
  Select,
  TabsItem,
  TextInput,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { invoke } from '../../ipc/renderer';
import { useServers } from '../../ui/components/hooks/useServers';
import { formatServerTitle } from '../../ui/components/utils/formatServerTitle';
import type { NamedList, Todo, TodoChanges, TodoState } from '../common';
import { MAX_LIST_NAME_LENGTH, stateOf } from '../common';
import { TodoRow } from './TodoRow';
import type { TodoField } from './TodoRowEditor';
import { afterMenuCloses } from './afterMenuCloses';
import { TodoHeader } from './layout/TodoHeader';
import { TodoPane } from './layout/TodoPane';
import { TodoSection } from './layout/TodoSection';
import { TodoToolbar } from './layout/TodoToolbar';
import { TodoViewTabs } from './layout/TodoViewTabs';
import { useAreSuggestionsEnabled, useTodoLists, useTodos } from './useTodos';

type View = TodoState | 'suggested';

const VIEWS: View[] = ['now', 'suggested', 'later', 'waiting', 'done'];

const EMPTY_ICONS = {
  now: 'check',
  suggested: 'lamp-bulb',
  later: 'clock',
  waiting: 'pause',
  done: 'check',
} as const;

type TodoListProps = {
  workspaceUrl: string | null;
  /** Hands the item to the agent; the list shows the action only when it is given. */
  onAskAgent?: (todo: Todo) => void;
  /**
   * Asks the agent to check the open items of the workspace, in the selected list when one
   * is selected; the list shows the button only when it is given and there is such an item.
   */
  onReview?: (list?: NamedList) => void;
  /** Asks the agent for tasks found in the workspace's rooms; the list shows the button only when it is given. */
  onSuggest?: () => void;
};

/** The messages and tasks the user wants to come back to, across all workspaces. */
export const TodoList = ({
  workspaceUrl,
  onAskAgent,
  onReview,
  onSuggest,
}: TodoListProps) => {
  const { t } = useTranslation();
  const todos = useTodos();
  const lists = useTodoLists();
  const servers = useServers();
  const canSuggest = useAreSuggestionsEnabled();
  const [selectedView, setView] = useState<View>('now');
  // 'all', 'inbox' or the id of a list.
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<{
    id: string;
    field: TodoField;
  } | null>(null);
  const [listEditor, setListEditor] = useState<'new' | 'rename' | null>(null);
  const [draft, setDraft] = useState('');
  // The item whose note is still unsaved: Enter and the blur that follows both end the
  // edit, and only the first one saves.
  const unsavedNote = useRef<string | null>(null);

  const selectedList = lists.find(({ id }) => id === filter);
  // A list removed elsewhere leaves the filter on all lists.
  const shownFilter =
    filter === 'inbox' || selectedList ? filter : ('all' as const);
  const inFilter = ({ listId }: Todo) =>
    shownFilter === 'all' ||
    (shownFilter === 'inbox' ? !listId : listId === shownFilter);

  const inView = todos.filter(inFilter);
  // Suggestions show apart, in their own tab, until the user accepts or dismisses them.
  const suggestions = inView.filter(
    ({ suggested, doneAt }) => suggested && !doneAt
  );
  const filtered = inView.filter(({ suggested }) => !suggested);
  // Suggestions turned off in the settings take their tab away.
  const view =
    selectedView === 'suggested' && !canSuggest ? 'now' : selectedView;
  const rowsOf = (item: View) =>
    item === 'suggested'
      ? suggestions
      : filtered.filter((todo) => stateOf(todo) === item);
  const rows = rowsOf(view);
  if (view === 'later') {
    rows.sort((a, b) => (a.laterUntil ?? 0) - (b.laterUntil ?? 0));
  }
  const hasOpenHere = filtered.some(
    ({ workspaceUrl: url, doneAt }) => url === workspaceUrl && !doneAt
  );
  const workspaceName = (url: string) => {
    const server = servers.find((item) => item.url === url);
    return server && formatServerTitle(server.title || server.url);
  };
  const listName = (listId?: string) =>
    shownFilter === 'all' && listId
      ? lists.find(({ id }) => id === listId)?.name
      : undefined;

  const update = (id: string, changes: TodoChanges) =>
    invoke('todos/update', id, changes).catch(() => undefined);

  const edit = (id: string | null, field: TodoField = 'note') => {
    unsavedNote.current = field === 'note' ? id : null;
    setEditing(id ? { id, field } : null);
  };

  const saveNote = (todo: Todo, note: string) => {
    if (unsavedNote.current !== todo.id) return;
    edit(null);
    // A task is its note: an empty note would leave a blank row.
    if (!todo.permalink && !note.trim()) return;
    if (note !== (todo.note ?? '')) update(todo.id, { note });
  };

  const addDraft = () => {
    const note = draft.trim();
    if (!note || !workspaceUrl) return;
    setDraft('');
    invoke('todos/add', {
      workspaceUrl,
      note,
      ...(selectedList && { listId: selectedList.id }),
      // Nobody is logged in to the workspace: the text stays in the field.
    }).catch(() => setDraft((current) => current || note));
  };

  const saveList = (name: string) => {
    const id = listEditor === 'rename' ? selectedList?.id ?? null : null;
    setListEditor(null);
    if (!name.trim()) return;
    invoke('todos/save-list', id, name.trim())
      .then((list) => list && setFilter(list.id))
      .catch(() => undefined);
  };

  const listActions = [
    { id: 'new', label: t('todos.lists.new'), run: () => setListEditor('new') },
    ...(selectedList
      ? [
          {
            id: 'rename',
            label: t('todos.lists.rename'),
            run: () => setListEditor('rename'),
          },
          {
            id: 'delete',
            label: t('todos.lists.delete'),
            // The main process asks first when the list has items.
            run: () => {
              invoke('todos/remove-list', selectedList.id).catch(
                () => undefined
              );
            },
          },
        ]
      : []),
  ];

  const renderRow = (todo: Todo) => (
    <TodoRow
      key={todo.id}
      todo={todo}
      lists={lists}
      listName={listName(todo.listId)}
      workspaceName={
        todo.workspaceUrl === workspaceUrl
          ? undefined
          : workspaceName(todo.workspaceUrl)
      }
      editing={editing?.id === todo.id ? editing.field : undefined}
      onToggle={() => update(todo.id, { done: !todo.doneAt })}
      onOpen={() => invoke('todos/open', todo.id).catch(() => undefined)}
      onEdit={(field) => edit(todo.id, field)}
      onSaveNote={(note) => saveNote(todo, note)}
      onCancelEdit={() => edit(null)}
      onUpdate={(changes) => update(todo.id, changes)}
      onRemove={() => invoke('todos/remove', todo.id).catch(() => undefined)}
      onAskAgent={onAskAgent && (() => onAskAgent(todo))}
      suggestion={
        todo.suggested
          ? {
              onAccept: () => update(todo.id, { accepted: true }),
              onDismiss: () =>
                invoke('todos/remove', todo.id).catch(() => undefined),
            }
          : undefined
      }
    />
  );

  // The tab stays while it is open, so the last answer does not move the user away.
  const views = VIEWS.filter(
    (item) =>
      item !== 'suggested' || suggestions.length > 0 || view === 'suggested'
  );

  const viewLabel = (item: View) => {
    const count = item === 'done' ? 0 : rowsOf(item).length;
    const name = t(`todos.views.${item}`);
    return count > 0 ? t('todos.viewWithCount', { view: name, count }) : name;
  };

  return (
    <TodoPane>
      <TodoHeader>
        <TodoToolbar
          field={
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
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  addDraft();
                }
              }}
            />
          }
        />
        <TodoToolbar
          field={
            // The name of a list is typed where the list shows, beside the menu that asked for it.
            listEditor ? (
              <TextInput
                key={listEditor}
                small
                autoFocus
                defaultValue={
                  listEditor === 'rename' ? selectedList?.name : undefined
                }
                maxLength={MAX_LIST_NAME_LENGTH}
                placeholder={t('todos.lists.namePlaceholder')}
                aria-label={t('todos.lists.namePlaceholder')}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  // An input method uses Enter to commit its word, and Escape to drop it.
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    saveList(event.currentTarget.value);
                  }
                  if (event.key === 'Escape') setListEditor(null);
                }}
                onBlur={() => setListEditor(null)}
              />
            ) : (
              <Select
                small
                aria-label={t('todos.lists.filter')}
                options={[
                  ['all', t('todos.lists.all')],
                  ['inbox', t('todos.lists.inbox')],
                  ...lists.map(({ id, name }) => [id, name] as const),
                ]}
                value={shownFilter}
                onChange={(value) => setFilter(String(value))}
              />
            )
          }
          actions={
            <>
              <Menu
                size='small'
                title={t('todos.lists.actions')}
                items={listActions}
                onAction={(key) =>
                  afterMenuCloses(listActions.find(({ id }) => id === key)?.run)
                }
              >
                {(action) => (
                  <MenuItem key={action.id}>{action.label}</MenuItem>
                )}
              </Menu>
              {/* It reviews the list the filter shows, so it sits beside the filter. */}
              {onReview && hasOpenHere && (
                <Button
                  size='small'
                  icon='stars'
                  title={t('todos.reviewHint')}
                  onClick={() => onReview(selectedList)}
                >
                  {t('todos.review')}
                </Button>
              )}
              {onSuggest && canSuggest && workspaceUrl && (
                <Button
                  size='small'
                  icon='lamp-bulb'
                  title={t('todos.suggestions.findHint')}
                  onClick={onSuggest}
                >
                  {t('todos.suggestions.find')}
                </Button>
              )}
            </>
          }
        />
      </TodoHeader>
      <TodoViewTabs>
        {views.map((item) => (
          <TabsItem
            key={item}
            selected={view === item}
            onClick={() => setView(item)}
          >
            {viewLabel(item)}
          </TabsItem>
        ))}
      </TodoViewTabs>
      {rows.length === 0 ? (
        <ContextualbarEmptyContent
          icon={EMPTY_ICONS[view]}
          title={t(view === 'now' ? 'todos.empty' : `todos.emptyView.${view}`)}
          subtitle={view === 'now' ? t('todos.emptyHint') : undefined}
        />
      ) : (
        <TodoSection>
          <ItemGroup is='ul' aria-label={t(`todos.views.${view}`)}>
            {rows.map(renderRow)}
          </ItemGroup>
        </TodoSection>
      )}
    </TodoPane>
  );
};
