import {
  Box,
  Button,
  CheckBox,
  Icon,
  IconButton,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemLink,
  ItemMedia,
  ItemMeta,
  ItemRow,
  ItemTitle,
  Tag,
} from '@rocket.chat/fuselage';
import type { TagProps } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import { shortTimeAgo } from '../../ui/utils/shortTimeAgo';
import type { NamedList, Todo, TodoChanges, TodoNudge } from '../common';
import { stateOf } from '../common';
import type { TodoField } from './TodoRowEditor';
import { TodoRowEditor } from './TodoRowEditor';
import { TodoRowMenu } from './TodoRowMenu';
import { RowControl } from './layout/RowControl';

const NUDGE_VARIANTS: Record<TodoNudge, TagProps['variant']> = {
  due: 'warning',
  reply: 'primary',
  answered: 'secondary-info',
};

type TodoRowProps = {
  todo: Todo;
  /** The lists the item can move to. */
  lists: NamedList[];
  /** The name of the item's list, shown as a tag; left out when the list is selected. */
  listName?: string;
  editing?: TodoField;
  onToggle: () => void;
  onOpen: () => void;
  onEdit: (field: TodoField) => void;
  onSaveNote: (note: string) => void;
  onCancelEdit: () => void;
  onUpdate: (changes: TodoChanges) => void;
  onRemove: () => void;
  onAskAgent?: () => void;
  /** Given for a suggestion: the row offers Accept and Dismiss in place of its check box and menu. */
  suggestion?: { onAccept: () => void; onDismiss: () => void };
  /** The workspace of an item from another workspace; the source line starts with it. */
  workspaceName?: string;
};

/** One item: what to answer or do, where it comes from, and the actions on it. */
export const TodoRow = ({
  todo,
  lists,
  listName,
  editing,
  onToggle,
  onOpen,
  onEdit,
  onSaveNote,
  onCancelEdit,
  onUpdate,
  onRemove,
  onAskAgent,
  suggestion,
  workspaceName,
}: TodoRowProps) => {
  const { t, i18n } = useTranslation();
  const state = stateOf(todo);
  const isDone = state === 'done';
  const fromMessage = !!todo.permalink;
  // A message item shows the message, and its note below; a task shows its note.
  const room = todo.roomName && `#${todo.roomName}`;
  const title =
    (fromMessage ? todo.excerpt ?? room : todo.note) ||
    t(fromMessage ? 'todos.message' : 'todos.task');
  const note = fromMessage ? todo.note : undefined;
  // An item with the room as its title does not name the room a second time.
  const source = [
    workspaceName,
    room !== title && room,
    todo.author && `@${todo.author}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const time = todo.doneAt ?? todo.createdAt;
  // Every suggestion comes from an agent, so its row does not say so.
  const byAgent = todo.createdBy === 'agent' && !suggestion;
  // The user has to see that a text on an item of theirs is not in their words.
  const changedByAgent =
    todo.createdBy === 'user' && (todo.noteByAgent || todo.waitingForByAgent);
  const hasTags = byAgent || changedByAgent || !!listName || !!todo.nudge;
  // A click shows the message. A task has nothing to show: the click only says
  // that the user saw its reminder.
  const opens = fromMessage || todo.nudge === 'due';

  const parkedLine = (() => {
    if (state === 'later' && todo.laterUntil) {
      const date = new Date(todo.laterUntil).toLocaleString(i18n.language, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      return { icon: 'clock', text: t('todos.laterUntil', { date }) } as const;
    }
    if (state === 'waiting') {
      return {
        icon: 'pause',
        text: todo.waitingFor
          ? t('todos.waitingReason', { reason: todo.waitingFor })
          : t('todos.waitingNoReason'),
      } as const;
    }
    return undefined;
  })();

  const titleText = (
    <Box
      is='span'
      color={isDone ? 'hint' : 'default'}
      textDecorationLine={isDone ? 'line-through' : undefined}
    >
      {title}
    </Box>
  );

  return (
    <Item is='li' inset='lg' align='start' multiline hoverable>
      <ItemMedia>
        {suggestion ? (
          <Icon name='stars' size='x20' color='hint' />
        ) : (
          // The CheckBox gives its title to a hidden input, so the pointer never shows it.
          <RowControl title={t(isDone ? 'todos.reopen' : 'todos.markDone')}>
            <CheckBox
              checked={isDone}
              aria-label={t(isDone ? 'todos.reopen' : 'todos.markDone')}
              onChange={onToggle}
            />
          </RowControl>
        )}
      </ItemMedia>
      <ItemContent>
        <ItemRow>
          <ItemTitle title={title}>
            {opens ? (
              <ItemLink
                is='button'
                title={fromMessage ? t('todos.open') : undefined}
                onClick={onOpen}
              >
                {titleText}
              </ItemLink>
            ) : (
              titleText
            )}
          </ItemTitle>
          <ItemMeta title={new Date(time).toLocaleString(i18n.language)}>
            {shortTimeAgo(time, i18n.language)}
          </ItemMeta>
        </ItemRow>
        {(source || hasTags) && (
          <ItemRow>
            {source && (
              <ItemDescription title={source}>
                {fromMessage && <Icon name='message' size='x12' />} {source}
              </ItemDescription>
            )}
            {(byAgent || changedByAgent) && (
              <Tag icon={<Icon name='stars' size='x12' />}>
                {t(byAgent ? 'todos.byAgent' : 'todos.changedByAgent')}
              </Tag>
            )}
            {listName && <Tag>{listName}</Tag>}
            {todo.nudge && (
              <Tag variant={NUDGE_VARIANTS[todo.nudge]}>
                {t(`todos.nudge.${todo.nudge}`)}
              </Tag>
            )}
          </ItemRow>
        )}
        {parkedLine && (
          <ItemDescription title={parkedLine.text}>
            <Icon name={parkedLine.icon} size='x12' /> {parkedLine.text}
          </ItemDescription>
        )}
        {editing ? (
          <RowControl>
            <TodoRowEditor
              field={editing}
              todo={todo}
              onSaveNote={onSaveNote}
              onCancel={onCancelEdit}
              onUpdate={onUpdate}
            />
          </RowControl>
        ) : (
          note && (
            <ItemDescription truncate={false} title={note}>
              <Icon name='edit' size='x12' /> {note}
            </ItemDescription>
          )
        )}
        {/* Under the text, so a narrow panel keeps the text's width; the user decides on each one. */}
        {suggestion && (
          <Box display='flex' gap={8} marginBlockStart='x4'>
            <Button
              size='small'
              variant='primary'
              onClick={suggestion.onAccept}
            >
              {t('todos.suggestions.accept')}
            </Button>
            <Button
              size='small'
              variant='secondary'
              onClick={suggestion.onDismiss}
            >
              {t('todos.suggestions.dismiss')}
            </Button>
          </Box>
        )}
      </ItemContent>
      {!suggestion && (
        <ItemActions reveal='hover'>
          {onAskAgent && !isDone && (
            <IconButton
              size='small'
              icon='stars'
              title={t('todos.askAgent')}
              aria-label={t('todos.askAgent')}
              onClick={onAskAgent}
            />
          )}
          <TodoRowMenu
            todo={todo}
            lists={lists}
            onEdit={onEdit}
            onUpdate={onUpdate}
            onRemove={onRemove}
          />
        </ItemActions>
      )}
    </Item>
  );
};
