import {
  Box,
  Button,
  CheckBox,
  Field,
  FieldLabel,
  FieldRow,
  Select,
  TextAreaInput,
  TextInput,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';

import type { AgentScheduledTask } from '../../agent/common';
import { TASK_REPEAT_HOURS } from '../../agent/common';
import { AgentTimeField } from './AgentTimeField';

const key = 'settings.options.agentScheduledTasks';

// Monday first; the numbers are what `Date.getDay` gives.
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
const WEEKDAYS = [1, 2, 3, 4, 5];

// A starter fills the prompt, the days and the time in the add form; the user can still change them.
const STARTERS: { id: string; days: number[]; time: string }[] = [
  { id: 'endOfDay', days: WEEKDAYS, time: '17:00' },
  { id: 'weekly', days: [5], time: '16:00' },
  { id: 'recap', days: WEEK, time: '09:00' },
];

/** The short name of a day in the app language; 2026-12-13 is a Sunday. */
export const dayName = (day: number, language: string) =>
  new Intl.DateTimeFormat(language, { weekday: 'short' }).format(
    new Date(2026, 11, 13 + day)
  );

/** The fields of a task that the user fills in. */
export type AgentScheduledTaskValues = Pick<
  AgentScheduledTask,
  'prompt' | 'days' | 'time' | 'onlyUrgent' | 'everyHours' | 'workspaceUrl'
>;

/** The form that adds a scheduled task, or changes `task` when it is given. */
export const AgentScheduledTaskForm = ({
  task,
  workspaces = [],
  starters = false,
  onSave,
  onCancel,
}: {
  task?: AgentScheduledTask;
  /** The workspaces to choose from, as URL and name; fewer than two show no choice. */
  workspaces?: [url: string, name: string][];
  /** Offers the starters while the prompt is empty; only the add form offers them. */
  starters?: boolean;
  onSave: (values: AgentScheduledTaskValues) => void;
  onCancel: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const [prompt, setPrompt] = useState(task?.prompt ?? '');
  const [time, setTime] = useState(task?.time ?? '09:00');
  const [days, setDays] = useState(task?.days ?? WEEKDAYS);
  const [onlyUrgent, setOnlyUrgent] = useState(!!task?.onlyUrgent);
  const [everyHours, setEveryHours] = useState(task?.everyHours ?? 0);
  const [chosenUrl, setChosenUrl] = useState(task?.workspaceUrl);
  const workspaceUrl = chosenUrl ?? workspaces[0]?.[0];
  const canChooseWorkspace = workspaces.length > 1;
  const inputRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const roomsId = useId();
  const repeatId = useId();
  const workspaceId = useId();
  // The bracket of the recap starter, in the app language, where the room names go.
  const roomsBlank = starters
    ? /\[.*?\]/.exec(t(`${key}.starters.recapPrompt`))?.[0]
    : undefined;
  const needsRooms = !!roomsBlank && prompt.includes(roomsBlank);
  const canSave = !!prompt.trim() && !!time && days.length > 0 && !needsRooms;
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
      {starters && !task && !prompt.trim() && (
        <Box display='flex' flexDirection='column' gap={12}>
          <Box fontScale='c1' color='hint'>
            {t(`${key}.starters.title`)}
          </Box>
          {STARTERS.map(({ id, days: startDays, time: startTime }) => (
            <Box
              key={id}
              display='flex'
              alignItems='center'
              flexWrap='wrap'
              // A hint that wraps stays closer to its own button than to the next one.
              style={{ gap: '4px 8px' }}
            >
              <Button
                size='small'
                variant='secondary'
                onClick={() => {
                  const text = t(`${key}.starters.${id}Prompt`);
                  flushSync(() => {
                    setPrompt(text);
                    setDays(startDays);
                    setTime(startTime);
                  });
                  // The part in brackets is the user's to fill in, and can be out of sight.
                  const blank = /\[.*?\]/.exec(text);
                  const field = areaRef.current ?? inputRef.current;
                  field?.focus();
                  if (blank) {
                    field?.setSelectionRange(
                      blank.index,
                      blank.index + blank[0].length
                    );
                  }
                }}
              >
                {t(`${key}.starters.${id}`)}
              </Button>
              <Box fontScale='c1' color='hint'>
                {t(`${key}.starters.${id}Hint`, { time: startTime })}
              </Box>
            </Box>
          ))}
        </Box>
      )}
      {starters ? (
        <>
          <TextAreaInput
            ref={areaRef}
            autoFocus
            rows={3}
            style={{
              // Its content also sets the width of the field.
              fieldSizing: 'content',
              width: '100%',
              maxHeight: '12rem',
              // Fuselage breaks a line inside a word.
              wordBreak: 'normal',
              overflowWrap: 'anywhere',
            }}
            aria-label={t(`${key}.prompt`)}
            value={prompt}
            placeholder={t(`${key}.promptPlaceholder`)}
            onChange={({
              currentTarget: { value },
            }: ChangeEvent<HTMLTextAreaElement>) => setPrompt(value)}
          />
          {needsRooms && (
            <Box id={roomsId} fontScale='c1' color='hint'>
              {t(`${key}.needRooms`)}
            </Box>
          )}
        </>
      ) : (
        <Box display='flex'>
          <TextInput
            ref={inputRef}
            autoFocus
            aria-label={t(`${key}.prompt`)}
            value={prompt}
            placeholder={t(`${key}.promptPlaceholder`)}
            onChange={({
              currentTarget: { value },
            }: ChangeEvent<HTMLInputElement>) => setPrompt(value)}
          />
        </Box>
      )}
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
      {canChooseWorkspace && (
        <Field>
          <FieldLabel htmlFor={workspaceId}>{t(`${key}.workspace`)}</FieldLabel>
          <FieldRow>
            <Select
              id={workspaceId}
              aria-label={t(`${key}.workspace`)}
              options={workspaces}
              value={workspaceUrl}
              onChange={(value) => setChosenUrl(String(value))}
            />
          </FieldRow>
        </Field>
      )}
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
          aria-describedby={
            [needsRooms && roomsId, hint && hintId].filter(Boolean).join(' ') ||
            undefined
          }
          onClick={() =>
            onSave({
              prompt: prompt.trim(),
              days,
              time,
              ...(onlyUrgent && { onlyUrgent }),
              ...(everyHours > 0 && { everyHours }),
              ...(canChooseWorkspace && { workspaceUrl }),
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
