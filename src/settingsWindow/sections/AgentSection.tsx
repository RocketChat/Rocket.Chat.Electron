import { Box, FieldGroup, TextInput } from '@rocket.chat/fuselage';
import type { ChangeEvent } from 'react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type { AgentSettings } from '../../agent/common';
import { AGENT_SETTINGS_CHANGED } from '../../agent/common';
import type { RootAction } from '../../store/actions';
import type { RootState } from '../../store/rootReducer';
import { SettingField } from '../../ui/components/SettingsView/features/SettingField';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';

/** What the agent may use besides the workspace. Everything is off until a developer turns it on. */
export const AgentSection = () => {
  const settings = useSelector(({ agentSettings }: RootState) => agentSettings);
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const { t } = useTranslation();
  const writeId = useId();
  const toolsId = useId();
  const connectorsId = useId();
  const folderId = useId();

  const change = (payload: Partial<AgentSettings>) =>
    dispatch({ type: AGENT_SETTINGS_CHANGED, payload });

  return (
    <Box is='form' onSubmit={(event) => event.preventDefault()}>
      <FieldGroup>
        <ToggleField
          id={writeId}
          label={t('settings.options.agentWorkspaceWrite.title')}
          description={t('settings.options.agentWorkspaceWrite.description')}
          checked={settings.workspaceWrite}
          onChange={(event: ChangeEvent<HTMLInputElement>) =>
            change({ workspaceWrite: event.currentTarget.checked })
          }
        />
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
      </FieldGroup>
    </Box>
  );
};
