import {
  Box,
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
  TextInput,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { shortTimeAgo } from '../../ui/utils/shortTimeAgo';
import type { Todo } from '../common';
import { RowControl } from './layout/RowControl';

type TodoRowProps = {
  todo: Todo;
  isEditing: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onEdit: () => void;
  onSaveNote: (note: string) => void;
  onCancelEdit: () => void;
  onRemove: () => void;
  onAskAgent?: () => void;
};

/** One item: what to answer or do, where it comes from, and the actions on it. */
export const TodoRow = ({
  todo,
  isEditing,
  onToggle,
  onOpen,
  onEdit,
  onSaveNote,
  onCancelEdit,
  onRemove,
  onAskAgent,
}: TodoRowProps) => {
  const { t, i18n } = useTranslation();
  const isDone = !!todo.doneAt;
  const fromMessage = !!todo.permalink;
  // A message item shows the message, and its note below; a task shows its note.
  const title =
    (fromMessage ? todo.excerpt : todo.note) ??
    t(fromMessage ? 'todos.message' : 'todos.task');
  const note = fromMessage ? todo.note : undefined;
  const source = [
    todo.roomName && `#${todo.roomName}`,
    todo.author && `@${todo.author}`,
  ]
    .filter(Boolean)
    .join(' · ');
  const time = todo.doneAt ?? todo.createdAt;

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
    <Item is='li' align='start' multiline hoverable>
      <ItemMedia>
        <RowControl>
          <CheckBox
            checked={isDone}
            aria-label={t(isDone ? 'todos.reopen' : 'todos.markDone')}
            title={t(isDone ? 'todos.reopen' : 'todos.markDone')}
            onChange={onToggle}
          />
        </RowControl>
      </ItemMedia>
      <ItemContent>
        <ItemRow>
          <ItemTitle title={title}>
            {fromMessage ? (
              <ItemLink is='button' title={t('todos.open')} onClick={onOpen}>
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
        {(source || todo.createdBy === 'agent') && (
          <ItemRow>
            {source && (
              <ItemDescription title={source}>
                {fromMessage && <Icon name='message' size='x12' />} {source}
              </ItemDescription>
            )}
            {todo.createdBy === 'agent' && (
              <Tag icon={<Icon name='stars' size='x12' />}>
                {t('todos.byAgent')}
              </Tag>
            )}
          </ItemRow>
        )}
        {isEditing ? (
          <RowControl>
            <TextInput
              small
              autoFocus
              defaultValue={todo.note ?? ''}
              maxLength={2000}
              aria-label={t('todos.note')}
              placeholder={t('todos.notePlaceholder')}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                event.stopPropagation();
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onSaveNote(event.currentTarget.value);
                }
                if (event.key === 'Escape') onCancelEdit();
              }}
              onBlur={(event) => onSaveNote(event.currentTarget.value)}
            />
          </RowControl>
        ) : (
          note && (
            <ItemDescription truncate={false} title={note}>
              <Icon name='edit' size='x12' /> {note}
            </ItemDescription>
          )
        )}
      </ItemContent>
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
        <IconButton
          size='small'
          icon='edit'
          title={t('todos.editNote')}
          aria-label={t('todos.editNote')}
          onClick={onEdit}
        />
        <IconButton
          size='small'
          icon='trash'
          title={t('todos.remove')}
          aria-label={t('todos.remove')}
          onClick={onRemove}
        />
      </ItemActions>
    </Item>
  );
};
