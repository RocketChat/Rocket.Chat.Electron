import { readFileSync } from 'fs';
import { join } from 'path';

import userEvent from '@testing-library/user-event';

import type { AgentScheduledTask } from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import type { Server } from '../../servers/common';
import { fireEvent, render, screen } from '../../ui/test-utils';
import { dayName } from './AgentScheduledTaskForm';
import { AgentScheduledTasks, nextRun, taskName } from './AgentScheduledTasks';

const mockTexts: Record<string, string> = {};
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, string>) =>
      mockTexts[key] ?? (options ? `${key} ${JSON.stringify(options)}` : key),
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

  it('gives the next start today for a task that repeats every 2 hours', () => {
    expect(nextRun(task({ everyHours: 2 }), FRIDAY)).toEqual(
      new Date(2026, 11, 18, 11, 0)
    );
  });

  it('gives the first start of the next day after the last start of today', () => {
    const lateFriday = new Date(2026, 11, 18, 17, 30);
    expect(nextRun(task({ everyHours: 8 }), lateFriday)).toEqual(
      new Date(2026, 11, 21, 9, 0)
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

  const prompt = () =>
    screen.queryByRole('textbox', {
      name: 'settings.options.agentScheduledTasks.prompt',
    });
  const button = (name: string) =>
    screen.getByRole('button', {
      name: `settings.options.agentScheduledTasks.${name}`,
    });

  it('keeps the add form closed until Schedule a task is clicked', () => {
    render(<AgentScheduledTasks tasks={[task({})]} onChange={jest.fn()} />);

    expect(prompt()).toBeNull();
    fireEvent.click(button('schedule'));
    expect(prompt()).not.toBeNull();
    expect(
      screen.queryByRole('button', {
        name: 'settings.options.agentScheduledTasks.schedule',
      })
    ).toBeNull();
  });

  it('shows Schedule a task when there are no tasks', () => {
    render(<AgentScheduledTasks tasks={[]} onChange={jest.fn()} />);

    expect(prompt()).toBeNull();
    expect(button('schedule')).toBeTruthy();
  });

  it('closes the form on Cancel and adds nothing', () => {
    const onChange = jest.fn();
    render(<AgentScheduledTasks tasks={[]} onChange={onChange} />);

    fireEvent.click(button('schedule'));
    fireEvent.change(prompt()!, { target: { value: '/brief' } });
    fireEvent.click(button('cancel'));

    expect(prompt()).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(button('schedule'));
    expect(prompt()).toHaveValue('');
  });

  it('closes the form after Add', () => {
    const onChange = jest.fn();
    render(<AgentScheduledTasks tasks={[]} onChange={onChange} />);

    fireEvent.click(button('schedule'));
    fireEvent.change(prompt()!, { target: { value: '/brief' } });
    fireEvent.click(button('add'));

    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ prompt: '/brief' }),
    ]);
    expect(prompt()).toBeNull();
    expect(button('schedule')).toBeTruthy();
  });

  it('says that no task exists yet, and hides the line when one does', () => {
    const empty = 'settings.options.agentScheduledTasks.empty';
    const { rerender } = render(
      <AgentScheduledTasks tasks={[]} onChange={jest.fn()} />
    );
    expect(screen.getByText(empty)).toBeInTheDocument();

    rerender(<AgentScheduledTasks tasks={[task({})]} onChange={jest.fn()} />);
    expect(screen.queryByText(empty)).toBeNull();
  });

  it('keeps the open form in its own labelled box', () => {
    render(<AgentScheduledTasks tasks={[task({})]} onChange={jest.fn()} />);
    fireEvent.click(button('schedule'));

    const form = screen.getByRole('group', {
      name: 'settings.options.agentScheduledTasks.schedule',
    });
    expect(form).toContainElement(prompt());
    expect(form).toContainElement(button('add'));
    expect(form).not.toContainElement(button('runNow'));
  });

  it('shows the names of the time and repeat fields above them', () => {
    render(<AgentScheduledTasks tasks={[]} onChange={jest.fn()} />);
    fireEvent.click(button('schedule'));

    for (const field of ['time', 'repeat']) {
      const name = `settings.options.agentScheduledTasks.${field}`;
      expect(screen.getByText(name, { selector: 'label' })).toBeVisible();
    }
  });

  it('hides the empty line while the form is open', () => {
    render(<AgentScheduledTasks tasks={[]} onChange={jest.fn()} />);
    fireEvent.click(button('schedule'));

    expect(
      screen.queryByText('settings.options.agentScheduledTasks.empty')
    ).toBeNull();
  });

  it('shows the start time in the same format as the next run', () => {
    render(<AgentScheduledTasks tasks={[task({})]} onChange={jest.fn()} />);

    expect(screen.getByText(/Tasks\.when /)).toHaveTextContent('09:00 AM');
    expect(screen.getByText(/Tasks\.next /)).toHaveTextContent('09:00 AM');
  });

  describe('Edit', () => {
    const saved = task({
      prompt: '/brief',
      days: [1, 3],
      time: '14:30',
      everyHours: 2,
      onlyUrgent: true,
      since: 5,
    });
    const time = () =>
      screen.getByLabelText('settings.options.agentScheduledTasks.time');

    it('opens the form with the values of the task', () => {
      render(<AgentScheduledTasks tasks={[saved]} onChange={jest.fn()} />);
      fireEvent.click(button('edit'));

      expect(
        screen.getByRole('group', {
          name: 'settings.options.agentScheduledTasks.editTask',
        })
      ).toContainElement(prompt());
      expect(prompt()).toHaveValue('/brief');
      expect(time()).toHaveValue('14:30');
      expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(
        3
      );
      expect(screen.getByRole('checkbox', { name: 'Mon' })).toBeChecked();
      expect(screen.getByRole('checkbox', { name: 'Wed' })).toBeChecked();
      expect(
        screen.getAllByText(/everyHours {"count":2}/).length
      ).toBeGreaterThan(0);
    });

    it('saves a new prompt on the same task, and a start that waits still runs', () => {
      const onChange = jest.fn();
      const other = task({ id: 'b' });
      render(
        <AgentScheduledTasks tasks={[saved, other]} onChange={onChange} />
      );
      fireEvent.click(screen.getAllByText(/Tasks\.edit$/)[0]);
      fireEvent.change(prompt()!, { target: { value: '/follow-ups' } });
      fireEvent.click(button('save'));

      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith([
        { ...saved, prompt: '/follow-ups' },
        other,
      ]);
      expect(prompt()).toBeNull();
    });

    it('counts a new time from now, so a time that passed today waits', () => {
      jest.useFakeTimers({ now: FRIDAY });
      try {
        const onChange = jest.fn();
        render(
          <AgentScheduledTasks
            tasks={[task({ time: '17:00' })]}
            onChange={onChange}
          />
        );
        fireEvent.click(button('edit'));
        fireEvent.change(time(), { target: { value: '08:00' } });
        fireEvent.click(button('save'));

        expect(onChange).toHaveBeenCalledWith([
          task({ time: '08:00', since: FRIDAY.getTime() }),
        ]);
      } finally {
        jest.useRealTimers();
      }
    });

    it('turns the check-in off on a task that had it', () => {
      const onChange = jest.fn();
      render(<AgentScheduledTasks tasks={[saved]} onChange={onChange} />);
      fireEvent.click(button('edit'));
      fireEvent.click(screen.getByLabelText(/Tasks\.onlyUrgent/));
      fireEvent.click(button('save'));

      expect(onChange).toHaveBeenCalledWith([
        { ...saved, onlyUrgent: undefined },
      ]);
    });

    it('changes nothing on Cancel', () => {
      const onChange = jest.fn();
      render(<AgentScheduledTasks tasks={[saved]} onChange={onChange} />);
      fireEvent.click(button('edit'));
      fireEvent.change(prompt()!, { target: { value: 'other' } });
      fireEvent.click(button('cancel'));

      expect(onChange).not.toHaveBeenCalled();
      expect(prompt()).toBeNull();
      fireEvent.click(button('edit'));
      expect(prompt()).toHaveValue('/brief');
    });
  });

  it('says why Add task is off while the prompt is empty', () => {
    const needPrompt = 'settings.options.agentScheduledTasks.needPrompt';
    render(<AgentScheduledTasks tasks={[]} onChange={jest.fn()} />);
    fireEvent.click(button('schedule'));

    expect(button('add')).toBeDisabled();
    expect(button('add')).toHaveAccessibleDescription(needPrompt);

    fireEvent.change(prompt()!, { target: { value: '/brief' } });
    expect(button('add')).toBeEnabled();
    expect(screen.queryByText(needPrompt)).toBeNull();
  });

  it('adds a check-in when its box is ticked, and a plain task when not', () => {
    const onChange = jest.fn();
    render(<AgentScheduledTasks tasks={[]} onChange={onChange} />);
    const addWith = (isCheckIn: boolean) => {
      fireEvent.click(button('schedule'));
      fireEvent.change(prompt()!, { target: { value: '/brief' } });
      if (isCheckIn) {
        fireEvent.click(
          screen.getByLabelText(
            'settings.options.agentScheduledTasks.onlyUrgent'
          )
        );
      }
      fireEvent.click(button('add'));
      return onChange.mock.lastCall[0][0];
    };

    expect(addWith(true)).toMatchObject({ onlyUrgent: true });
    expect(addWith(false)).not.toHaveProperty('onlyUrgent');
  });

  it('adds a task that repeats every 2 hours, and a daily task by default', async () => {
    const onChange = jest.fn();
    const user = userEvent.setup();
    render(<AgentScheduledTasks tasks={[]} onChange={onChange} />);
    const addWith = async (hours?: number) => {
      fireEvent.click(button('schedule'));
      fireEvent.change(prompt()!, { target: { value: '/brief' } });
      if (hours) {
        await user.click(
          screen.getByRole('combobox', {
            name: 'settings.options.agentScheduledTasks.repeat',
          })
        );
        // In the test DOM the options take a plain click, not a pointer press.
        fireEvent.click(
          (
            await screen.findAllByRole('option', undefined, { timeout: 4000 })
          ).find((option) => option.textContent?.includes(`"count":${hours}}`))!
        );
      }
      fireEvent.click(button('add'));
      return onChange.mock.lastCall[0][0];
    };

    expect(await addWith(2)).toMatchObject({ everyHours: 2 });
    expect(await addWith()).not.toHaveProperty('everyHours');
  }, 10_000);

  it('shows the repeat of a task in its schedule line', () => {
    render(
      <AgentScheduledTasks
        tasks={[task({ everyHours: 2 })]}
        onChange={jest.fn()}
      />
    );

    expect(
      screen.getByText(/agentScheduledTasks\.whenEvery .*"count":2/)
    ).toBeTruthy();
  });

  it('turns the check-in on and off on a task in the list', () => {
    const onChange = jest.fn();
    const { rerender } = render(
      <AgentScheduledTasks tasks={[task({})]} onChange={onChange} />
    );
    const box = () =>
      screen.getByLabelText('settings.options.agentScheduledTasks.checkIn');

    expect(box()).not.toBeChecked();
    fireEvent.click(box());
    expect(onChange).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'a', onlyUrgent: true }),
    ]);

    rerender(
      <AgentScheduledTasks
        tasks={[task({ onlyUrgent: true })]}
        onChange={onChange}
      />
    );
    expect(box()).toBeChecked();
    fireEvent.click(box());
    expect(onChange.mock.lastCall[0][0].onlyUrgent).toBeFalsy();
  });

  it('marks a check-in and shows that its last run found nothing urgent', async () => {
    invokeMock.mockImplementation(((channel: string) =>
      Promise.resolve(
        channel === 'agent/scheduled-task-runs'
          ? { a: { conversationId: 'c1', at: 0, result: 'quiet' } }
          : undefined
      )) as unknown as typeof invoke);
    render(
      <AgentScheduledTasks
        tasks={[task({ onlyUrgent: true })]}
        onChange={jest.fn()}
      />
    );

    expect(
      screen.getByText('settings.options.agentScheduledTasks.checkIn')
    ).toBeTruthy();
    expect(
      await screen.findByText(/agentScheduledTasks\.result\.quiet/)
    ).toBeTruthy();
  });
});

