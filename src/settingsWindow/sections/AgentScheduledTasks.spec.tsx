import type { AgentScheduledTask } from '../../agent/common';
import { render, screen } from '../../ui/test-utils';
import { AgentScheduledTasks, nextRun } from './AgentScheduledTasks';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      options ? `${key} ${JSON.stringify(options)}` : key,
    i18n: { language: 'en', changeLanguage: jest.fn() },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

jest.mock('../../ipc/renderer', () => ({
  invoke: jest.fn(),
}));

const WEEKDAYS = [1, 2, 3, 4, 5];
// Friday 2026-12-18, 10:00 local time.
const FRIDAY = new Date(2026, 11, 18, 10, 0);

const task = (changes: Partial<AgentScheduledTask>): AgentScheduledTask => ({
  id: 'a',
  prompt: '/follow-ups',
  days: WEEKDAYS,
  time: '09:00',
  since: 0,
  ...changes,
});

describe('nextRun', () => {
  it('skips the weekend for a weekday task whose time passed today', () => {
    expect(nextRun(task({}), FRIDAY)).toEqual(new Date(2026, 11, 21, 9, 0));
  });

  it('gives today when the time is still ahead', () => {
    expect(nextRun(task({ time: '17:30' }), FRIDAY)).toEqual(
      new Date(2026, 11, 18, 17, 30)
    );
  });

  it('gives the same weekday next week for a one-day task', () => {
    expect(nextRun(task({ days: [5] }), FRIDAY)).toEqual(
      new Date(2026, 11, 25, 9, 0)
    );
  });

  it('gives nothing for a paused task', () => {
    expect(nextRun(task({ paused: true }), FRIDAY)).toBeUndefined();
  });
});

describe('AgentScheduledTasks', () => {
  it('shows the next run of an active task and none for a paused one', () => {
    render(
      <AgentScheduledTasks
        tasks={[
          task({ id: 'a', prompt: 'active' }),
          task({ id: 'b', prompt: 'held', paused: true }),
        ]}
        onChange={jest.fn()}
      />
    );

    expect(
      screen.getAllByText(/settings\.options\.agentScheduledTasks\.next/)
    ).toHaveLength(1);
    expect(
      screen.getByText('settings.options.agentScheduledTasks.paused')
    ).toBeInTheDocument();
  });
});
