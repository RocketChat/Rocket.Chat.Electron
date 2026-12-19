import {
  Box,
  Button,
  CheckBox,
  InputBox,
  Select,
  TextInput,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentScheduledTask,
  AgentScheduledTaskRun,
} from '../../agent/common';
import { TASK_REPEAT_HOURS, taskSlots } from '../../agent/common';
import { invoke } from '../../ipc/renderer';

const key = 'settings.options.agentScheduledTasks';

// Monday first; the numbers are what `Date.getDay` gives.
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];

/** The short name of a day in the app language; 2026-12-13 is a Sunday. */
const dayName = (day: number, language: string) =>
  new Intl.DateTimeFormat(language, { weekday: 'short' }).format(
    new Date(2026, 11, 13 + day)
  );

/**
 * When a task starts next, by the same rule as the main process: on one of its days, at one of
 * its start times, after the moment it was added or resumed. None while it is paused.
 */
export const nextRun = (task: AgentScheduledTask, now: Date) => {
  if (task.paused) return undefined;
  // shortcut: a time that passed today while the app was closed starts at the next check, not on the date shown.
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(now);
    day.setDate(now.getDate() + offset);
    const start = task.days.includes(day.getDay())
      ? taskSlots(task, day).find(
          (slot) => slot > now && slot.getTime() > task.since
        )
      : undefined;
    if (start) return start;
  }
  return undefined;
};

const NAME_LENGTH = 60;
const RUNS_REFRESH_MS = 5000;

/** A short name for a task: the first line of its prompt, cut to one row. */
export const taskName = (prompt: string) => {
  const line = prompt.trim().split('\n')[0];
  return line.length > NAME_LENGTH
    ? `${line.slice(0, NAME_LENGTH).trimEnd()}…`
    : line;
};