describe('AgentScheduledTasks workspace', () => {
  const A = 'https://a.example/';
  const B = 'https://b.example/';
  const server = (url: string, title: string, isConnected = true): Server => ({
    url,
    title,
    ...(isConnected && {
      agentCredentials: { oauth: {} } as Server['agentCredentials'],
    }),
  });
  const both = [server(A, 'Alpha'), server(B, 'Beta')];
  const onlyA = [server(A, 'Alpha'), server(B, 'Beta', false)];
  const button = (name: string) =>
    screen.getByRole('button', {
      name: `settings.options.agentScheduledTasks.${name}`,
    });
  const control = () =>
    screen.queryByRole('combobox', {
      name: 'settings.options.agentScheduledTasks.workspace',
    });
  const runsIn = () =>
    screen.queryByText(/agentScheduledTasks\.runsIn/)?.textContent;
  const held = () =>
    screen.queryByText(/agentScheduledTasks\.held/)?.textContent;
  const show = (tasks: AgentScheduledTask[], servers?: Server[]) => {
    const onChange = jest.fn();
    render(
      <AgentScheduledTasks
        tasks={tasks}
        servers={servers}
        onChange={onChange}
      />
    );
    return () => onChange.mock.lastCall[0][0] as AgentScheduledTask;
  };
  const add = () => {
    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'settings.options.agentScheduledTasks.prompt',
      }),
      { target: { value: '/brief' } }
    );
    fireEvent.click(button('add'));
  };

  it('adds a task in the workspace that the user picks', async () => {
    const saved = show([], both);
    fireEvent.click(button('schedule'));
    expect(control()).toHaveTextContent('Alpha');

    await userEvent.setup().click(control()!);
    fireEvent.click(await screen.findByRole('option', { name: 'Beta' }));
    add();

    expect(saved()).toMatchObject({ workspaceUrl: B });
  });

  it('adds a task in the first connected workspace by default', () => {
    const saved = show([], both);
    fireEvent.click(button('schedule'));
    add();

    expect(saved()).toMatchObject({ workspaceUrl: A });
  });

  it('shows the workspace of each task in its row', () => {
    show([task({ workspaceUrl: B })], both);

    expect(runsIn()).toContain('Beta');
    expect(held()).toBeUndefined();
  });

  it('shows the first connected workspace for a task saved with none', () => {
    show([task({})], both);

    expect(runsIn()).toContain('Alpha');
  });

  it('tells two workspaces with the same name apart by their URL', () => {
    show([task({ workspaceUrl: B })], [server(A, 'Chat'), server(B, 'Chat')]);

    expect(runsIn()).toContain(`Chat (${B})`);
  });

  it.each([
    ['one workspace is connected', onlyA],
    ['the switch is off', undefined],
  ])('shows no workspace while %s', (_, servers) => {
    const saved = show([task({})], servers);
    expect(runsIn()).toBeUndefined();
    fireEvent.click(button('edit'));
    expect(control()).toBeNull();
    fireEvent.click(button('save'));

    expect(saved()).not.toHaveProperty('workspaceUrl');
  });

  it('says that a task waits for its disconnected workspace, and keeps it on Edit', () => {
    const saved = show([task({ workspaceUrl: B })], onlyA);

    expect(held()).toContain('Beta');
    expect(runsIn()).toBeUndefined();
    expect(screen.queryByText(/agentScheduledTasks\.next/)).toBeNull();
    expect(button('runNow')).toBeDisabled();

    fireEvent.click(button('edit'));
    expect(control()).toHaveTextContent('Beta');
    fireEvent.click(button('save'));
    expect(saved()).toMatchObject({ workspaceUrl: B });
  });

  it('moves a waiting task to the only connected workspace', async () => {
    const saved = show([task({ workspaceUrl: B })], onlyA);
    fireEvent.click(button('edit'));

    await userEvent.setup().click(control()!);
    fireEvent.click(await screen.findByRole('option', { name: 'Alpha' }));
    fireEvent.click(button('save'));

    expect(saved()).toMatchObject({ workspaceUrl: A });
  });

  it('keeps the chosen workspace of a task that is edited while the switch is off', () => {
    const saved = show([task({ workspaceUrl: B })], undefined);
    expect(held()).toBeUndefined();
    expect(button('runNow')).toBeEnabled();
    fireEvent.click(button('edit'));
    fireEvent.click(button('save'));

    expect(saved()).toMatchObject({ workspaceUrl: B });
  });
});

