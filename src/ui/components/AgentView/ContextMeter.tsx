import { Box, ProgressBar } from '@rocket.chat/fuselage';
import { useTranslation } from 'react-i18next';

type ContextMeterProps = {
  used: number;
  size: number;
};

/** How much of the model's context the conversation's session holds, from the agent's last usage report. */
export const ContextMeter = ({ used, size }: ContextMeterProps) => {
  const { t, i18n } = useTranslation();
  const share = Math.min(1, Math.max(0, used / size));
  const number = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
  }).format(share);
  const summary = t('agent.contextMeter', {
    percent,
    used: number.format(used),
    size: number.format(size),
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
    >
      <Box width='x24'>
        <ProgressBar percentage={share * 100} aria-hidden />
      </Box>
      <Box is='span' fontScale='c2' color='hint' aria-hidden>
        {percent}
      </Box>
    </Box>
  );
};
