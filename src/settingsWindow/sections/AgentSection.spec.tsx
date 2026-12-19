import { act } from '@testing-library/react';

import { invoke } from '../../ipc/renderer';
import { rootReducer } from '../../store/rootReducer';
import { renderWithStore, screen } from '../../ui/test-utils';
import { AgentSection } from './AgentSection';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  Trans: ({ children }: { children: React.ReactNode }) => children,
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

beforeEach(() => {
  (invoke as jest.Mock).mockReset();
  (invoke as jest.Mock).mockImplementation((channel: string) =>
    Promise.resolve(channel === 'agent/provider-status' ? [] : undefined)
  );
});

// The section's IPC answers settle before the assertions.
const settle = () => act(() => Promise.resolve());

const schedule = () =>
  screen.queryByRole('button', {
    name: 'settings.options.agentScheduledTasks.schedule',
  });

describe('AgentSection scheduled tasks', () => {
  it('shows Schedule a task while the switch is on', async () => {
    renderWithStore(<AgentSection />);
    await settle();

    expect(schedule()).not.toBeNull();
  });

  it('hides the task list and Schedule a task with the switch off', async () => {
    renderWithStore(<AgentSection />, {
      preloadedState: {
        agentSettings: {
          ...rootReducer(undefined, { type: '@@INIT' } as never).agentSettings,
          scheduledTasks: false,
        },
      },
    });
    await settle();

    expect(schedule()).toBeNull();
  });
});
