import { Box, Button, ButtonGroup, InputBox } from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const AN_HOUR_MS = 3_600_000;

/** The time as a `datetime-local` field takes it: local time, to the minute. */
const fieldTimeOf = (ms: number) =>
  new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);

/** Asks when a message goes out; only a time in the future is taken. */
export const SendLaterPicker = ({
  disabled,
  onSchedule,
  onClose,
}: {
  disabled: boolean;
  onSchedule: (sendAt: number) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const [time, setTime] = useState(() => fieldTimeOf(Date.now() + AN_HOUR_MS));
  const [isPast, setIsPast] = useState(false);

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
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            setTime(event.currentTarget.value);
            setIsPast(false);
          }}
        />
      </Box>
      {isPast && (
        <Box fontScale='c1' color='danger' role='alert'>
          {t('agent.proposal.pastTime')}
        </Box>
      )}
      <ButtonGroup wrap>
        <Button
          size='small'
          variant='primary'
          disabled={disabled || !time}
          onClick={schedule}
        >
          {t('agent.proposal.schedule')}
        </Button>
        <Button size='small' variant='secondary' onClick={onClose}>
          {t('agent.proposal.cancel')}
        </Button>
      </ButtonGroup>
    </Box>
  );
};
