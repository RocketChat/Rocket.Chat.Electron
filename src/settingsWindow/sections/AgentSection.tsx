import type { SelectOption } from '@rocket.chat/fuselage';
import {
  Accordion,
  AccordionItem,
  Box,
  Button,
  FieldGroup,
  IconButton,
  Select,
  TextAreaInput,
  TextInput,
} from '@rocket.chat/fuselage';
import { useDebouncedValue } from '@rocket.chat/fuselage-hooks';
import type { TFunction } from 'i18next';
import type { ChangeEvent } from 'react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type {
  AgentCodeFolder,
  AgentProvider,
  AgentProviderSettings,
  AgentProviderStatus,
  AgentRuntimeMode,
  AgentSettings,
} from '../../agent/common';
import {
  AGENT_PROVIDERS,
  AGENT_PROVIDER_NAMES,
  AGENT_RUNTIME_MODES,
  AGENT_SETTINGS_CHANGED,
} from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import type { RootAction } from '../../store/actions';
import type { RootState } from '../../store/rootReducer';
import { defaultStarterPrompts } from '../../ui/components/AgentView/starterPrompts';
import { SettingField } from '../../ui/components/SettingsView/features/SettingField';
import { SettingGroupDivider } from '../../ui/components/SettingsView/features/SettingGroupDivider';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';
import { AgentProviderDetails } from './AgentProviderDetails';

/** The fields an agent offers besides Enabled and Binary path; Grok has neither folder nor arguments. */
const PROVIDER_FIELDS: Record<
  AgentProvider,
  {
    command: string;
    home?: { variable: string; folder: string };
    launchArgs?: { command: string; example?: string };
  }
> = {
  claude: {
    command: 'claude',
    home: { variable: 'CLAUDE_CONFIG_DIR', folder: '~/.claude' },
    launchArgs: { command: 'Claude Code', example: '--chrome' },
  },
  codex: {
    command: 'codex',
    home: { variable: 'CODEX_HOME', folder: '~/.codex' },
    launchArgs: { command: 'codex app-server' },
  },
  grok: { command: 'grok' },
};

/**
 * Whether the agents can start, checked again shortly after the user stops typing in their fields,
 * and on request after the user installs or logs in to an agent outside the app.
 */
const useProviderStatuses = (providers: AgentSettings['providers']) => {
  const [statuses, setStatuses] = useState<AgentProviderStatus[] | null>(null);
  const [round, setRound] = useState(0);
  const checkedProviders = useDebouncedValue(providers, 500);
  useEffect(() => {
    let isCurrent = true;
    setStatuses(null);
    invoke('agent/provider-status', true)
      .then((result) => isCurrent && setStatuses(result))
      .catch(() => isCurrent && setStatuses([]));
    return () => {
      isCurrent = false;
    };
  }, [checkedProviders, round]);
  return [statuses, () => setRound((current) => current + 1)] as const;
};

type ProviderFieldsProps = {
  provider: AgentProvider;
  settings: AgentProviderSettings;
  /** Null while the first check runs; undefined when the check did not report this agent. */
  status: AgentProviderStatus | null | undefined;
  onChange: (change: Partial<AgentProviderSettings>) => void;
  onCheckAgain: () => void;
  t: TFunction;
  idPrefix: string;
};

