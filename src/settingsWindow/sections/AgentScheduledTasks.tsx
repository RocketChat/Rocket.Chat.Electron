import { Box, Button, CheckBox } from '@rocket.chat/fuselage';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentScheduledTask,
  AgentScheduledTaskRun,
} from '../../agent/common';
import { taskSlots } from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import type { Server } from '../../servers/common';
import type { AgentScheduledTaskValues } from './AgentScheduledTaskForm';
import {
  AgentScheduledTaskForm,
  WEEK,
  dayName,
} from './AgentScheduledTaskForm';

const key = 'settings.options.agentScheduledTasks';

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

const TIME_FORMAT = { hour: '2-digit', minute: '2-digit' } as const;
const NAME_LENGTH = 60;
const RUNS_REFRESH_MS = 5000;

/** A short name for a task: the first line of its prompt, cut to one row. */
export const taskName = (prompt: string) => {
  const line = prompt.trim().split('\n')[0];
  return line.length > NAME_LENGTH
    ? `${line.slice(0, NAME_LENGTH).trimEnd()}…`
    : line;
};

const isSameSchedule = (
  a: AgentScheduledTaskValues,
  b: AgentScheduledTaskValues
) =>
  a.time === b.time &&
  a.everyHours === b.everyHours &&
  [...a.days].sort().join() === [...b.days].sort().join();

/** The user's scheduled tasks, each with its last run, Run now, Pause, Edit and Delete, and a button that opens a form to add one. */
export const AgentScheduledTasks = ({
  tasks,
  servers,
  starters = true,
  onChange,
}: {
  tasks: AgentScheduledTask[];
  /** The user's workspaces; absent while a task cannot choose one. */
  servers?: Server[];
  /** Whether the add form offers its starters; on when absent. */
  starters?: boolean;
  onChange: (tasks: AgentScheduledTask[]) => void;
}) => {
  const { t, i18n } = useTranslation();
  const [runs, setRuns] = useState<Record<string, AgentScheduledTaskRun>>({});
  const [shownId, setShownId] = useState<string | null>(null);
  // The form stays closed so that the list reads first.
  const [isFormOpen, setFormOpen] = useState(false);
  // The tasks whose rows show the form; each keeps its own unsaved text.
  const [editedIds, setEditedIds] = useState<string[]>([]);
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
      ...TIME_FORMAT,
    }).format(at);
  const formatTime = (task: AgentScheduledTask) => {
    const [start] = taskSlots(task, new Date());
    return start
      ? new Intl.DateTimeFormat(i18n.language, TIME_FORMAT).format(start)
      : task.time;
  };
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
  const connectedUrls = (servers ?? [])
    .filter(({ agentCredentials }) => agentCredentials?.oauth)
    .map(({ url }) => url);
  const workspaceName = (url: string) => {
    const title = servers?.find((server) => server.url === url)?.title || url;
    const isShared = servers?.some(
      (server) => server.url !== url && server.title === title
    );
    return isShared ? `${title} (${url})` : title;
  };
  /** The workspace that a task waits for, because the agent is not connected to it. */
  const missingWorkspace = ({ workspaceUrl }: AgentScheduledTask) =>
    servers && workspaceUrl && !connectedUrls.includes(workspaceUrl)
      ? workspaceUrl
      : undefined;
  const workspaceOptions = (task?: AgentScheduledTask) => {
    const missing = task && missingWorkspace(task);
    return [...connectedUrls, ...(missing ? [missing] : [])].map(
      (url): [string, string] => [url, workspaceName(url)]
    );
  };
  const closeEdit = (id: string) =>
    setEditedIds((ids) => ids.filter((other) => other !== id));

  return (
    <Box
      display='flex'
      flexDirection='column'
      gap={16}
      width='full'
      marginBlockStart={8}
    >
      {tasks.length === 0 && !isFormOpen && (
        <Box fontScale='c1' color='hint'>
          {t(`${key}.empty`)}
        </Box>
      )}
      {tasks.map((task) => {
        const name = taskName(task.prompt);
        const hasMore = name !== task.prompt.trim();
        const isShown = shownId === task.id;
        const run = runs[task.id];
        const missing = missingWorkspace(task);
        if (editedIds.includes(task.id)) {
          return (
            <AgentScheduledTaskForm
              key={task.id}
              task={task}
              workspaces={workspaceOptions(task)}
              onSave={(values) => {
                update(task.id, {
                  // The form leaves out what is off.
                  onlyUrgent: undefined,
                  everyHours: undefined,
                  ...values,
                  // A new schedule counts from now, so a start that already passed does not run.
                  ...(!isSameSchedule(task, values) && { since: Date.now() }),
                });
                closeEdit(task.id);
              }}
              starters={starters}
              onCancel={() => closeEdit(task.id)}
            />
          );
        }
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
                    time: formatTime(task),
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
            {!missing && connectedUrls.length > 1 && (
              <Box fontScale='c1' color='hint' withTruncatedText>
                {t(`${key}.runsIn`, {
                  workspace: workspaceName(
                    task.workspaceUrl ?? connectedUrls[0]
                  ),
                })}
              </Box>
            )}
            {missing && (
              <Box
                fontScale='c1'
                color='danger'
                style={{ overflowWrap: 'anywhere' }}
              >
                {t(`${key}.held`, { workspace: workspaceName(missing) })}
              </Box>
            )}
            {!missing && nextRunAt(task) && (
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
                disabled={!!missing}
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
                variant='secondary'
                onClick={() => setEditedIds([...editedIds, task.id])}
              >
                {t(`${key}.edit`)}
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
        <AgentScheduledTaskForm
          workspaces={workspaceOptions()}
          starters={starters}
          onSave={(values) => {
            onChange([
              ...tasks,
              { id: crypto.randomUUID(), since: Date.now(), ...values },
            ]);
            setFormOpen(false);
          }}
          onCancel={() => setFormOpen(false)}
        />
      )}
    </Box>
  );
};
