import {
  Box,
  Button,
  FieldGroup,
  TextAreaInput,
  TextInput,
} from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type { AgentSettings } from '../../agent/common';
import { AGENT_SETTINGS_CHANGED } from '../../agent/common';
import type { RootAction } from '../../store/actions';
import type { RootState } from '../../store/rootReducer';
import { defaultStarterPrompts } from '../../ui/components/AgentView/starterPrompts';
import { SettingField } from '../../ui/components/SettingsView/features/SettingField';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';

/** What the agent may use besides the workspace. Everything is off until a developer turns it on. */
export const AgentSection = () => {
  const settings = useSelector(({ agentSettings }: RootState) => agentSettings);
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const { t } = useTranslation();
  const toolsId = useId();
  const connectorsId = useId();
  const folderId = useId();
  const promptsId = useId();

  const change = (payload: Partial<AgentSettings>) =>
    dispatch({ type: AGENT_SETTINGS_CHANGED, payload });

  return (
    <Box is='form' onSubmit={(event) => event.preventDefault()}>
      <FieldGroup>
        <ToggleField
          id={toolsId}
          label={t('settings.options.agentClaudeCodeTools.title')}
          description={t('settings.options.agentClaudeCodeTools.description')}
          checked={settings.claudeCodeTools}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            change({ claudeCodeTools: event.currentTarget.checked })
          }
        />
        <SettingField
          htmlFor={folderId}
          label={t('settings.options.agentWorkingFolder.title')}
          description={t('settings.options.agentWorkingFolder.description')}
        >
          <TextInput
            id={folderId}
            value={settings.workingFolder}
            placeholder={t('settings.options.agentWorkingFolder.placeholder')}
            disabled={!settings.claudeCodeTools}
            spellCheck={false}
            onChange={(event: ChangeEvent<HTMLInputElement>) =>
              change({ workingFolder: event.currentTarget.value })
            }
          />
        </SettingField>
        <ToggleField
          id={connectorsId}
          label={t('settings.options.agentClaudeAiConnectors.title')}
          description={t(
            'settings.options.agentClaudeAiConnectors.description'
          )}
          checked={settings.claudeAiConnectors}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            change({ claudeAiConnectors: event.currentTarget.checked })
          }
        />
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
    </Box>
  );
};
