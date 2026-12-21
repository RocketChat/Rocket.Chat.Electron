import { Box } from '@rocket.chat/fuselage';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentQuietHours, AgentSettings } from '../../agent/common';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';
import { clockTime } from '../../ui/utils/chatListTime';
import { AgentTimeField } from './AgentTimeField';

const OFF: AgentQuietHours = { enabled: false, start: '22:00', end: '07:00' };

/** Today at a time of day like 22:00, as the user's language writes it. */
const readable = (time: string, language: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return clockTime(new Date().setHours(hours, minutes), language);
};

/** Pause all and the quiet hours of the runs that nobody starts. */
export const AgentUnattendedLimits = ({
  pauseUnattended = false,
  quietHours = OFF,
  onChange,
}: Pick<AgentSettings, 'pauseUnattended' | 'quietHours'> & {
  onChange: (changes: Partial<AgentSettings>) => void;
}) => {
  const { t, i18n } = useTranslation();
  const pauseId = useId();
  const quietId = useId();
  const changeQuiet = (changes: Partial<AgentQuietHours>) =>
    onChange({ quietHours: { ...quietHours, ...changes } });

  const { start, end } = quietHours;

  return (
    <Box
      role='group'
      aria-label={t('settings.options.agentUnattendedLimits.title')}
      marginBlockStart={12}
      paddingInlineStart={16}
      borderInlineStartWidth='medium'
      borderInlineStartStyle='solid'
      borderInlineStartColor='extra-light'
    >
      <ToggleField
        id={pauseId}
        label={t('settings.options.agentUnattendedLimits.pauseAll')}
        description={t(
          'settings.options.agentUnattendedLimits.pauseAllDescription'
        )}
        checked={pauseUnattended}
        onChange={(event) =>
          onChange({ pauseUnattended: event.currentTarget.checked })
        }
      />
      <ToggleField
        id={quietId}
        label={t('settings.options.agentUnattendedLimits.quietHours')}
        description={t(
          'settings.options.agentUnattendedLimits.quietHoursDescription'
        )}
        checked={quietHours.enabled}
        onChange={(event) =>
          changeQuiet({ enabled: event.currentTarget.checked })
        }
        hint={
          quietHours.enabled &&
          pauseUnattended &&
          t('settings.options.agentUnattendedLimits.paused')
        }
      >
        {quietHours.enabled && (
          <>
            {start !== end && (
              <Box fontScale='p2m' color={pauseUnattended ? 'hint' : 'default'}>
                {t(
                  start < end
                    ? 'settings.options.agentUnattendedLimits.range'
                    : 'settings.options.agentUnattendedLimits.rangeNextDay',
                  {
                    start: readable(start, i18n.language),
                    end: readable(end, i18n.language),
                  }
                )}
              </Box>
            )}
            <Box display='flex' gap={16}>
              <Box width={160} flexShrink={0}>
                <AgentTimeField
                  label={t('settings.options.agentUnattendedLimits.from')}
                  value={start}
                  disabled={pauseUnattended}
                  onChange={(start) => changeQuiet({ start })}
                />
              </Box>
              <Box width={160} flexShrink={0}>
                <AgentTimeField
                  label={t('settings.options.agentUnattendedLimits.until')}
                  value={end}
                  disabled={pauseUnattended}
                  onChange={(end) => changeQuiet({ end })}
                />
              </Box>
            </Box>
          </>
        )}
      </ToggleField>
    </Box>
  );
};
