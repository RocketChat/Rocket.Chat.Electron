import {
  Box,
  FieldGroup,
  IconButton,
  Tag,
  ToggleSwitch,
} from '@rocket.chat/fuselage';
import type { TFunction } from 'i18next';
import type { ChangeEvent, ComponentProps } from 'react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentProvider,
  AgentProviderSettings,
  AgentProviderStatus,
} from '../../agent/common';
import { AGENT_PROGRAM_NAMES, AGENT_PROVIDER_NAMES } from '../../agent/common';
import { AgentLogo } from '../../ui/components/AgentView/AgentLogo';
import { SettingField } from '../../ui/components/SettingsView/features/SettingField';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';
import { AgentProviderDetails } from './AgentProviderDetails';
import { SettingText } from './SettingText';

const key = 'settings.options.agentProvider';

/** The fields an agent offers besides Binary path; Grok and OpenCode have neither folder nor arguments. */
const PROVIDER_FIELDS: Record<
  AgentProvider,
  {
    command: string;
    home?: { variable: string; folder: string };
    launchArgs?: { command: string; example?: string };
    /** Whether the agent can load the user's own setup files. */
    userSetup?: boolean;
  }
> = {
  claude: {
    command: 'claude',
    home: { variable: 'CLAUDE_CONFIG_DIR', folder: '~/.claude' },
    launchArgs: { command: 'Claude Code', example: '--chrome' },
    userSetup: true,
  },
  codex: {
    command: 'codex',
    home: { variable: 'CODEX_HOME', folder: '~/.codex' },
    launchArgs: { command: 'codex app-server' },
  },
  grok: { command: 'grok' },
  opencode: { command: 'opencode' },
};

type Status = AgentProviderStatus | null | undefined;

/** The number in what a CLI prints as its version, such as 1.0.106 in "grok 1.0.106 (f5c6f2a) [stable]". */
const shortVersion = (version: string) =>
  /\d+\.\d+[\w.-]*/.exec(version)?.[0] ?? version;

/** The state of an agent in a word or two, and the line that explains it. */
export const statusView = (
  enabled: boolean,
  status: Status,
  t: TFunction,
  agent: string
): {
  tag: string;
  variant: ComponentProps<typeof Tag>['variant'];
  detail?: string | null;
} => {
  if (!enabled || status?.state === 'disabled') {
    return {
      tag: t(`${key}.status.disabled`),
      variant: 'secondary',
      detail: t(`${key}.offHint`, { agent }),
    };
  }
  if (status === null) {
    return { tag: t(`${key}.status.checking`), variant: 'secondary' };
  }
  if (status === undefined) {
    return { tag: t(`${key}.status.unavailable`), variant: 'secondary' };
  }
  if (status.state === 'ready') {
    return {
      tag: t(`${key}.status.${status.authLabel ? 'signedIn' : 'ready'}`),
      // The usual state stays quiet, so one that needs the user stands out.
      variant: 'secondary',
      detail: [
        status.authLabel,
        status.version &&
          t(`${key}.status.version`, { version: shortVersion(status.version) }),
      ]
        .filter(Boolean)
        .join(' · '),
    };
  }
  if (status.state === 'not-authenticated') {
    return {
      tag: t(`${key}.status.notSignedIn`),
      variant: 'warning',
      detail: status.message,
    };
  }
  return {
    tag: t(
      `${key}.status.${status.state === 'not-installed' ? 'notInstalled' : 'unavailable'}`
    ),
    variant: 'danger',
    detail: status.message,
  };
};

type AgentProviderBlockProps = {
  provider: AgentProvider;
  settings: AgentProviderSettings;
  /** Null while the first check runs; undefined when the check did not report this agent. */
  status: Status;
  /** True while a check runs; `status` is then the answer of the last check. */
  checking: boolean;
  /** Counts the finished checks, so the usage is read again after each one. */
  checks: number;
  onChange: (change: Partial<AgentProviderSettings>) => void;
};

