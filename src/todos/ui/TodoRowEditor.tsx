import { InputBox, TextInput } from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';

import type { Todo, TodoChanges } from '../common';
import { toDateTimeLocal, tomorrowMorning } from './laterDates';

/** The part of an item that its row edits in place. */
export type TodoField = 'note' | 'waiting' | 'date';

type TodoRowEditorProps = {
  field: TodoField;
  todo: Todo;
  onSaveNote: (note: string) => void;
  onCancel: () => void;
  onUpdate: (changes: TodoChanges) => void;
};

/**
 * The field that edits one part of an item in its row. Enter saves and Escape cancels;
 * leaving the note or a changed date saves it, and leaving another field cancels.
 */
export const TodoRowEditor = ({
  field,
  todo,
  onSaveNote,
  onCancel,
  onUpdate,
}: TodoRowEditorProps) => {
  const { t } = useTranslation();

  const keysOf =
    (save: (value: string) => void) =>
    (event: KeyboardEvent<HTMLInputElement>) => {
      event.stopPropagation();
      // An input method uses Enter to commit its word, and Escape to drop it.
      if (event.nativeEvent.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        save(event.currentTarget.value);
      }
      if (event.key === 'Escape') onCancel();
    };

  switch (field) {
    case 'note':
      return (
        <TextInput
          small
          autoFocus
          defaultValue={todo.note ?? ''}
          maxLength={2000}
          aria-label={t('todos.note')}
          placeholder={t('todos.notePlaceholder')}
          onKeyDown={keysOf(onSaveNote)}
          onBlur={(event) => onSaveNote(event.currentTarget.value)}
        />
      );
    case 'waiting':
      return (
        <TextInput
          small
          autoFocus
          defaultValue={todo.waitingFor ?? ''}
          maxLength={200}
          aria-label={t('todos.waitingPlaceholder')}
          placeholder={t('todos.waitingPlaceholder')}
          onKeyDown={keysOf((waitingFor) => {
            onCancel();
            onUpdate({ waitingFor });
          })}
          onBlur={onCancel}
        />
      );
    case 'date': {
      /** Saves a future date; false leaves the field open. */
      const saveDate = (value: string) => {
        const laterUntil = new Date(value).getTime();
        if (!(laterUntil > Date.now())) return false;
        onCancel();
        onUpdate({ laterUntil });
        return true;
      };
      return (
        <InputBox
          small
          autoFocus
          type='datetime-local'
          defaultValue={toDateTimeLocal(tomorrowMorning())}
          min={toDateTimeLocal(Date.now())}
          aria-label={t('todos.laterDate')}
          onKeyDown={keysOf(saveDate)}
          // A date picked in the calendar fires no Enter, so leaving the field keeps a date the user chose.
          onChange={(event) => {
            event.currentTarget.dataset.changed = 'true';
          }}
          onBlur={(event) => {
            const { value, dataset } = event.currentTarget;
            if (!dataset.changed || !saveDate(value)) onCancel();
          }}
        />
      );
    }
  }
};
