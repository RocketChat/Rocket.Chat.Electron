import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ipcRenderer } from 'electron';

import { invoke } from '../../ipc/renderer';
import type { NamedList, Todo } from '../common';
import { TodoList } from './TodoList';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? [key, ...Object.values(options)].join(' ') : key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('../../ipc/renderer', () => ({ invoke: jest.fn() }));

let mockSuggestedTodos: boolean | undefined;
jest.mock('react-redux', () => ({
  useSelector: (select: (state: unknown) => unknown) =>
    select({ agentSettings: { suggestedTodos: mockSuggestedTodos } }),
}));

const WORKSPACE = 'https://chat.example.com/';
const PARTNER = 'https://partner.example.com/';

const mockServers = [
  { url: WORKSPACE, title: 'Acme' },
  { url: PARTNER, title: 'Partner' },
];

jest.mock('../../ui/components/hooks/useServers', () => ({
  useServers: () => mockServers,
}));

// Tuesday 2026-12-08 15:30, local time.
const NOW = new Date(2026, 11, 8, 15, 30).getTime();

const todo = (overrides: Partial<Todo>): Todo => ({
  id: 't1',
  workspaceUrl: WORKSPACE,
  createdBy: 'user',
  createdAt: 1_700_000_000_000,
  ...overrides,
});

const updates = () =>
  jest
    .mocked(invoke)
    .mock.calls.filter(([channel]) => channel === 'todos/update');

/**
 * Opens the action menu of the row with this text and picks an action. The
 * action runs after the menu closes, so wait for its result.
 */
const chooseRowAction = async (rowText: string, action: string) => {
  const row = (await screen.findByText(rowText)).closest('li') as HTMLElement;
  const user = userEvent.setup();
  await user.click(
    row.querySelector('[aria-label="todos.actions"]') as HTMLElement
  );
  await user.click(await screen.findByText(action));
};

/** Picks a list in the filter. In the test DOM the options take a plain click, not a pointer press. */
const selectFilter = async (label: string) => {
  const user = userEvent.setup();
  if (!screen.queryByRole('listbox'))
    await user.click(
      screen.getByRole('combobox', { name: 'todos.lists.filter' })
    );
  const options = await screen.findAllByRole('option');
  fireEvent.click(
    options.find((option) => option.textContent === label) as HTMLElement
  );
};