/** One agent's status line and fields. */
const renderProviderFields = ({
  provider,
  settings,
  status,
  onChange,
  onCheckAgain,
  t,
  idPrefix,
}: ProviderFieldsProps) => {
  const enabledId = `${idPrefix}-${provider}-enabled`;
  const binaryId = `${idPrefix}-${provider}-binary`;
  const homeId = `${idPrefix}-${provider}-home`;
  const argsId = `${idPrefix}-${provider}-args`;
  const agent = AGENT_PROVIDER_NAMES[provider];
  const { command, home, launchArgs } = PROVIDER_FIELDS[provider];
  const key = 'settings.options.agentProvider';

  const statusText = (() => {
    if (!settings.enabled) return t(`${key}.status.disabled`);
    if (status === null) return t(`${key}.status.checking`);
    if (status?.state === 'ready' && status.authLabel) {
      return status.version
        ? t(`${key}.status.authenticated`, {
            method: status.authLabel,
            version: status.version,
          })
        : t(`${key}.status.authenticatedNoVersion`, {
            method: status.authLabel,
          });
    }
    if (status?.state === 'ready') {
      return status.version
        ? t(`${key}.status.ready`, { version: status.version })
        : t(`${key}.status.readyNoVersion`);
    }
    return status?.message ?? t(`${key}.status.unavailable`);
  })();
  const isProblem =
    !!status && status.state !== 'ready' && status.state !== 'disabled';

  const text =
    (field: keyof AgentProviderSettings) =>
    (event: ChangeEvent<HTMLInputElement>) =>
      onChange({ [field]: event.currentTarget.value });

  return (
    <FieldGroup>
      <Box display='flex' flexDirection='column' gap={4}>
        <Box display='flex' alignItems='center' justifyContent='space-between'>
          <Box fontScale='h4' color='default'>
            {agent}
          </Box>
          {settings.enabled && (
            <IconButton
              small
              icon='refresh'
              title={t(`${key}.checkAgain`)}
              aria-label={t(`${key}.checkAgainAgent`, { agent })}
              disabled={status === null}
              onClick={onCheckAgain}
            />
          )}
        </Box>
        <Box
          fontScale='c1'
          color={isProblem ? 'danger' : 'hint'}
          role='status'
          aria-live='polite'
        >
          {statusText}
        </Box>
        {/* Mounted again after each check, so Check again also reads the usage again. */}
        {settings.enabled && status?.state === 'ready' && (
          <AgentProviderDetails provider={provider} />
        )}
      </Box>
      <ToggleField
        id={enabledId}
        label={t(`${key}.enabled.title`)}
        description={t(`${key}.enabled.description`, { agent })}
        checked={settings.enabled}
        onChange={(event: ChangeEvent<HTMLInputElement>) =>
          onChange({ enabled: event.currentTarget.checked })
        }
      />
      {/* Remounted on each switch, so turning an agent off also folds its options away. */}
      <Accordion key={String(settings.enabled)}>
        <AccordionItem title={t(`${key}.options`)} disabled={!settings.enabled}>
          <FieldGroup>
            <SettingField
              htmlFor={binaryId}
              label={t(`${key}.binaryPath.title`)}
              description={t(`${key}.binaryPath.description`, { agent })}
            >
              <TextInput
                id={binaryId}
                value={settings.binaryPath}
                placeholder={command}
                spellCheck={false}
                onChange={text('binaryPath')}
              />
            </SettingField>
            {home && (
              <SettingField
                htmlFor={homeId}
                label={t(`${key}.homePath.title`, { variable: home.variable })}
                description={t(`${key}.homePath.description`, {
                  agent,
                  folder: home.folder,
                })}
              >
                <TextInput
                  id={homeId}
                  value={settings.homePath}
                  placeholder={home.folder}
                  spellCheck={false}
                  onChange={text('homePath')}
                />
              </SettingField>
            )}
            {launchArgs && (
              <SettingField
                htmlFor={argsId}
                label={t(`${key}.launchArgs.title`)}
                description={t(`${key}.launchArgs.description`, {
                  command: launchArgs.command,
                })}
              >
                <TextInput
                  id={argsId}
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
          </FieldGroup>
        </AccordionItem>
      </Accordion>
    </FieldGroup>
  );
};

/** The agents the panel can run, what a new conversation starts with, and its starter prompts. */
export const AgentSection = () => {
  const settings = useSelector(({ agentSettings }: RootState) => agentSettings);
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const { t } = useTranslation();
  const providerId = useId();
  const modeId = useId();
  const folderId = useId();
  const codeFoldersId = useId();
  const promptsId = useId();
  const providersId = useId();
  const [statuses, checkAgain] = useProviderStatuses(settings.providers);

  const change = (payload: Partial<AgentSettings>) =>
    dispatch({ type: AGENT_SETTINGS_CHANGED, payload });

  const providerOptions: SelectOption[] = AGENT_PROVIDERS.map((provider) => [
    provider,
    AGENT_PROVIDER_NAMES[provider],
  ]);
  const modeOptions: SelectOption[] = AGENT_RUNTIME_MODES.map((mode) => [
    mode,
    t(`agent.runtimeMode.${mode}.label`),
  ]);

  return (
    <Box is='form' onSubmit={(event) => event.preventDefault()}>
      <FieldGroup>
        <SettingField
          htmlFor={providerId}
          label={t('settings.options.agentDefaultProvider.title')}
          description={t('settings.options.agentDefaultProvider.description')}
        >
          <Select
            id={providerId}
            aria-label={t('settings.options.agentDefaultProvider.title')}
            options={providerOptions}
            value={settings.defaultProvider}
            onChange={(value) =>
              change({ defaultProvider: value as AgentProvider })
            }
          />
        </SettingField>
        <SettingField
          htmlFor={modeId}
          label={t('settings.options.agentDefaultRuntimeMode.title')}
          description={t(
            'settings.options.agentDefaultRuntimeMode.description'
          )}
          hint={t(
            `agent.runtimeMode.${settings.defaultRuntimeMode}.description`
          )}
        >
          <Select
            id={modeId}
            aria-label={t('settings.options.agentDefaultRuntimeMode.title')}
            options={modeOptions}
            value={settings.defaultRuntimeMode}
            onChange={(value) =>
              change({ defaultRuntimeMode: value as AgentRuntimeMode })
            }
          />
        </SettingField>
        <SettingField
          htmlFor={folderId}
          label={t('settings.options.agentWorkingFolder.title')}
          description={t('settings.options.agentWorkingFolder.description')}
        >
          <TextInput
            id={folderId}
            value={settings.workingFolder}
            placeholder={t('settings.options.agentWorkingFolder.placeholder')}
            spellCheck={false}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              change({ workingFolder: event.currentTarget.value })
            }
          />
        </SettingField>
        <SettingField
          htmlFor={codeFoldersId}
          label={t('settings.options.agentCodeFolders.title')}
          description={t('settings.options.agentCodeFolders.description')}
        >
          <Box display='flex' flexDirection='column' gap={8} width='full'>
            {settings.codeFolders.map((folder, index) => {
              const changeFolder = (folderChange: Partial<AgentCodeFolder>) =>
                change({
                  codeFolders: settings.codeFolders.map((other, at) =>
                    at === index ? { ...other, ...folderChange } : other
                  ),
                });
              return (
                <Box key={index} display='flex' alignItems='center' gap={8}>
                  <Box display='flex' flexGrow={3} flexBasis={0} minWidth={0}>
                    <TextInput
                      id={index === 0 ? codeFoldersId : undefined}
                      aria-label={t('settings.options.agentCodeFolders.path')}
                      value={folder.path}
                      placeholder={t(
                        'settings.options.agentWorkingFolder.placeholder'
                      )}
                      spellCheck={false}
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        changeFolder({ path: event.currentTarget.value })
                      }
                    />
                  </Box>
                  <Box display='flex' flexGrow={2} flexBasis={0} minWidth={0}>
                    <TextInput
                      aria-label={t('settings.options.agentCodeFolders.about')}
                      value={folder.about}
                      placeholder={t('settings.options.agentCodeFolders.about')}
                      onChange={(event: ChangeEvent<HTMLInputElement>) =>
                        changeFolder({ about: event.currentTarget.value })
                      }
                    />
                  </Box>
                  <IconButton
                    icon='trash'
                    small
                    title={t('settings.options.agentCodeFolders.remove')}
                    aria-label={t('settings.options.agentCodeFolders.remove')}
                    onClick={() =>
                      change({
                        codeFolders: settings.codeFolders.filter(
                          (_, at) => at !== index
                        ),
                      })
                    }
                  />
                </Box>
              );
            })}
            <Box>
              <Button
                id={
                  settings.codeFolders.length === 0 ? codeFoldersId : undefined
                }
                small
                secondary
                onClick={async () => {
                  const chosen = await invoke('agent/choose-folder');
                  if (chosen) {
                    change({
                      codeFolders: [
                        ...settings.codeFolders,
                        { path: chosen, about: '' },
                      ],
                    });
                  }
                }}
              >
                {t('settings.options.agentCodeFolders.add')}
              </Button>
            </Box>
          </Box>
        </SettingField>
        <SettingField
          htmlFor={promptsId}
          label={t('settings.options.agentStarterPrompts.title')}
          description={t('settings.options.agentStarterPrompts.description')}
        >
          <Box display='flex' flexDirection='column' gap={8} width='full'>
            {/* In a row the text area grows to the full width, as the text inputs do. */}
            <Box display='flex'>
              <TextAreaInput
                id={promptsId}
                rows={5}
                value={(
                  settings.starterPrompts ?? defaultStarterPrompts(t)
                ).join('\n')}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
                  // Blank lines stay while the user types, so Enter can start a new prompt.
                  change({
                    starterPrompts: event.currentTarget.value.split('\n'),
                  })
                }
              />
            </Box>
            <Box>
              <Button
                small
                secondary
                disabled={settings.starterPrompts === undefined}
                onClick={() => change({ starterPrompts: undefined })}
              >
                {t('settings.options.agentStarterPrompts.restore')}
              </Button>
            </Box>
          </Box>
        </SettingField>
      </FieldGroup>
      {AGENT_PROVIDERS.map((provider) => (
        <Box key={provider}>
          <SettingGroupDivider />
          {renderProviderFields({
            provider,
            settings: settings.providers[provider],
            status:
              statuses === null
                ? null
                : statuses.find((status) => status.provider === provider),
            onChange: (providerChange) =>
              change({
                providers: {
                  ...settings.providers,
                  [provider]: {
                    ...settings.providers[provider],
                    ...providerChange,
                  },
                },
              }),
            onCheckAgain: checkAgain,
            t,
            idPrefix: providersId,
          })}
        </Box>
      ))}
    </Box>
  );
};
