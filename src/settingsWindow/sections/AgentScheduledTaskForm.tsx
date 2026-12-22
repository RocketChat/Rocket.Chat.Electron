import {
  Box,
  Button,
  CheckBox,
  Field,
  FieldLabel,
  FieldRow,
  Select,
  TextInput,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentScheduledTask } from '../../agent/common';
import { TASK_REPEAT_HOURS } from '../../agent/common';
import { AgentTimeField } from './AgentTimeField';

const key = 'settings.options.agentScheduledTasks';

// Monday first; the numbers are what `Date.getDay` gives.
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];

/** The short name of a day in the app language; 2026-12-13 is a Sunday. */
export const dayName = (day: number, language: string) =>
  new Intl.DateTimeFormat(language, { weekday: 'short' }).format(
    new Date(2026, 11, 13 + day)
  );

/** The fields of a task that the user fills in. */
export type AgentScheduledTaskValues = Pick<
  AgentScheduledTask,
  'prompt' | 'days' | 'time' | 'onlyUrgent' | 'everyHours'
>;

/** The form that adds a scheduled task, or changes `task` when it is given. */
export const AgentScheduledTaskForm = ({
  task,
  onSave,
  onCancel,
}: {
  task?: AgentScheduledTask;
  onSave: (values: AgentScheduledTaskValues) => void;
  onCancel: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const [prompt, setPrompt] = useState(task?.prompt ?? '');
  const [time, setTime] = useState(task?.time ?? '09:00');
  const [days, setDays] = useState(task?.days ?? WEEKDAYS);
  const [onlyUrgent, setOnlyUrgent] = useState(!!task?.onlyUrgent);
  const [everyHours, setEveryHours] = useState(task?.everyHours ?? 0);
  const hintId = useId();
  const repeatId = useId();
  const canSave = !!prompt.trim() && !!time && days.length > 0;
  const hint =
    (!prompt.trim() && t(`${key}.needPrompt`)) ||
    (days.length === 0 && t(`${key}.needDay`)) ||
    undefined;

  return (
    <Box
      role='group'
      aria-label={t(task ? `${key}.editTask` : `${key}.schedule`)}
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
      <Box is='label' display='flex' alignItems='center' gap={4} fontScale='c1'>
        <CheckBox
          checked={onlyUrgent}
          onChange={() => setOnlyUrgent(!onlyUrgent)}
        />
        {t(`${key}.onlyUrgent`)}
      </Box>
      <Box display='flex' gap={16} flexWrap='wrap'>
        <Box width={160} flexShrink={0}>
          <AgentTimeField
            label={t(`${key}.time`)}
            value={time}
            onChange={setTime}
          />
        </Box>
        <Box width={160} flexShrink={0}>
          <Field>
            <FieldLabel htmlFor={repeatId}>{t(`${key}.repeat`)}</FieldLabel>
            <FieldRow>
              <Select
                id={repeatId}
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
            </FieldRow>
          </Field>
        </Box>
      </Box>
      <Box display='flex' alignItems='center' gap={12} flexWrap='wrap'>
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
      </Box>
      <Box display='flex' gap={8}>
        <Button
          size='small'
          variant='primary'
          disabled={!canSave}
          aria-describedby={hint ? hintId : undefined}
          onClick={() =>
            onSave({
              prompt: prompt.trim(),
              days,
              time,
              ...(onlyUrgent && { onlyUrgent }),
              ...(everyHours > 0 && { everyHours }),
            })
          }
        >
          {t(task ? `${key}.save` : `${key}.add`)}
        </Button>
        <Button size='small' variant='secondary' onClick={onCancel}>
          {t(`${key}.cancel`)}
        </Button>
      </Box>
      {hint && (
        <Box id={hintId} fontScale='c1' color='hint'>
          {hint}
        </Box>
      )}
    </Box>
  );
};