/** The user's scheduled tasks, each with its last run, Run now, Pause and Delete, and a button that opens a form to add one. */
export const AgentScheduledTasks = ({
  tasks,
  onChange,
}: {
  tasks: AgentScheduledTask[];
  onChange: (tasks: AgentScheduledTask[]) => void;
}) => {
  const { t, i18n } = useTranslation();
  const [prompt, setPrompt] = useState('');
  const [time, setTime] = useState('09:00');
  const [days, setDays] = useState(WEEKDAYS);
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [everyHours, setEveryHours] = useState(0);
  const [runs, setRuns] = useState<Record<string, AgentScheduledTaskRun>>({});
  const [shownId, setShownId] = useState<string | null>(null);
  // The form stays closed so that the list reads first.
  const [isFormOpen, setFormOpen] = useState(false);
  const addHintId = useId();
  // A run that starts or ends while the settings are open shows without a reload.
  useEffect(() => {
    const load = () =>
      invoke('agent/scheduled-task-runs')
        .then(setRuns)
        .catch(() => undefined);
    load();
    const timer = setInterval(load, RUNS_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);
  const formatWhen = (at: Date | number) =>
    new Intl.DateTimeFormat(i18n.language, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(at);
  const dayList = (list: number[]) =>
    WEEK.filter((day) => list.includes(day))
      .map((day) => dayName(day, i18n.language))
      .join(', ');
  const nextRunAt = (task: AgentScheduledTask) => {
    const start = nextRun(task, new Date());
    return start && formatWhen(start);
  };
  const update = (id: string, changes: Partial<AgentScheduledTask>) =>
    onChange(
      tasks.map((task) => (task.id === id ? { ...task, ...changes } : task))
    );
  const canAdd = !!prompt.trim() && !!time && days.length > 0;
  const addHint =
    (!prompt.trim() && t(`${key}.needPrompt`)) ||
    (days.length === 0 && t(`${key}.needDay`)) ||
    undefined;

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={16}
      width='full'
      marginBlockStart={8}
    >
      {tasks.length === 0 && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.empty`)}
        </Box>
      )}
      {tasks.map((task) => {
        const name = taskName(task.prompt);
        const hasMore = name !== task.prompt.trim();
        const isShown = shownId === task.id;
        const run = runs[task.id];
        return (
          <Box
            key={task.id}
            display='flex'
            flexDirection='column'
            gap={4}
            data-task-id={task.id}
          >
            <Box
              fontScale='p2m'
              color={task.paused ? 'hint' : 'default'}
              withTruncatedText
            >
              {name}
            </Box>
            {isShown && (
              <Box
                fontScale='p2'
                color='default'
                style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
              >
                {task.prompt}
              </Box>
            )}
            <Box fontScale='c1' color='hint' withTruncatedText>
              {task.paused
                ? t(`${key}.paused`)
                : t(task.everyHours ? `${key}.whenEvery` : `${key}.when`, {
                    days: dayList(task.days),
                    time: task.time,
                    count: task.everyHours,
                  })}
            </Box>
            <Box
              is='label'
              display='flex'
              alignItems='center'
              gap={4}
              fontScale='c1'
              color='hint'
            >
              <CheckBox
                checked={!!task.onlyUrgent}
                onChange={() =>
                  update(task.id, { onlyUrgent: !task.onlyUrgent || undefined })
                }
              />
              {t(`${key}.checkIn`)}
            </Box>
            {nextRunAt(task) && (
              <Box fontScale='c1' color='hint' withTruncatedText>
                {t(`${key}.next`, { when: nextRunAt(task) })}
              </Box>
            )}
            {run && (
              <Box
                fontScale='c1'
                color={run.result === 'failed' ? 'danger' : 'hint'}
                withTruncatedText
              >
                {t(`${key}.lastRun`, {
                  when: formatWhen(run.at),
                  result: t(`${key}.result.${run.result}`),
                })}
              </Box>
            )}
            <Box display='flex' flexWrap='wrap' gap={8} marginBlockStart={4}>
              <Button
                size='small'
                variant='secondary'
                onClick={() =>
                  invoke('agent/run-scheduled-task', task.id)
                    .then(() => invoke('agent/scheduled-task-runs'))
                    .then(setRuns)
                    .catch(() => undefined)
                }
              >
                {t(`${key}.runNow`)}
              </Button>
              <Button
                size='small'
                variant='secondary'
                onClick={() =>
                  update(
                    task.id,
                    // A resumed task waits a day when its time already passed.
                    task.paused
                      ? { paused: false, since: Date.now() }
                      : { paused: true }
                  )
                }
              >
                {t(task.paused ? `${key}.resume` : `${key}.pause`)}
              </Button>
              <Button
                size='small'
                variant='secondary-danger'
                onClick={() =>
                  onChange(tasks.filter(({ id }) => id !== task.id))
                }
              >
                {t(`${key}.delete`)}
              </Button>
              {run && (
                <Button
                  size='small'
                  variant='secondary'
                  onClick={() =>
                    invoke('agent/open-conversation', run.conversationId).catch(
                      () => undefined
                    )
                  }
                >
                  {t(`${key}.openConversation`)}
                </Button>
              )}
              {hasMore && (
                <Button
                  size='small'
                  variant='secondary'
                  aria-expanded={isShown}
                  onClick={() => setShownId(isShown ? null : task.id)}
                >
                  {t(
                    isShown
                      ? `${key}.hideInstructions`
                      : `${key}.showInstructions`
                  )}
                </Button>
              )}
            </Box>
          </Box>
        );
      })}
      {!isFormOpen && (
        <Box display='flex'>
          <Button
            size='small'
            variant='secondary'
            onClick={() => setFormOpen(true)}
          >
            {t(`${key}.schedule`)}
          </Button>
        </Box>
      )}
      {isFormOpen && (
        <Box
          role='group'
          aria-label={t(`${key}.schedule`)}
          display='flex'
          flexDirection='column'
          gap={8}
          padding={12}
          borderRadius='medium'
          borderWidth='default'
          borderColor='light'
        >
          <Box display='flex'>
            <TextInput
              autoFocus
              aria-label={t(`${key}.prompt`)}
              value={prompt}
              placeholder={t(`${key}.promptPlaceholder`)}
              onChange={({
                currentTarget: { value },
              }: ChangeEvent<HTMLInputElement>) => setPrompt(value)}
            />
          </Box>
          <Box
            is='label'
            display='flex'
            alignItems='center'
            gap={4}
            fontScale='c1'
          >
            <CheckBox
              checked={onlyUrgent}
              onChange={() => setOnlyUrgent(!onlyUrgent)}
            />
            {t(`${key}.onlyUrgent`)}
          </Box>
          <Box display='flex' alignItems='center' gap={12} flexWrap='wrap'>
            <Box width={160} flexShrink={0}>
              <InputBox
                type='time'
                aria-label={t(`${key}.time`)}
                value={time}
                onChange={({
                  currentTarget: { value },
                }: ChangeEvent<HTMLInputElement>) => setTime(value)}
              />
            </Box>
            <Box width={160} flexShrink={0}>
              <Select
                aria-label={t(`${key}.repeat`)}
                options={[
                  ['0', t(`${key}.onceADay`)],
                  ...TASK_REPEAT_HOURS.map((hours): [string, string] => [
                    String(hours),
                    t(`${key}.everyHours`, { count: hours }),
                  ]),
                ]}
                value={String(everyHours)}
                onChange={(value) => setEveryHours(Number(value))}
              />
            </Box>
            {WEEK.map((day) => (
              <Box
                key={day}
                is='label'
                display='flex'
                alignItems='center'
                gap={4}
                fontScale='c1'
              >
                <CheckBox
                  checked={days.includes(day)}
                  onChange={() =>
                    setDays(
                      days.includes(day)
                        ? days.filter((other) => other !== day)
                        : [...days, day]
                    )
                  }
                />
                {dayName(day, i18n.language)}
              </Box>
            ))}
            <Button
              size='small'
              variant='primary'
              disabled={!canAdd}
              aria-describedby={addHint ? addHintId : undefined}
              onClick={() => {
                onChange([
                  ...tasks,
                  {
                    id: crypto.randomUUID(),
                    prompt: prompt.trim(),
                    days,
                    time,
                    since: Date.now(),
                    ...(onlyUrgent && { onlyUrgent }),
                    ...(everyHours > 0 && { everyHours }),
                  },
                ]);
                setPrompt('');
                setOnlyUrgent(false);
                setEveryHours(0);
                setFormOpen(false);
              }}
            >
              {t(`${key}.add`)}
            </Button>
            <Button
              size='small'
              variant='secondary'
              onClick={() => {
                setPrompt('');
                setOnlyUrgent(false);
                setEveryHours(0);
                setFormOpen(false);
              }}
            >
              {t(`${key}.cancel`)}
            </Button>
          </Box>
          {addHint && (
            <Box id={addHintId} fontScale='c1' color='hint'>
              {addHint}
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};
