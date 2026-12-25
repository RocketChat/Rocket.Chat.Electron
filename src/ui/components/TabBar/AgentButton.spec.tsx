import { act } from '@testing-library/react';

import { DEFAULT_AGENT_SETTINGS } from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import type { RootState } from '../../../store/rootReducer';
import type { Todo } from '../../../todos/common';
import { renderWithStore, screen } from '../../test-utils';
import { AgentButton } from './AgentButton';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      options?.count !== undefined ? `${key}:${options.count}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../../ipc/renderer', () => ({ invoke: jest.fn() }));

jest.mock('../../../store', () => ({ dispatch: jest.fn() }));

const WORKSPACE = 'https://chat.example.com/';

const todo = (overrides: Partial<Todo>): Todo => ({
  id: 't1',
  workspaceUrl: WORKSPACE,
  createdBy: 'user',
  createdAt: 1_700_000_000_000,
  ...overrides,
});

const buildState = (overrides: Record<string, unknown> = {}) =>
  ({
    servers: [{ url: WORKSPACE, title: 'Chat' }],
    isDeveloperModeEnabled: true,
    ...overrides,
  }) as unknown as Partial<RootState>;

describe('AgentButton', () => {
  beforeEach(() => {
    jest.mocked(invoke).mockReset();
    jest.mocked(invoke).mockResolvedValue([]);
  });

  it('shows the open To-do count and labels it on the button', async () => {
    jest
      .mocked(invoke)
      .mockResolvedValue([
        todo({ id: 't1' }),
        todo({ id: 't2' }),
        todo({ id: 't3', doneAt: 1_700_000_100_000 }),
      ]);
    renderWithStore(<AgentButton />, { preloadedState: buildState() });

    expect(await screen.findByText('2')).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveAccessibleName(
      expect.stringContaining('todos.tabWithCount:2')
    );
  });

  it('counts only the items in Now', async () => {
    jest.mocked(invoke).mockResolvedValue([
      todo({ id: 't1' }),
      // A suggestion is not the user's item until they accept it.
      todo({ id: 't5', suggested: true }),
      todo({ id: 't2', laterUntil: 1_800_000_000_000 }),
      todo({ id: 't3', waitingFor: '' }),
      todo({ id: 't4', doneAt: 1_700_000_100_000 }),
    ]);
    renderWithStore(<AgentButton />, { preloadedState: buildState() });

    expect(await screen.findByText('1')).toBeInTheDocument();
    expect(screen.getByRole('button')).toHaveAccessibleName(
      expect.stringContaining('todos.tabWithCount:1')
    );
  });

  it('shows no badge when no To-do item is in Now', async () => {
    jest
      .mocked(invoke)
      .mockResolvedValue([
        todo({ id: 't1', doneAt: 1_700_000_100_000 }),
        todo({ id: 't2', waitingFor: 'Ana' }),
      ]);
    const { container } = renderWithStore(<AgentButton />, {
      preloadedState: buildState(),
    });

    await act(async () => {});

    expect(invoke).toHaveBeenCalledWith('todos/list');
    expect(container.querySelector('.rcx-badge')).toBeNull();
    expect(screen.getByRole('button')).not.toHaveAccessibleName(
      expect.stringContaining('todos.tabWithCount')
    );
  });

  it('reads no To-do items and shows no count when the To-do list is off', () => {
    jest.mocked(invoke).mockResolvedValue([todo({ id: 't1' })]);
    renderWithStore(<AgentButton />, {
      preloadedState: buildState({
        agentSettings: { ...DEFAULT_AGENT_SETTINGS, todosEnabled: false },
      }),
    });

    expect(screen.getByRole('button')).toHaveAccessibleName('agent.title');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('renders nothing and reads no To-do items when Developer Mode is off', () => {
    const { container } = renderWithStore(<AgentButton />, {
      preloadedState: buildState({ isDeveloperModeEnabled: false }),
    });

    expect(container).toBeEmptyDOMElement();
    expect(invoke).not.toHaveBeenCalledWith('todos/list');
  });
});
