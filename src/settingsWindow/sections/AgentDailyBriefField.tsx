import {
  Field,
  FieldLabel,
  FieldRow,
  InputBox,
  Select,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSelector } from 'react-redux';

import type { AgentDailyBrief } from '../../agent/common';
import type { RootState } from '../../store/rootReducer';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';

const OFF: AgentDailyBrief = { enabled: false, time: '08:30', since: 0 };

/** The switch of the morning brief, with its time and workspace while it is on. */
export const AgentDailyBriefField = ({
  brief = OFF,
  onChange,
  className,
}: {
  /** The spacing that FieldGroup gives to each of its fields. */
  className?: string;
  brief?: AgentDailyBrief;
  onChange: (brief: AgentDailyBrief) => void;
}) => {
  const { t } = useTranslation();
  const toggleId = useId();
  const timeId = useId();
  const workspaceId = useId();
  // The saved time comes back a moment later, which would end what the user still types.
  const [typed, setTyped] = useState<string | null>(null);
  const servers = useSelector(({ servers }: RootState) => servers);
  const connected = servers.filter((server) => server.agentCredentials?.oauth);
  const change = (changes: Partial<AgentDailyBrief>) =>
    onChange({ ...brief, ...changes, since: Date.now() });

  return (
    <ToggleField
      className={className}
      id={toggleId}
      label={t('settings.options.agentDailyBrief.title')}
      description={t('settings.options.agentDailyBrief.description')}
      checked={brief.enabled}
      onChange={(event) => change({ enabled: event.currentTarget.checked })}
    >
      {brief.enabled && (
        <Field>
          <FieldLabel htmlFor={timeId}>
            {t('settings.options.agentDailyBrief.time')}
          </FieldLabel>
          <FieldRow>
            <InputBox
              id={timeId}
              type='time'
              value={typed ?? brief.time}
              // An unfinished time is empty; the last whole one stays.
              onChange={({
                currentTarget: { value },
              }: ChangeEvent<HTMLInputElement>) => {
                setTyped(value);
                if (value) change({ time: value });
              }}
              onBlur={() => setTyped(null)}
            />
          </FieldRow>
        </Field>
      )}
      {brief.enabled && connected.length > 1 && (
        <Field>
          <FieldLabel htmlFor={workspaceId}>
            {t('settings.options.agentDailyBrief.workspace')}
          </FieldLabel>
          <FieldRow>
            <Select
              id={workspaceId}
              aria-label={t('settings.options.agentDailyBrief.workspace')}
              options={connected.map(({ url, title }) => [url, title || url])}
              value={brief.workspaceUrl ?? connected[0].url}
              onChange={(value) => change({ workspaceUrl: String(value) })}
            />
          </FieldRow>
        </Field>
      )}
    </ToggleField>
  );
};
