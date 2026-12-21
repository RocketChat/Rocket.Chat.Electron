import { Box, Button, ButtonGroup, InputBox } from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { scheduledTime } from './scheduledTime';
import { Hour12Context } from './useAccountUser';

const AN_HOUR_MS = 3_600_000;

/** The time as a `datetime-local` field takes it: local time, to the minute. */
const fieldTimeOf = (ms: number) =>
  new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);

const tomorrow = () => {
  const date = new Date(Date.now());
  return date.setDate(date.getDate() + 1);
};

/** Asks when a message goes out, or the new time of one that waits; only a time in the future is taken. */
export const SendLaterPicker = ({
  current,
  disabled,
  onSchedule,
  onClose,
}: {
  /** The time of a message that is already scheduled. */
  current?: number;
  disabled?: boolean;
  onSchedule: (sendAt: number) => void;
  onClose: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const hour12 = useContext(Hour12Context);
  const [time, setTime] = useState(() =>
    fieldTimeOf(current ?? Date.now() + AN_HOUR_MS)
  );
  const [isPast, setIsPast] = useState(false);

  const choose = (value: string) => {
    setTime(value);
    setIsPast(false);
  };

  const schedule = () => {
    const sendAt = new Date(time).getTime();
    if (sendAt > Date.now()) onSchedule(sendAt);
    else setIsPast(true);
  };

  return (
    <Box display='flex' flexDirection='column' gap={6}>
      {/* In a row the field takes the full width of the card, so the time shows. The scheme gives the calendar icon the color of the theme. */}
      <Box display='flex' style={{ colorScheme: 'light dark' }}>
        <InputBox
          type='datetime-local'
          small
          autoFocus
          aria-label={t('agent.proposal.sendAt')}
          value={time}
          min={fieldTimeOf(Date.now())}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            choose(event.currentTarget.value)
          }
        />
      </Box>
      {/* The field follows the system's format, so the time also shows as the card and the list write it. */}
      {time && (
        <Box fontScale='c1' color='hint'>
          {scheduledTime(new Date(time).getTime(), i18n.language, hour12)}
        </Box>
      )}
      {isPast && (
        <Box fontScale='c1' color='danger' role='alert'>
          {t('agent.proposal.pastTime')}
        </Box>
      )}
      <ButtonGroup wrap>
        <Button
          size='small'
          onClick={() => choose(fieldTimeOf(Date.now() + AN_HOUR_MS))}
        >
          {t('agent.proposal.inAnHour')}
        </Button>
        <Button size='small' onClick={() => choose(fieldTimeOf(tomorrow()))}>
          {t('agent.proposal.tomorrow')}
        </Button>
      </ButtonGroup>
      <ButtonGroup wrap>
        <Button
          size='small'
          variant='primary'
          disabled={disabled || !time}
          onClick={schedule}
        >
          {current === undefined
            ? t('agent.proposal.schedule')
            : t('agent.proposal.saveTime')}
        </Button>
        <Button size='small' variant='secondary' onClick={onClose}>
          {current === undefined
            ? t('agent.proposal.cancel')
            : t('agent.proposal.leaveTime')}
        </Button>
      </ButtonGroup>
    </Box>
  );
};
