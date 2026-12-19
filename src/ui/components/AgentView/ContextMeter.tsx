import { Box, ProgressBar } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

/** From this shown percent on, the meter warns that the conversation is near the end of the context. */
const WARNING_PERCENT = 80;

type ContextMeterProps = {
  used: number;
  size: number;
  /** Shows only the percent, so that a narrow header keeps room for the title. */
  isCompact?: boolean;
};

/** How much of the model's context the conversation's session holds, from the agent's last usage report. */
export const ContextMeter = ({
  used,
  size,
  isCompact = false,
}: ContextMeterProps) => {
  const { t, i18n } = useTranslation();
  const share = Math.min(1, Math.max(0, used / size));
  // The shown percent is rounded, so the warning follows it: 79.5% shows as 80% and warns.
  const isWarning = Math.round(share * 100) >= WARNING_PERCENT;
  const tokens = new Intl.NumberFormat(i18n.language, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const percent = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
  }).format(share);
  const summary = t('agent.contextMeter', {
    percent,
    used: tokens.format(used),
    size: tokens.format(size),
  });
  return (
    <Box
      display='flex'
      alignItems='center'
      flexShrink={0}
      gap={4}
      title={summary}
      aria-label={summary}
      role='img'
      data-qa='agent-context-meter'
      data-warning={isWarning || undefined}
    >
      {!isCompact && (
        <Box width='x24'>
          <ProgressBar
            percentage={share * 100}
            variant={isWarning ? 'warning' : 'info'}
            aria-hidden
          />
        </Box>
      )}
      <Box
        is='span'
        fontScale='c2'
        color={isWarning ? 'status-font-on-warning' : 'hint'}
        aria-hidden
      >
        {percent}
      </Box>
    </Box>
  );
};