describe('TodoList', () => {
  let todos: Todo[];
  let lists: NamedList[];
  beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    mockSuggestedTodos = undefined;
    lists = [];
    todos = [
      todo({
        id: 't1',
        messageId: 'm1',
        permalink: `${WORKSPACE}channel/general?msg=m1`,
        roomName: 'general',
        author: 'ana',
        excerpt: 'Can you review the PR?',
      }),
      todo({ id: 't2', note: 'Call the vendor', createdBy: 'agent' }),
      todo({ id: 't3', note: 'Old one', doneAt: 1_700_000_100_000 }),
    ];
    jest.mocked(invoke).mockReset();
    jest.mocked(invoke).mockImplementation((async (
      channel: string,
      ...args: unknown[]
    ) => {
      if (channel === 'todos/list') return todos;
      if (channel === 'todos/lists') return lists;
      if (channel === 'todos/save-list') return { id: 'l9', name: args[1] };
      return undefined;
    }) as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('says that an agent wrote the note on an item of the user', async () => {
    todos = [
      {
        id: 't9',
        workspaceUrl: WORKSPACE,
        note: 'Forward it',
        noteByAgent: true,
        createdBy: 'user',
        createdAt: 1,
      },
    ];
    render(<TodoList workspaceUrl={WORKSPACE} />);
    expect(await screen.findByText('todos.changedByAgent')).toBeTruthy();
    expect(screen.queryByText('todos.byAgent')).toBeNull();
  });

  it('keeps the text of a task that could not be added', async () => {
    jest.mocked(invoke).mockImplementation((async (channel: string) => {
      if (channel === 'todos/add') throw new Error('Log in first.');
      return [];
    }) as never);
    render(<TodoList workspaceUrl={WORKSPACE} />);
    const field = screen.getByLabelText('todos.addPlaceholder');
    fireEvent.change(field, { target: { value: 'Call Ana' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field).toHaveValue('');
    await waitFor(() => expect(field).toHaveValue('Call Ana'));
  });

  it('shows open items, opens a message, marks done and hands an item to the agent', async () => {
    const onAskAgent = jest.fn();
    render(<TodoList workspaceUrl={WORKSPACE} onAskAgent={onAskAgent} />);

    expect(await screen.findByText('Can you review the PR?')).toBeTruthy();
    expect(screen.getByTitle('#general · @ana')).toBeTruthy();
    expect(screen.getByText('todos.byAgent')).toBeTruthy();
    expect(screen.queryByText('Old one')).toBeNull();

    fireEvent.click(screen.getByText('Can you review the PR?'));
    expect(invoke).toHaveBeenCalledWith('todos/open', 't1');

    const checkbox = screen.getAllByRole('checkbox')[0];
    // The tooltip sits on the visible box, not on the hidden input.
    const tooltip = checkbox.closest('[title]');
    expect(tooltip === checkbox).toBe(false);
    expect(tooltip?.getAttribute('title')).toBe('todos.markDone');
    fireEvent.click(checkbox);
    expect(invoke).toHaveBeenCalledWith('todos/update', 't1', { done: true });

    fireEvent.click(screen.getAllByLabelText('todos.askAgent')[1]);
    expect(onAskAgent).toHaveBeenCalledWith(todos[1]);
  });

  it('shows suggestions in their own tab with their room link, accepts and dismisses them, and asks for more', async () => {
    todos.push(
      todo({
        id: 's1',
        messageId: 'm5',
        permalink: `${WORKSPACE}channel/sales?msg=m5`,
        roomName: 'sales',
        excerpt: 'Can you send the deck by Friday?',
        createdBy: 'agent',
        suggested: true,
      }),
      todo({
        id: 's2',
        note: 'Book the demo room',
        createdBy: 'agent',
        suggested: true,
      })
    );
    const onSuggest = jest.fn();
    render(<TodoList workspaceUrl={WORKSPACE} onSuggest={onSuggest} />);

    const tab = await screen.findByText(
      'todos.viewWithCount todos.views.suggested 2'
    );
    expect(screen.queryByText('Book the demo room')).toBeNull();
    fireEvent.click(tab);
    const group = screen.getByRole('list', { name: 'todos.views.suggested' });
    expect(group.textContent).toContain('Can you send the deck by Friday?');
    expect(group.textContent).toContain('#sales');
    // Now counts the user's own items only.
    expect(
      screen.getByText('todos.viewWithCount todos.views.now 2')
    ).toBeTruthy();

    fireEvent.click(screen.getByText('Can you send the deck by Friday?'));
    expect(invoke).toHaveBeenCalledWith('todos/open', 's1');
    fireEvent.click(screen.getAllByText('todos.suggestions.accept')[0]);
    expect(invoke).toHaveBeenCalledWith('todos/update', 's1', {
      accepted: true,
    });
    fireEvent.click(screen.getAllByText('todos.suggestions.dismiss')[1]);
    expect(invoke).toHaveBeenCalledWith('todos/remove', 's2');

    fireEvent.click(screen.getByText('todos.suggestions.find'));
    expect(onSuggest).toHaveBeenCalledTimes(1);
  });

  it('keeps the open suggestions tab after the last answer, and hides it once the user leaves', async () => {
    todos.push(todo({ id: 's2', note: 'Book the demo room', suggested: true }));
    render(<TodoList workspaceUrl={WORKSPACE} />);
    fireEvent.click(
      await screen.findByText('todos.viewWithCount todos.views.suggested 1')
    );
    todos = todos.filter(({ id }) => id !== 's2');
    act(() => {
      ipcRenderer.emit('todos/changed');
    });
    expect(await screen.findByText('todos.emptyView.suggested')).toBeTruthy();
    fireEvent.click(screen.getByText('todos.viewWithCount todos.views.now 2'));
    expect(screen.queryByText('todos.views.suggested')).toBeNull();
  });

  it('hides the suggestions and the button while suggestions are off', async () => {
    mockSuggestedTodos = false;
    todos.push(todo({ id: 's2', note: 'Book the demo room', suggested: true }));
    render(<TodoList workspaceUrl={WORKSPACE} onSuggest={jest.fn()} />);
    await screen.findByText('Call the vendor');
    expect(screen.queryByText('Book the demo room')).toBeNull();
    expect(screen.queryByText(/todos\.views\.suggested/)).toBeNull();
    expect(screen.queryByText('todos.suggestions.find')).toBeNull();
    expect(screen.queryByText('todos.suggestions.accept')).toBeNull();
  });

  it('adds a task from the field and reads the list again when it changes', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');
    expect(screen.queryByLabelText('todos.askAgent')).toBeNull();

    const field = screen.getByLabelText('todos.addPlaceholder');
    fireEvent.change(field, { target: { value: '  Book the room ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(invoke).toHaveBeenCalledWith('todos/add', {
      workspaceUrl: WORKSPACE,
      note: 'Book the room',
    });

    todos = [todo({ id: 't4', note: 'Book the room' })];
    await act(async () => {
      ipcRenderer.emit('todos/changed');
    });
    expect(await screen.findByText('Book the room')).toBeTruthy();
    expect(screen.queryByText('Call the vendor')).toBeNull();
  });

  it('saves an edited note once when Enter is pressed', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await chooseRowAction('Call the vendor', 'todos.editNote');
    const field = (await screen.findByLabelText(
      'todos.note'
    )) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Call the vendor today' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    // Closing the field blurs it, which must not save a second time.
    fireEvent.blur(field);

    expect(screen.queryByLabelText('todos.note')).toBeNull();
    expect(updates()).toEqual([
      ['todos/update', 't2', { note: 'Call the vendor today' }],
    ]);
  });

  it('keeps the text of a task when its note is cleared', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await chooseRowAction('Call the vendor', 'todos.editNote');
    const field = (await screen.findByLabelText(
      'todos.note'
    )) as HTMLInputElement;
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(updates()).toEqual([]);
  });

  it('shows each view with its items and counts, and Later by its time', async () => {
    todos.push(
      todo({ id: 'l1', note: 'Late one', laterUntil: NOW + 3_000_000 }),
      todo({ id: 'l2', note: 'Soon one', laterUntil: NOW + 1_000_000 }),
      todo({ id: 'w1', note: 'Quote', waitingFor: 'the vendor' })
    );
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');

    expect(screen.queryByText('Soon one')).toBeNull();
    expect(screen.queryByText('Quote')).toBeNull();
    expect(
      screen.getByText('todos.viewWithCount todos.views.now 2')
    ).toBeTruthy();
    expect(
      screen.getByText('todos.viewWithCount todos.views.later 2')
    ).toBeTruthy();
    expect(
      screen.getByText('todos.viewWithCount todos.views.waiting 1')
    ).toBeTruthy();
    expect(screen.getByText('todos.views.done')).toBeTruthy();

    fireEvent.click(
      screen.getByText('todos.viewWithCount todos.views.later 2')
    );
    const titles = screen
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(titles[0]).toContain('Soon one');
    expect(titles[1]).toContain('Late one');
    expect(screen.queryByText('Call the vendor')).toBeNull();

    fireEvent.click(
      screen.getByText('todos.viewWithCount todos.views.waiting 1')
    );
    expect(screen.getByText('Quote')).toBeTruthy();
    expect(screen.getByText(/todos\.waitingReason the vendor/)).toBeTruthy();

    fireEvent.click(screen.getByText('todos.views.done'));
    expect(screen.getByText('Old one')).toBeTruthy();
  });

  it('shows the empty text of a view', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');
    fireEvent.click(screen.getByText('todos.views.waiting'));
    expect(screen.getByText('todos.emptyView.waiting')).toBeTruthy();
    expect(screen.queryByText('todos.emptyHint')).toBeNull();
  });

  it('filters by list, and adds a task to the selected list', async () => {
    lists = [{ id: 'l1', name: 'Launch' }];
    todos.push(todo({ id: 'p1', note: 'Write the post', listId: 'l1' }));
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Write the post');
    // All lists name the list of an item.
    expect(screen.getByText('Launch')).toBeTruthy();

    await selectFilter('todos.lists.inbox');
    expect(screen.queryByText('Write the post')).toBeNull();
    expect(screen.getByText('Call the vendor')).toBeTruthy();

    await selectFilter('Launch');
    expect(screen.getByText('Write the post')).toBeTruthy();
    expect(screen.queryByText('Call the vendor')).toBeNull();

    const field = screen.getByLabelText('todos.addPlaceholder');
    fireEvent.change(field, { target: { value: 'Book the venue' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(invoke).toHaveBeenCalledWith('todos/add', {
      workspaceUrl: WORKSPACE,
      note: 'Book the venue',
      listId: 'l1',
    });
  });

  it('makes a new list and selects it', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('todos.lists.actions'));
    await user.click(await screen.findByText('todos.lists.new'));

    const field = await screen.findByLabelText('todos.lists.namePlaceholder');
    // The field takes no more than the store keeps.
    expect((field as HTMLInputElement).maxLength).toBe(60);
    fireEvent.change(field, { target: { value: ' Launch ' } });
    lists = [{ id: 'l9', name: 'Launch' }];
    await act(async () => {
      fireEvent.keyDown(field, { key: 'Enter' });
    });
    expect(invoke).toHaveBeenCalledWith('todos/save-list', null, 'Launch');
    await act(async () => {
      ipcRenderer.emit('todos/changed');
    });
    expect(screen.queryByText('Call the vendor')).toBeNull();
    expect(screen.getByLabelText('todos.addPlaceholder')).toBeTruthy();
  });

  it('sends the change of each row action', async () => {
    lists = [{ id: 'l1', name: 'Launch' }];
    todos.push(todo({ id: 'l2', note: 'Soon one', laterUntil: NOW + 1000 }));
    render(<TodoList workspaceUrl={WORKSPACE} />);

    await chooseRowAction('Call the vendor', 'todos.laterTomorrow');
    await chooseRowAction('Call the vendor', 'todos.laterNextWeek');
    await chooseRowAction('Call the vendor', 'Launch');
    fireEvent.click(await screen.findByText(/todos\.views\.later/));
    await chooseRowAction('Soon one', 'todos.moveToNow');

    await waitFor(() =>
      expect(updates()).toEqual([
        [
          'todos/update',
          't2',
          { laterUntil: new Date(2026, 11, 9, 9, 0).getTime() },
        ],
        [
          'todos/update',
          't2',
          { laterUntil: new Date(2026, 11, 14, 9, 0).getTime() },
        ],
        ['todos/update', 't2', { listId: 'l1' }],
        ['todos/update', 'l2', { laterUntil: null, waitingFor: null }],
      ])
    );
  });

  it('saves a Waiting reason on Enter and drops it on Escape', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);

    await chooseRowAction('Call the vendor', 'todos.waitingFor');
    let field = await screen.findByLabelText('todos.waitingPlaceholder');
    fireEvent.change(field, { target: { value: 'Ana' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByLabelText('todos.waitingPlaceholder')).toBeNull();
    expect(updates()).toEqual([]);

    await chooseRowAction('Call the vendor', 'todos.waitingFor');
    field = await screen.findByLabelText('todos.waitingPlaceholder');
    fireEvent.change(field, { target: { value: 'Ana' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByLabelText('todos.waitingPlaceholder')).toBeNull();
    expect(updates()).toEqual([['todos/update', 't2', { waitingFor: 'Ana' }]]);
  });

  it('saves a picked date in the future only', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);

    await chooseRowAction('Call the vendor', 'todos.laterPick');
    const field = (await screen.findByLabelText(
      'todos.laterDate'
    )) as HTMLInputElement;
    expect(field.value).toBe('2026-12-09T09:00');
    // The picker offers no time in the past.
    expect(field.min).toBe('2026-12-08T15:30');
    fireEvent.change(field, { target: { value: '2026-12-08T09:00' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(updates()).toEqual([]);

    fireEvent.change(field, { target: { value: '2026-12-10T14:15' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByLabelText('todos.laterDate')).toBeNull();
    expect(updates()).toEqual([
      [
        'todos/update',
        't2',
        { laterUntil: new Date(2026, 11, 10, 14, 15).getTime() },
      ],
    ]);
  });

  it('keeps a date picked in the calendar when the field loses focus, and drops an untouched one', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);

    await chooseRowAction('Call the vendor', 'todos.laterPick');
    fireEvent.blur(await screen.findByLabelText('todos.laterDate'));
    expect(screen.queryByLabelText('todos.laterDate')).toBeNull();
    expect(updates()).toEqual([]);

    await chooseRowAction('Call the vendor', 'todos.laterPick');
    const field = await screen.findByLabelText('todos.laterDate');
    // The calendar sets the value with no Enter on the field.
    fireEvent.change(field, { target: { value: '2026-12-11T10:00' } });
    fireEvent.blur(field);
    expect(screen.queryByLabelText('todos.laterDate')).toBeNull();
    expect(updates()).toEqual([
      [
        'todos/update',
        't2',
        { laterUntil: new Date(2026, 11, 11, 10, 0).getTime() },
      ],
    ]);
  });

  it('names the workspace of an item from another workspace only', async () => {
    todos.push(
      todo({
        id: 'o1',
        workspaceUrl: PARTNER,
        note: 'Ship it',
        roomName: 'sales',
        author: 'bo',
      }),
      todo({ id: 'o2', workspaceUrl: PARTNER, note: 'Send the invoice' })
    );
    render(<TodoList workspaceUrl={WORKSPACE} />);

    expect(await screen.findByTitle('Partner · #sales · @bo')).toBeTruthy();
    expect(screen.getByTitle('Partner')).toBeTruthy();
    expect(screen.queryByTitle('Acme')).toBeNull();
  });

  it('shows the review button when the workspace has an open item, and a click asks once', async () => {
    const onReview = jest.fn();
    render(<TodoList workspaceUrl={WORKSPACE} onReview={onReview} />);

    fireEvent.click(await screen.findByText('todos.review'));
    expect(onReview).toHaveBeenCalledTimes(1);
    expect(onReview).toHaveBeenCalledWith(undefined);
  });

  it('reviews the selected list', async () => {
    const onReview = jest.fn();
    lists = [{ id: 'l1', name: 'Launch' }];
    todos.push(todo({ id: 'p1', note: 'Write the post', listId: 'l1' }));
    render(<TodoList workspaceUrl={WORKSPACE} onReview={onReview} />);
    await screen.findByText('Write the post');

    await selectFilter('Launch');
    fireEvent.click(screen.getByText('todos.review'));
    expect(onReview).toHaveBeenCalledWith({ id: 'l1', name: 'Launch' });
  });

  it('hides the review button when no onReview is given', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');
    expect(screen.queryByText('todos.review')).toBeNull();
  });

  it('hides the review button when only another workspace has open items', async () => {
    todos = [todo({ id: 'o1', workspaceUrl: PARTNER, note: 'Ship it' })];
    render(<TodoList workspaceUrl={WORKSPACE} onReview={jest.fn()} />);

    expect(await screen.findByText('Ship it')).toBeTruthy();
    expect(screen.queryByText('todos.review')).toBeNull();
  });

  it('takes the reminder mark of a task away with a click on its title', async () => {
    todos = [
      todo({ id: 't2', note: 'Call the vendor', nudge: 'due' }),
      todo({ id: 't4', note: 'Plain task' }),
    ];
    render(<TodoList workspaceUrl={WORKSPACE} />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Call the vendor' })
    );
    expect(invoke).toHaveBeenCalledWith('todos/open', 't2');
    // A task with no mark has nothing to open.
    expect(screen.queryByRole('button', { name: 'Plain task' })).toBeNull();
  });

  it('asks to delete the selected list, and stays on it until it is gone', async () => {
    lists = [{ id: 'l1', name: 'Launch' }];
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');
    await selectFilter('Launch');

    const user = userEvent.setup();
    await user.click(screen.getByLabelText('todos.lists.actions'));
    await user.click(await screen.findByText('todos.lists.delete'));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('todos/remove-list', 'l1')
    );
    // The main process asks first: the list can still be there.
    expect(
      screen.getByRole('combobox', { name: 'todos.lists.filter' }).textContent
    ).toContain('Launch');
  });

  it('leaves Enter to an input method that still composes a word', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    await screen.findByText('Call the vendor');

    const addField = screen.getByLabelText('todos.addPlaceholder');
    fireEvent.change(addField, { target: { value: 'kaigi' } });
    fireEvent.keyDown(addField, { key: 'Enter', isComposing: true });
    expect(invoke).not.toHaveBeenCalledWith('todos/add', expect.anything());

    await chooseRowAction('Call the vendor', 'todos.waitingFor');
    const waitingField = await screen.findByLabelText(
      'todos.waitingPlaceholder'
    );
    fireEvent.change(waitingField, { target: { value: 'ana' } });
    fireEvent.keyDown(waitingField, { key: 'Enter', isComposing: true });
    expect(screen.getByLabelText('todos.waitingPlaceholder')).toBeTruthy();
    expect(updates()).toEqual([]);
    fireEvent.keyDown(waitingField, { key: 'Escape' });

    const user = userEvent.setup();
    await user.click(screen.getByLabelText('todos.lists.actions'));
    await user.click(await screen.findByText('todos.lists.new'));
    const listField = await screen.findByLabelText(
      'todos.lists.namePlaceholder'
    );
    fireEvent.change(listField, { target: { value: 'risuto' } });
    fireEvent.keyDown(listField, { key: 'Enter', isComposing: true });
    expect(screen.getByLabelText('todos.lists.namePlaceholder')).toBeTruthy();
    expect(invoke).not.toHaveBeenCalledWith(
      'todos/save-list',
      expect.anything(),
      expect.anything()
    );
  });
});
