import {
  Box,
  Button,
  CheckBox,
  IconButton,
  InputBox,
  TextInput,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentScheduledTask } from '../../agent/common';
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
 * When a task starts next, by the same rule as the main process: on one of its days, at its
 * time, after the moment it was added or resumed. None while it is paused.
 */
export const nextRun = (
  { days, time, paused, since }: AgentScheduledTask,
  now: Date
) => {
  const [hours, minutes] = time.split(':').map(Number);
  if (paused || !Number.isInteger(hours) || !Number.isInteger(minutes))
    return undefined;
  // shortcut: a time that passed today while the app was closed starts at the next check, not on the date shown.
  for (let offset = 0; offset <= 7; offset++) {
    const start = new Date(now);
    start.setDate(now.getDate() + offset);
    start.setHours(hours, minutes, 0, 0);
    if (days.includes(start.getDay()) && start > now && start.getTime() > since)
      return start;
  }
  return undefined;
};

/** The user's scheduled tasks, each with Run now, Pause and Delete, and a form that adds one. */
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
  const dayList = (list: number[]) =>
    WEEK.filter((day) => list.includes(day))
      .map((day) => dayName(day, i18n.language))
      .join(', ');
  const nextRunAt = (task: AgentScheduledTask) => {
    const start = nextRun(task, new Date());
    return (
      start &&
      new Intl.DateTimeFormat(i18n.language, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(start)
    );
  };
  const update = (id: string, changes: Partial<AgentScheduledTask>) =>
    onChange(
      tasks.map((task) => (task.id === id ? { ...task, ...changes } : task))
    );
  const canAdd = !!prompt.trim() && !!time && days.length > 0;

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={16}
      width='full'
      marginBlockStart={8}
    >
      {tasks.map((task) => (
        <Box key={task.id} display='flex' alignItems='center' gap={8}>
          <Box display='flex' flexDirection='column' flexGrow={1} minWidth={0}>
            <Box
              fontScale='p2m'
              color={task.paused ? 'hint' : 'default'}
              title={task.prompt}
              withTruncatedText
            >
              {task.prompt}
            </Box>
            <Box fontScale='c1' color='hint' withTruncatedText>
              {task.paused
                ? t(`${key}.paused`)
                : t(`${key}.when`, {
                    days: dayList(task.days),
                    time: task.time,
                  })}
            </Box>
            {nextRunAt(task) && (
              <Box fontScale='c1' color='hint' withTruncatedText>
                {t(`${key}.next`, { when: nextRunAt(task) })}
              </Box>
            )}
          </Box>
          <Button
            size='small'
            variant='secondary'
            onClick={() =>
              invoke('agent/run-scheduled-task', task.id).catch(() => undefined)
            }
          >
            {t(`${key}.runNow`)}
          </Button>
          <IconButton
            icon={task.paused ? 'play' : 'pause'}
            size='small'
            title={t(task.paused ? `${key}.resume` : `${key}.pause`)}
            aria-label={t(task.paused ? `${key}.resume` : `${key}.pause`)}
            onClick={() =>
              update(
                task.id,
                // A resumed task waits a day when its time already passed.
                task.paused
                  ? { paused: false, since: Date.now() }
                  : { paused: true }
              )
            }
          />
          <IconButton
            icon='trash'
            size='small'
            title={t(`${key}.delete`)}
            aria-label={t(`${key}.delete`)}
            onClick={() => onChange(tasks.filter(({ id }) => id !== task.id))}
          />
        </Box>
      ))}
      <Box display='flex' flexDirection='column' gap={8}>
        <Box display='flex'>
          <TextInput
            aria-label={t(`${key}.prompt`)}
            value={prompt}
            placeholder={t(`${key}.promptPlaceholder`)}
            onChange={({
              currentTarget: { value },
            }: ChangeEvent<HTMLInputElement>) => setPrompt(value)}
          />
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
            onClick={() => {
              onChange([
                ...tasks,
                {
                  id: crypto.randomUUID(),
                  prompt: prompt.trim(),
                  days,
                  time,
                  since: Date.now(),
                },
              ]);
              setPrompt('');
            }}
          >
            {t(`${key}.add`)}
          </Button>
        </Box>
      </Box>
    </Box>
  );
};
