import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { AgentQuietHours, AgentSettings } from '../../agent/common';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';
import { AgentTimeField } from './AgentTimeField';

const OFF: AgentQuietHours = { enabled: false, start: '22:00', end: '07:00' };

/** Pause all and the quiet hours of the runs that nobody starts. */
export const AgentUnattendedLimits = ({
  pauseUnattended = false,
  quietHours = OFF,
  onChange,
}: Pick<AgentSettings, 'pauseUnattended' | 'quietHours'> & {
  onChange: (changes: Partial<AgentSettings>) => void;
}) => {
  const { t } = useTranslation();
  const pauseId = useId();
  const quietId = useId();
  const changeQuiet = (changes: Partial<AgentQuietHours>) =>
    onChange({ quietHours: { ...quietHours, ...changes } });

  return (
    <>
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
      >
        {quietHours.enabled && (
          <>
            <AgentTimeField
              label={t('settings.options.agentUnattendedLimits.from')}
              value={quietHours.start}
              onChange={(start) => changeQuiet({ start })}
            />
            <AgentTimeField
              label={t('settings.options.agentUnattendedLimits.until')}
              value={quietHours.end}
              onChange={(end) => changeQuiet({ end })}
            />
          </>
        )}
      </ToggleField>
    </>
  );
};
