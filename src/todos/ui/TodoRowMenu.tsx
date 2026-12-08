import { Menu, MenuItem, MenuSection } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

import type { NamedList, Todo, TodoChanges } from '../common';
import { stateOf } from '../common';
import type { TodoField } from './TodoRowEditor';
import { afterMenuCloses } from './afterMenuCloses';
import { nextMondayMorning, tomorrowMorning } from './laterDates';

type RowAction = {
  id: string;
  label: string;
  run: () => void;
};

type RowActionSection = { id: string; title?: string; items: RowAction[] };

type TodoRowMenuProps = {
  todo: Todo;
  /** The lists the item can move to. */
  lists: NamedList[];
  onEdit: (field: TodoField) => void;
  onUpdate: (changes: TodoChanges) => void;
  onRemove: () => void;
};

/** The actions on an item that do not fit in its row: when, which list, edit and remove. */
export const TodoRowMenu = ({
  todo,
  lists,
  onEdit,
  onUpdate,
  onRemove,
}: TodoRowMenuProps) => {
  const { t } = useTranslation();
  const state = stateOf(todo);
  const isDone = state === 'done';

  const whenActions: RowAction[] = isDone
    ? []
    : [
        ...(state === 'now'
          ? []
          : [
              {
                id: 'now',
                label: t('todos.moveToNow'),
                run: () => onUpdate({ laterUntil: null, waitingFor: null }),
              },
            ]),
        {
          id: 'tomorrow',
          label: t('todos.laterTomorrow'),
          run: () => onUpdate({ laterUntil: tomorrowMorning() }),
        },
        {
          id: 'next-week',
          label: t('todos.laterNextWeek'),
          run: () => onUpdate({ laterUntil: nextMondayMorning() }),
        },
        { id: 'pick', label: t('todos.laterPick'), run: () => onEdit('date') },
        {
          id: 'waiting',
          label: t('todos.waitingFor'),
          run: () => onEdit('waiting'),
        },
      ];
  const moveActions: RowAction[] = [
    ...(todo.listId
      ? [
          {
            id: 'inbox',
            label: t('todos.lists.inbox'),
            run: () => onUpdate({ listId: null }),
          },
        ]
      : []),
    ...lists
      .filter(({ id }) => id !== todo.listId)
      .map((list) => ({
        id: `list:${list.id}`,
        label: list.name,
        run: () => onUpdate({ listId: list.id }),
      })),
  ];
  // A react-stately collection can throw on an empty or conditional child: keep full sections only.
  const sections = (
    [
      { id: 'when', title: t('todos.when'), items: whenActions },
      { id: 'move', title: t('todos.lists.moveTo'), items: moveActions },
      {
        id: 'item',
        items: [
          { id: 'edit', label: t('todos.editNote'), run: () => onEdit('note') },
          { id: 'remove', label: t('todos.remove'), run: onRemove },
        ],
      },
    ] satisfies RowActionSection[]
  ).filter(({ items }) => items.length > 0);

  return (
    <Menu
      size='small'
      title={t('todos.actions')}
      aria-label={t('todos.actions')}
      onAction={(key) =>
        afterMenuCloses(
          sections.flatMap(({ items }) => items).find(({ id }) => id === key)
            ?.run
        )
      }
    >
      {sections.map(({ id, title: sectionTitle, items }) => (
        <MenuSection
          key={id}
          title={sectionTitle}
          aria-label={sectionTitle ?? t('todos.actions')}
          items={items}
        >
          {(action) => <MenuItem key={action.id}>{action.label}</MenuItem>}
        </MenuSection>
      ))}
    </Menu>
  );
};
