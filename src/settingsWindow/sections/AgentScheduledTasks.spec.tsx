import type { AgentScheduledTask } from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import { fireEvent, render, screen } from '../../ui/test-utils';
import { AgentScheduledTasks, nextRun, taskName } from './AgentScheduledTasks';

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

const invokeMock = invoke as jest.MockedFunction<typeof invoke>;
const RUNS = {
  a: { conversationId: 'c1', at: 0, result: 'failed' },
};

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockImplementation(((channel: string) =>
    Promise.resolve(
      channel === 'agent/scheduled-task-runs' ? RUNS : undefined
    )) as unknown as typeof invoke);
});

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

  it('shows the last run with its result and opens its conversation', async () => {
    render(<AgentScheduledTasks tasks={[task({})]} onChange={jest.fn()} />);

    expect(
      await screen.findByText(
        /settings\.options\.agentScheduledTasks\.lastRun .*agentScheduledTasks\.result\.failed/
      )
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.openConversation',
      })
    );
    expect(invokeMock).toHaveBeenCalledWith('agent/open-conversation', 'c1');
  });

  it('shows no last run for a task that never ran', async () => {
    render(
      <AgentScheduledTasks tasks={[task({ id: 'b' })]} onChange={jest.fn()} />
    );

    await screen.findByText('/follow-ups');
    expect(
      screen.queryByText(/settings\.options\.agentScheduledTasks\.lastRun/)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: 'settings.options.agentScheduledTasks.openConversation',
      })
    ).not.toBeInTheDocument();
  });

  it('shows a short name and the full prompt behind Show instructions', () => {
    const prompt = `Summarize #general\nThen list each question that waits for me`;
    render(
      <AgentScheduledTasks tasks={[task({ prompt })]} onChange={jest.fn()} />
    );

    expect(screen.getByText('Summarize #general')).toBeInTheDocument();
    expect(screen.queryByText(/Then list each question/)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.showInstructions',
      })
    );
    expect(screen.getByText(/Then list each question/)).toBeInTheDocument();
  });

  it('offers no Show instructions for a one-line prompt', () => {
    render(<AgentScheduledTasks tasks={[task({})]} onChange={jest.fn()} />);

    expect(
      screen.queryByRole('button', {
        name: 'settings.options.agentScheduledTasks.showInstructions',
      })
    ).toBeNull();
  });

  it('labels Pause and Delete with text, and they change the list', () => {
    const onChange = jest.fn();
    render(<AgentScheduledTasks tasks={[task({})]} onChange={onChange} />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.pause',
      })
    );
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'a', paused: true }),
    ]);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.delete',
      })
    );
    expect(onChange).toHaveBeenLastCalledWith([]);
  });
});

describe('taskName', () => {
  it('takes the first line and cuts a long one', () => {
    expect(taskName('  /brief\nmore')).toBe('/brief');
    expect(taskName('x'.repeat(70))).toBe(`${'x'.repeat(60)}…`);
  });
});
