import { act, fireEvent, render, screen } from '@testing-library/react';
import { ipcRenderer } from 'electron';

import { invoke } from '../../ipc/renderer';
import type { Todo } from '../common';
import { TodoList } from './TodoList';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

jest.mock('../../ipc/renderer', () => ({ invoke: jest.fn() }));

const WORKSPACE = 'https://chat.example.com/';

const todo = (overrides: Partial<Todo>): Todo => ({
  id: 't1',
  workspaceUrl: WORKSPACE,
  createdBy: 'user',
  createdAt: 1_700_000_000_000,
  ...overrides,
});

describe('TodoList', () => {
  let todos: Todo[];
  beforeEach(() => {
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
    jest
      .mocked(invoke)
      .mockImplementation((async (channel: string) =>
        channel === 'todos/list' ? todos : undefined) as never);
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

    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(invoke).toHaveBeenCalledWith('todos/update', 't1', { done: true });

    fireEvent.click(screen.getAllByLabelText('todos.askAgent')[1]);
    expect(onAskAgent).toHaveBeenCalledWith(todos[1]);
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
    await screen.findByText('Call the vendor');
    fireEvent.click(screen.getAllByLabelText('todos.editNote')[1]);
    const field = screen.getByLabelText('todos.note') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Call the vendor today' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    // Closing the field blurs it, which must not save a second time.
    fireEvent.blur(field);

    expect(screen.queryByLabelText('todos.note')).toBeNull();
    expect(
      jest
        .mocked(invoke)
        .mock.calls.filter(([channel]) => channel === 'todos/update')
    ).toEqual([['todos/update', 't2', { note: 'Call the vendor today' }]]);
  });

  it('shows the done items on request', async () => {
    render(<TodoList workspaceUrl={WORKSPACE} />);
    fireEvent.click(await screen.findByText('todos.done'));
    expect(screen.getByText('Old one')).toBeTruthy();
  });
});