/** One agent: its switch, its state and plan usage, and its launch options on request. */
export const AgentProviderBlock = ({
  provider,
  settings,
  status,
  onChange,
  checking,
  checks,
}: AgentProviderBlockProps) => {
  const { t } = useTranslation();
  const id = useId();
  const [showOptions, setShowOptions] = useState(false);
  const agent = AGENT_PROVIDER_NAMES[provider];
  const program = AGENT_PROGRAM_NAMES[provider];
  const { command, home, launchArgs, userSetup } = PROVIDER_FIELDS[provider];
  // An agent just turned on has no answer yet: the last check saw it off.
  const shown = checking && status?.state === 'disabled' ? null : status;
  const view = statusView(settings.enabled, shown, t, agent);

  const text = (field: keyof AgentProviderSettings) => (value: string) =>
    onChange({ [field]: value });

  return (
    <Box display='flex' flexDirection='column' gap={12}>
      <Box display='flex' flexDirection='column' gap={4}>
        <Box display='flex' alignItems='center' gap={8} color='default'>
          <AgentLogo provider={provider} size={20} />
          <Box
            is='h3'
            id={`${id}-name`}
            fontScale='p2b'
            color='default'
            withTruncatedText
          >
            {agent}
          </Box>
          <Box flexShrink={0} role='status' aria-live='polite'>
            <Tag variant={view.variant}>{view.tag}</Tag>
          </Box>
          <Box
            display='flex'
            alignItems='center'
            gap={8}
            marginInlineStart='auto'
          >
            {settings.enabled && (
              <>
                <IconButton
                  size='small'
                  icon='customize'
                  pressed={showOptions}
                  title={t(`${key}.options`)}
                  aria-label={t(`${key}.optionsAgent`, { agent })}
                  aria-expanded={showOptions}
                  aria-controls={`${id}-options`}
                  onClick={() => setShowOptions((shown) => !shown)}
                />
              </>
            )}
            <ToggleSwitch
              aria-labelledby={`${id}-name`}
              checked={settings.enabled}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                onChange({ enabled: event.currentTarget.checked })
              }
            />
          </Box>
        </Box>
        {view.detail && (
          <Box
            fontScale='c1'
            color={
              view.variant === 'danger' || view.variant === 'warning'
                ? 'default'
                : 'hint'
            }
          >
            {view.detail}
          </Box>
        )}
      </Box>
      {settings.enabled && status?.state === 'ready' && (
        <AgentProviderDetails provider={provider} refreshKey={checks} />
      )}
      {settings.enabled && showOptions && (
        <FieldGroup id={`${id}-options`}>
          <SettingField
            htmlFor={`${id}-binary`}
            label={t(`${key}.binaryPath.title`)}
            description={t(`${key}.binaryPath.description`, { agent: program })}
          >
            <SettingText
              id={`${id}-binary`}
              value={settings.binaryPath}
              placeholder={command}
              spellCheck={false}
              onChange={text('binaryPath')}
            />
          </SettingField>
          {home && (
            <SettingField
              htmlFor={`${id}-home`}
              label={t(`${key}.homePath.title`, { variable: home.variable })}
              description={t(`${key}.homePath.description`, {
                agent,
                folder: home.folder,
              })}
            >
              <SettingText
                id={`${id}-home`}
                value={settings.homePath}
                placeholder={home.folder}
                spellCheck={false}
                onChange={text('homePath')}
              />
            </SettingField>
          )}
          {launchArgs && (
            <SettingField
              htmlFor={`${id}-args`}
              label={t(`${key}.launchArgs.title`)}
              description={t(`${key}.launchArgs.description`, {
                command: launchArgs.command,
              })}
            >
              <SettingText
                id={`${id}-args`}
                value={settings.launchArgs}
                placeholder={
                  launchArgs.example &&
                  t(`${key}.launchArgs.placeholder`, {
                    example: launchArgs.example,
                  })
                }
                spellCheck={false}
                onChange={text('launchArgs')}
              />
            </SettingField>
          )}
          {userSetup && (
            <ToggleField
              id={`${id}-user-setup`}
              label={t(`${key}.userSetup.title`, { agent: program })}
              description={t(`${key}.userSetup.description`, {
                agent: program,
              })}
              checked={settings.userSetup ?? false}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                onChange({ userSetup: event.currentTarget.checked })
              }
            />
          )}
        </FieldGroup>
      )}
    </Box>
  );
};