describe('AgentScheduledTasks starters', () => {
  const starter = (name: string) =>
    screen.queryByRole('button', {
      name: `settings.options.agentScheduledTasks.starters.${name}`,
    });
  const prompt = () =>
    screen.queryByRole('textbox', {
      name: 'settings.options.agentScheduledTasks.prompt',
    });
  const isChecked = (day: number) =>
    screen.getByRole<HTMLInputElement>('checkbox', {
      name: dayName(day, 'en'),
    }).checked;
  const timeValue = () =>
    screen.getByLabelText<HTMLInputElement>(
      'settings.options.agentScheduledTasks.time'
    ).value;
  const openAdd = (starters?: boolean) => {
    const onChange = jest.fn();
    render(
      <AgentScheduledTasks tasks={[]} starters={starters} onChange={onChange} />
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.schedule',
      })
    );
    return onChange;
  };

  it('offers the three starters in the add form while the prompt is empty', () => {
    openAdd();

    for (const name of ['endOfDay', 'weekly', 'recap']) {
      expect(starter(name)).not.toBeNull();
    }
  });

  it('fills the prompt, the days and the time from End-of-day wrap, and saves nothing', () => {
    const onChange = openAdd();

    fireEvent.click(starter('endOfDay')!);

    expect(prompt()).toHaveValue(
      'settings.options.agentScheduledTasks.starters.endOfDayPrompt'
    );
    expect([1, 2, 3, 4, 5].every(isChecked)).toBe(true);
    expect([0, 6].some(isChecked)).toBe(false);
    expect(timeValue()).toBe('17:00');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(prompt()!, { target: { value: 'my own text' } });
    expect(prompt()).toHaveValue('my own text');
  });

  it('sets only Friday for Weekly highlights, and every day for Recap of chosen rooms', () => {
    openAdd();

    fireEvent.click(starter('weekly')!);
    expect(prompt()).toHaveValue(
      'settings.options.agentScheduledTasks.starters.weeklyPrompt'
    );
    expect([0, 1, 2, 3, 4, 6].some(isChecked)).toBe(false);
    expect(isChecked(5)).toBe(true);
    expect(timeValue()).toBe('16:00');
  });

  it('sets every day and 09:00 for Recap of chosen rooms', () => {
    openAdd();

    fireEvent.click(starter('recap')!);

    expect(prompt()).toHaveValue(
      'settings.options.agentScheduledTasks.starters.recapPrompt'
    );
    expect([0, 1, 2, 3, 4, 5, 6].every(isChecked)).toBe(true);
    expect(timeValue()).toBe('09:00');
  });

  it('saves the starter values when the user clicks Add after it', () => {
    const onChange = openAdd();

    fireEvent.click(starter('endOfDay')!);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.add',
      })
    );

    expect(onChange).toHaveBeenCalledWith([
      expect.objectContaining({
        prompt: 'settings.options.agentScheduledTasks.starters.endOfDayPrompt',
        days: [1, 2, 3, 4, 5],
        time: '17:00',
      }),
    ]);
  });

  it('hides the starters once the prompt has text, and shows them when it is empty again', () => {
    openAdd();

    fireEvent.change(prompt()!, { target: { value: 'my own text' } });
    expect(starter('endOfDay')).toBeNull();
    fireEvent.change(prompt()!, { target: { value: '' } });
    expect(starter('endOfDay')).not.toBeNull();
  });

  it('offers no starters in the Edit form', () => {
    render(
      <AgentScheduledTasks
        tasks={[task({ prompt: '/brief' })]}
        onChange={jest.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.edit',
      })
    );

    expect(prompt()).toHaveValue('/brief');
    expect(starter('endOfDay')).toBeNull();
  });

  it('selects the room names to fill in, so that the next key replaces them', () => {
    const recapKey =
      'settings.options.agentScheduledTasks.starters.recapPrompt';
    mockTexts[recapKey] = 'Recap these rooms: [room names here]. Only read.';
    openAdd();

    fireEvent.click(starter('recap')!);
    delete mockTexts[recapKey];

    const input = prompt() as HTMLInputElement;
    expect(input).toHaveFocus();
    expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe(
      '[room names here]'
    );
  });

  it('shows one line under each starter that says what it does and when it runs', () => {
    openAdd();

    expect(
      screen.getByText(
        'settings.options.agentScheduledTasks.starters.endOfDayHint {"time":"17:00"}'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'settings.options.agentScheduledTasks.starters.weeklyHint {"time":"16:00"}'
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'settings.options.agentScheduledTasks.starters.recapHint {"time":"09:00"}'
      )
    ).toBeInTheDocument();
  });

  it('uses a multi-line prompt field in the add form', () => {
    openAdd();
    expect(prompt()!.tagName).toBe('TEXTAREA');
  });

  it('shows a starter prompt in full, as wide as the form, with whole words', () => {
    // The styles of Fuselage set the width and the line breaks that the form changes.
    const style = document.createElement('style');
    style.textContent = readFileSync(
      require.resolve('@rocket.chat/fuselage/dist/fuselage.css'),
      'utf8'
    );
    document.head.append(style);
    openAdd();
    fireEvent.change(prompt()!, {
      target: { value: 'some words '.repeat(20) },
    });

    const field = prompt()!;
    expect(field.offsetWidth).toBeGreaterThan(
      field.parentElement!.clientWidth * 0.9
    );
    expect(field.scrollHeight).toBeLessThanOrEqual(field.offsetHeight);
    expect(getComputedStyle(field).wordBreak).toBe('normal');
    style.remove();
  });

  it('uses a multi-line prompt field in the edit form', () => {
    render(
      <AgentScheduledTasks
        tasks={[task({ prompt: 'line one\nline two' })]}
        onChange={jest.fn()}
      />
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.edit',
      })
    );

    expect(prompt()!.tagName).toBe('TEXTAREA');
    expect(prompt()).toHaveValue('line one\nline two');
  });

  it('keeps the typed text on Enter and saves nothing', () => {
    const onChange = openAdd();

    fireEvent.change(prompt()!, { target: { value: 'line one' } });
    fireEvent.keyDown(prompt()!, { key: 'Enter' });

    expect(prompt()).toHaveValue('line one');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a one-line prompt field with the switch off', () => {
    openAdd(false);
    expect(prompt()!.tagName).toBe('INPUT');
  });

  describe('room names placeholder', () => {
    const recapKey =
      'settings.options.agentScheduledTasks.starters.recapPrompt';
    const needRooms = 'settings.options.agentScheduledTasks.needRooms';
    const addButton = () =>
      screen.getByRole('button', {
        name: 'settings.options.agentScheduledTasks.add',
      });
    const localeRecap = (locale: string): string =>
      JSON.parse(
        readFileSync(join(__dirname, `../../i18n/${locale}.i18n.json`), 'utf8')
      ).settings.options.agentScheduledTasks.starters.recapPrompt;

    afterEach(() => {
      delete mockTexts[recapKey];
    });

    it.each(['en', 'pt-BR', 'de-DE'])(
      'blocks Add while the %s recap prompt holds the placeholder, and asks for the room names',
      (locale) => {
        const text = localeRecap(locale);
        mockTexts[recapKey] = text;
        const onChange = openAdd();

        fireEvent.click(starter('recap')!);

        expect(addButton()).toBeDisabled();
        expect(screen.getByText(needRooms)).toBeInTheDocument();
        fireEvent.change(prompt()!, {
          target: { value: text.replace(/\[.*?\]/, 'General, random') },
        });
        expect(addButton()).toBeEnabled();
        expect(screen.queryByText(needRooms)).toBeNull();
        fireEvent.click(addButton());
        expect(onChange).toHaveBeenCalledWith([
          expect.objectContaining({
            prompt: expect.stringContaining('General'),
          }),
        ]);
      }
    );

    it('blocks Save in the edit form while the prompt holds the placeholder', () => {
      const text = localeRecap('en');
      mockTexts[recapKey] = text;
      render(
        <AgentScheduledTasks
          tasks={[task({ prompt: text })]}
          onChange={jest.fn()}
        />
      );
      fireEvent.click(
        screen.getByRole('button', {
          name: 'settings.options.agentScheduledTasks.edit',
        })
      );

      expect(
        screen.getByRole('button', {
          name: 'settings.options.agentScheduledTasks.save',
        })
      ).toBeDisabled();
      expect(screen.getByText(needRooms)).toBeInTheDocument();
    });

    it('does not block Add with the switch off', () => {
      mockTexts[recapKey] = localeRecap('en');
      openAdd(false);

      fireEvent.change(prompt()!, {
        target: { value: 'Recap [room names here]' },
      });

      expect(addButton()).toBeEnabled();
      expect(screen.queryByText(needRooms)).toBeNull();
    });
  });

  it('shows the old form with no starters when the switch is off', () => {
    openAdd(false);

    for (const name of ['endOfDay', 'weekly', 'recap']) {
      expect(starter(name)).toBeNull();
    }
    expect(prompt()).toHaveValue('');
    expect(isChecked(1)).toBe(true);
    expect(isChecked(0)).toBe(false);
    expect(timeValue()).toBe('09:00');
  });

  it.each(['en', 'pt-BR', 'de-DE'])(
    'keeps the room names placeholder in the %s recap prompt, and each starter hint',
    (locale) => {
      const strings = JSON.parse(
        readFileSync(join(__dirname, `../../i18n/${locale}.i18n.json`), 'utf8')
      ).settings.options.agentScheduledTasks.starters;

      expect(strings.recapPrompt).toMatch(/\[[^\]]+\]/);
      for (const name of ['endOfDay', 'weekly', 'recap']) {
        expect(strings[`${name}Hint`]).toMatch(/\{\{time\}\}/);
      }
    }
  );

  it('asks for a section for each room and a link in the English recap prompt', () => {
    const english = JSON.parse(
      readFileSync(join(__dirname, '../../i18n/en.i18n.json'), 'utf8')
    );
    const recap: string =
      english.settings.options.agentScheduledTasks.starters.recapPrompt;

    expect(recap).toMatch(/section for each room/);
    expect(recap).toMatch(/links? to/);
  });
});

describe('taskName', () => {
  it('takes the first line and cuts a long one', () => {
    expect(taskName('  /brief\nmore')).toBe('/brief');
    expect(taskName('x'.repeat(70))).toBe(`${'x'.repeat(60)}…`);
  });
});
