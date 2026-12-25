import type { SelectOption } from '@rocket.chat/fuselage';
import {
  Box,
  Button,
  Divider,
  FieldGroup,
  IconButton,
  Select,
} from '@rocket.chat/fuselage';
import { useDebouncedValue } from '@rocket.chat/fuselage-hooks';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type {
  AgentProvider,
  AgentProviderStatus,
  AgentRuntimeMode,
  AgentSettings,
} from '../../agent/common';
import {
  AGENT_ACTION_GROUPS,
  AGENT_PROVIDERS,
  AGENT_PROVIDER_NAMES,
  AGENT_RUNTIME_MODES,
  AGENT_SETTINGS_CHANGED,
  CONTEXT_COMPACT_SHARE,
  CONTEXT_COMPACT_SHARES,
  MAX_ABOUT_USER_LENGTH,
} from '../../agent/common';
import { invoke } from '../../ipc/renderer';
import type { RootAction } from '../../store/actions';
import type { RootState } from '../../store/rootReducer';
import { defaultStarterPrompts } from '../../ui/components/AgentView/starterPrompts';
import { SettingField } from '../../ui/components/SettingsView/features/SettingField';
import { SettingGroupDivider } from '../../ui/components/SettingsView/features/SettingGroupDivider';
import { SettingGroupTitle } from '../../ui/components/SettingsView/features/SettingGroupTitle';
import { SettingSubGroup } from '../../ui/components/SettingsView/features/SettingSubGroup';
import { SettingSubsection } from '../../ui/components/SettingsView/features/SettingSubsection';
import { ToggleField } from '../../ui/components/SettingsView/features/ToggleField';
import { AgentCodeFolders } from './AgentCodeFolders';
import { AgentDailyBriefField } from './AgentDailyBriefField';
import { AgentMcpServers } from './AgentMcpServers';
import { AgentMemories } from './AgentMemories';
import { AgentProviderBlock } from './AgentProviderBlock';
import { AgentScheduledTasks } from './AgentScheduledTasks';
import { AgentUnattendedLimits } from './AgentUnattendedLimits';
import { AgentWatches } from './AgentWatches';
import { AgentWorkspaceAccess } from './AgentWorkspaceAccess';
import { SettingText } from './SettingText';

/**
 * Whether the agents can start, checked again shortly after the user stops typing in their fields,
 * and on request after the user installs or logs in to an agent outside the app. The last answer
 * stays while a new check runs, so the agents do not flash back to "Checking…".
 */
const useProviderStatuses = (providers: AgentSettings['providers']) => {
  const [statuses, setStatuses] = useState<AgentProviderStatus[] | null>(null);
  const [checking, setChecking] = useState(true);
  const [checks, setChecks] = useState(0);
  const [round, setRound] = useState(0);
  const checkedProviders = useDebouncedValue(providers, 500);
  const isFirstCheck = useRef(true);

  // The last answers come at once, so a window opened again does not wait for the full check.
  useEffect(() => {
    let isCurrent = true;
    invoke('agent/provider-status', false)
      .then((last) => isCurrent && setStatuses((current) => current ?? last))
      .catch(() => undefined);
    return () => {
      isCurrent = false;
    };
  }, []);

  useEffect(() => {
    let isCurrent = true;
    setChecking(true);
    invoke('agent/provider-status', true)
      .then((result) => isCurrent && setStatuses(result))
      .catch(() => isCurrent && setStatuses([]))
      .finally(() => {
        if (!isCurrent) return;
        setChecking(false);
        // The usage is read when it first shows, so only a later check reads it again.
        if (!isFirstCheck.current) setChecks((count) => count + 1);
        isFirstCheck.current = false;
      });
    return () => {
      isCurrent = false;
    };
  }, [checkedProviders, round]);
  return {
    statuses,
    checking,
    checks,
    checkAgain: () => setRound((current) => current + 1),
  };
};

/** What a new conversation starts with, the agents it can run, and the folders they work with. */
export const AgentSection = () => {
  const settings = useSelector(({ agentSettings }: RootState) => agentSettings);
  const servers = useSelector(({ servers }: RootState) => servers);
  const unreadableWatches = useSelector(
    ({ agentWatchesUnreadable }: RootState) => agentWatchesUnreadable
  );
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const { t, i18n } = useTranslation();
  const providerId = useId();
  const modeId = useId();
  const folderId = useId();
  const codeFoldersId = useId();
  const aboutUserId = useId();
  const memoriesId = useId();
  const promptsId = useId();
  const skillsId = useId();
  const todosId = useId();
  const suggestRepliesId = useId();
  const queueWhileWorkingId = useId();
  const undoSendId = useId();
  const sendLaterId = useId();
  const notificationChoiceId = useId();
  const followUpsId = useId();
  const askQuestionsId = useId();
  const pastConversationsId = useId();
  const resumeTurnsId = useId();
  const retryFailedAnswersId = useId();
  const resumeOnStartId = useId();
  const scheduledTasksId = useId();
  const taskWorkspaceId = useId();
  const scheduledTaskStartersId = useId();
  const watchesId = useId();
  const keepAwakeId = useId();
  const conversationInstructionsId = useId();
  const roomInstructionsId = useId();
  const contextMeterId = useId();
  const compactShareId = useId();
  const planListId = useId();
  const unattendedLimitsId = useId();
  const mcpServersId = useId();
  const suggestedTodosId = useId();
  const askAboutThreadId = useId();
  const translateMessageId = useId();
  const findInConversationId = useId();
  const archiveConversationsId = useId();
  const groupTaskRunsId = useId();
  const autoTitlesId = useId();
  const recentConversationKeysId = useId();
  const needsYouFilterId = useId();
  const markUnreadId = useId();
  const quoteSelectionId = useId();
  const keepOutId = useId();
  const savedNotesId = useId();
  const notifyOnlyWhenNeededId = useId();
  const draftToolId = useId();
  const sendToolId = useId();
  const actionGroupsId = useId();
  const { statuses, checking, checks, checkAgain } = useProviderStatuses(
    settings.providers
  );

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
      <SettingGroupTitle
        description={t('settings.options.agentGroups.agentsDescription')}
        action={
          <IconButton
            size='small'
            icon='refresh'
            title={t('settings.options.agentProvider.checkAgain')}
            aria-label={t('settings.options.agentProvider.checkAgain')}
            disabled={checking}
            onClick={checkAgain}
          />
        }
      >
        {t('settings.options.agentGroups.agents')}
      </SettingGroupTitle>
      <Box display='flex' flexDirection='column' gap={16}>
        {AGENT_PROVIDERS.map((provider, index) => (
          <Fragment key={provider}>
            {index > 0 && <Divider />}
            <AgentProviderBlock
              provider={provider}
              settings={settings.providers[provider]}
              status={
                statuses === null
                  ? null
                  : statuses.find((status) => status.provider === provider)
              }
              onChange={(providerChange) =>
                change({
                  providers: {
                    ...settings.providers,
                    [provider]: {
                      ...settings.providers[provider],
                      ...providerChange,
                    },
                  },
                })
              }
              checking={checking}
              checks={checks}
            />
          </Fragment>
        ))}
      </Box>

      <SettingGroupDivider />

      <SettingGroupTitle
        description={t('settings.options.agentGroups.accessDescription')}
      >
        {t('settings.options.agentGroups.access')}
      </SettingGroupTitle>
      <AgentWorkspaceAccess />

      <SettingGroupDivider />

      <SettingGroupTitle
        description={t('settings.options.agentGroups.conversationsDescription')}
      >
        {t('settings.options.agentGroups.conversations')}
      </SettingGroupTitle>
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
          {/* The workspace switches sit under the access, in the groups of the composer's access menu. */}
          <Box display='flex' flexDirection='column' width='full'>
            <Select
              id={modeId}
              aria-label={t('settings.options.agentDefaultRuntimeMode.title')}
              options={modeOptions}
              value={settings.defaultRuntimeMode}
              onChange={(value) =>
                change({ defaultRuntimeMode: value as AgentRuntimeMode })
              }
            />
            <SettingSubGroup label={t('agent.runtimeMode.workspace.title')}>
              <SettingSubsection title={t('agent.runtimeMode.messages.title')}>
                <ToggleField
                  id={draftToolId}
                  label={t('settings.options.agentDraftTool.title')}
                  description={t('settings.options.agentDraftTool.description')}
                  checked={settings.draftToolEnabled}
                  onChange={(event) =>
                    change({ draftToolEnabled: event.currentTarget.checked })
                  }
                />
                <ToggleField
                  id={sendToolId}
                  label={t('settings.options.agentSendTool.title')}
                  description={t('settings.options.agentSendTool.description')}
                  checked={settings.sendToolEnabled}
                  onChange={(event) =>
                    change({ sendToolEnabled: event.currentTarget.checked })
                  }
                />
              </SettingSubsection>
              <SettingSubsection title={t('agent.runtimeMode.actions.title')}>
                {AGENT_ACTION_GROUPS.map((group) => {
                  const groups = settings.actionGroupsEnabled ?? [];
                  return (
                    <ToggleField
                      key={group}
                      id={`${actionGroupsId}-${group}`}
                      label={t(`agent.runtimeMode.actions.${group}.label`)}
                      description={t(
                        `agent.runtimeMode.actions.${group}.description`
                      )}
                      checked={groups.includes(group)}
                      onChange={(event) =>
                        change({
                          actionGroupsEnabled: event.currentTarget.checked
                            ? [
                                ...groups.filter((item) => item !== group),
                                group,
                              ]
                            : groups.filter((item) => item !== group),
                        })
                      }
                    />
                  );
                })}
              </SettingSubsection>
            </SettingSubGroup>
          </Box>
        </SettingField>
        <SettingField
          htmlFor={aboutUserId}
          label={t('settings.options.agentAboutUser.title')}
          description={t('settings.options.agentAboutUser.description')}
        >
          <Box display='flex' flexDirection='column' gap={8} width='full'>
            <Box display='flex'>
              <SettingText
                id={aboutUserId}
                rows={4}
                maxLength={MAX_ABOUT_USER_LENGTH}
                value={settings.aboutUser ?? ''}
                placeholder={t('settings.options.agentAboutUser.placeholder')}
                onChange={(value) =>
                  change({ aboutUser: value, aboutUserSavedAt: Date.now() })
                }
              />
            </Box>
            <Box>
              <Button
                variant='secondary'
                size='small'
                icon='stars'
                onClick={() => {
                  invoke('agent/write-about-user').catch(() => undefined);
                }}
              >
                {t('settings.options.agentAboutUser.write')}
              </Button>
            </Box>
            <Box fontScale='c1' color='hint'>
              {t('settings.options.agentAboutUser.writeHint')}
            </Box>
          </Box>
        </SettingField>
        <SettingField
          htmlFor={memoriesId}
          label={t('settings.options.agentMemories.title')}
          description={t('settings.options.agentMemories.description')}
        >
          <Box id={memoriesId} width='full'>
            <AgentMemories
              aboutUser={settings.aboutUser}
              savedAt={settings.aboutUserSavedAt}
              pastConversations={settings.pastConversations ?? false}
              notes={
                settings.savedNotes === false
                  ? undefined
                  : settings.noteList ?? []
              }
              onChangeAboutUser={({ text, savedAt }) =>
                change({ aboutUser: text, aboutUserSavedAt: savedAt })
              }
              onTurnOffPastConversations={() =>
                change({ pastConversations: false })
              }
              onChangeNotes={(noteList) => change({ noteList })}
            />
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
              <SettingText
                id={promptsId}
                rows={5}
                value={(
                  settings.starterPrompts ?? defaultStarterPrompts(t)
                ).join('\n')}
                onChange={(value) =>
                  // Blank lines stay while the user types, so Enter can start a new prompt.
                  change({
                    starterPrompts: value.split('\n'),
                  })
                }
              />
            </Box>
            {settings.starterPrompts !== undefined && (
              <Box>
                <Button
                  variant='secondary'
                  size='small'
                  icon='refresh'
                  onClick={() => change({ starterPrompts: undefined })}
                >
                  {t('settings.options.agentStarterPrompts.restore')}
                </Button>
              </Box>
            )}
          </Box>
        </SettingField>
        <SettingField
          htmlFor={skillsId}
          label={t('settings.options.agentSkills.title')}
          description={t('settings.options.agentSkills.description')}
        >
          <Button
            id={skillsId}
            size='small'
            icon='folder'
            onClick={() => {
              invoke('agent/open-skills-folder').catch(() => undefined);
            }}
          >
            {t('settings.options.agentSkills.open')}
          </Button>
        </SettingField>
        <SettingField
          htmlFor={compactShareId}
          label={t('settings.options.agentCompactShare.title')}
          description={t('settings.options.agentCompactShare.description')}
        >
          <Select
            id={compactShareId}
            aria-label={t('settings.options.agentCompactShare.title')}
            options={CONTEXT_COMPACT_SHARES.map(
              (share): SelectOption => [
                String(share),
                new Intl.NumberFormat(i18n.language, {
                  style: 'percent',
                }).format(share),
              ]
            )}
            value={String(settings.compactShare ?? CONTEXT_COMPACT_SHARE)}
            onChange={(value) => change({ compactShare: Number(value) })}
          />
        </SettingField>
      </FieldGroup>

      <SettingGroupDivider />

      <SettingGroupTitle>
        {t('settings.options.agentGroups.panel')}
      </SettingGroupTitle>
      <FieldGroup>
        <ToggleField
          id={todosId}
          label={t('settings.options.agentTodos.title')}
          description={t('settings.options.agentTodos.description')}
          checked={settings.todosEnabled}
          onChange={(event) =>
            change({ todosEnabled: event.currentTarget.checked })
          }
        />
        <ToggleField
          id={suggestRepliesId}
          label={t('settings.options.agentSuggestReplies.title')}
          description={t('settings.options.agentSuggestReplies.description')}
          checked={settings.suggestReplies ?? false}
          onChange={(event) =>
            change({ suggestReplies: event.currentTarget.checked })
          }
        />
        <AgentDailyBriefField
          brief={settings.dailyBrief}
          onChange={(dailyBrief) => change({ dailyBrief })}
        />
      </FieldGroup>

      <SettingGroupDivider />

      <SettingGroupTitle>
        {t('settings.options.agentGroups.folders')}
      </SettingGroupTitle>
      <FieldGroup>
        <SettingField
          htmlFor={folderId}
          label={t('settings.options.agentWorkingFolder.title')}
          description={t('settings.options.agentWorkingFolder.description')}
        >
          <SettingText
            id={folderId}
            value={settings.workingFolder}
            placeholder={t('settings.options.agentWorkingFolder.placeholder')}
            spellCheck={false}
            onChange={(value) => change({ workingFolder: value })}
          />
        </SettingField>
        <SettingField
          htmlFor={codeFoldersId}
          label={t('settings.options.agentCodeFolders.title')}
          description={t('settings.options.agentCodeFolders.description')}
        >
          <AgentCodeFolders
            id={codeFoldersId}
            folders={settings.codeFolders}
            onChange={(codeFolders) => change({ codeFolders })}
          />
        </SettingField>
      </FieldGroup>

      <SettingGroupDivider />

      <SettingGroupTitle>
        {t('settings.options.agentGroups.experimental')}
      </SettingGroupTitle>
      <Box display='flex' flexDirection='column' gap={40}>
        <SettingSubsection
          title={t('settings.options.agentGroups.experimentalPrompts')}
        >
          <ToggleField
            id={queueWhileWorkingId}
            label={t('settings.options.agentQueueWhileWorking.title')}
            description={t(
              'settings.options.agentQueueWhileWorking.description'
            )}
            checked={settings.queueWhileWorking ?? true}
            onChange={(event) =>
              change({ queueWhileWorking: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={askQuestionsId}
            label={t('settings.options.agentAskQuestions.title')}
            description={t('settings.options.agentAskQuestions.description')}
            checked={settings.askQuestions ?? true}
            onChange={(event) =>
              change({ askQuestions: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={undoSendId}
            label={t('settings.options.agentUndoSend.title')}
            description={t('settings.options.agentUndoSend.description')}
            checked={settings.undoSend ?? true}
            onChange={(event) =>
              change({ undoSend: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={sendLaterId}
            label={t('settings.options.agentSendLater.title')}
            description={t('settings.options.agentSendLater.description')}
            checked={settings.sendLater ?? true}
            onChange={(event) =>
              change({ sendLater: event.currentTarget.checked })
            }
          />
        </SettingSubsection>
        <SettingSubsection
          title={t('settings.options.agentGroups.experimentalConversation')}
        >
          <ToggleField
            id={planListId}
            label={t('settings.options.agentPlanList.title')}
            description={t('settings.options.agentPlanList.description')}
            checked={settings.planList ?? true}
            onChange={(event) =>
              change({ planList: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={contextMeterId}
            label={t('settings.options.agentContextMeter.title')}
            description={t('settings.options.agentContextMeter.description')}
            checked={settings.contextMeter ?? true}
            onChange={(event) =>
              change({ contextMeter: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={conversationInstructionsId}
            label={t('settings.options.agentConversationInstructions.title')}
            description={t(
              'settings.options.agentConversationInstructions.description'
            )}
            checked={settings.conversationInstructions ?? true}
            onChange={(event) =>
              change({ conversationInstructions: event.currentTarget.checked })
            }
          >
            {(settings.conversationInstructions ?? true) && (
              <SettingSubGroup
                label={t(
                  'settings.options.agentConversationInstructions.title'
                )}
              >
                <ToggleField
                  id={roomInstructionsId}
                  label={t('settings.options.agentRoomInstructions.title')}
                  description={t(
                    'settings.options.agentRoomInstructions.description'
                  )}
                  checked={settings.roomInstructions ?? true}
                  onChange={(event) =>
                    change({ roomInstructions: event.currentTarget.checked })
                  }
                />
              </SettingSubGroup>
            )}
          </ToggleField>
          <ToggleField
            id={findInConversationId}
            label={t('settings.options.agentFindInConversation.title')}
            description={t(
              'settings.options.agentFindInConversation.description'
            )}
            checked={settings.findInConversation ?? true}
            onChange={(event) =>
              change({ findInConversation: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={retryFailedAnswersId}
            label={t('settings.options.agentRetryFailedAnswers.title')}
            description={t(
              'settings.options.agentRetryFailedAnswers.description'
            )}
            checked={settings.retryFailedAnswers ?? true}
            onChange={(event) =>
              change({ retryFailedAnswers: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={resumeTurnsId}
            label={t('settings.options.agentResumeTurns.title')}
            description={t('settings.options.agentResumeTurns.description')}
            checked={settings.resumeTurns ?? true}
            onChange={(event) =>
              change({ resumeTurns: event.currentTarget.checked })
            }
          >
            {(settings.resumeTurns ?? true) && (
              <SettingSubGroup
                label={t('settings.options.agentResumeTurns.title')}
              >
                <ToggleField
                  id={resumeOnStartId}
                  label={t('settings.options.agentResumeOnStart.title')}
                  description={t(
                    'settings.options.agentResumeOnStart.description'
                  )}
                  checked={settings.resumeOnStart ?? false}
                  onChange={(event) =>
                    change({ resumeOnStart: event.currentTarget.checked })
                  }
                />
              </SettingSubGroup>
            )}
          </ToggleField>
        </SettingSubsection>
        <SettingSubsection
          title={t('settings.options.agentGroups.experimentalList')}
        >
          <ToggleField
            id={archiveConversationsId}
            label={t('settings.options.agentArchiveConversations.title')}
            description={t(
              'settings.options.agentArchiveConversations.description'
            )}
            checked={settings.archiveConversations ?? true}
            onChange={(event) =>
              change({ archiveConversations: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={groupTaskRunsId}
            label={t('settings.options.agentGroupTaskRuns.title')}
            description={t('settings.options.agentGroupTaskRuns.description')}
            checked={settings.groupTaskRuns ?? true}
            onChange={(event) =>
              change({ groupTaskRuns: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={autoTitlesId}
            label={t('settings.options.agentAutoTitles.title')}
            description={t('settings.options.agentAutoTitles.description')}
            checked={settings.autoTitles ?? true}
            onChange={(event) =>
              change({ autoTitles: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={recentConversationKeysId}
            label={t('settings.options.agentRecentConversationKeys.title')}
            description={t(
              'settings.options.agentRecentConversationKeys.description'
            )}
            checked={settings.recentConversationKeys ?? true}
            onChange={(event) =>
              change({ recentConversationKeys: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={needsYouFilterId}
            label={t('settings.options.agentNeedsYouFilter.title')}
            description={t('settings.options.agentNeedsYouFilter.description')}
            checked={settings.needsYouFilter ?? true}
            onChange={(event) =>
              change({ needsYouFilter: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={markUnreadId}
            label={t('settings.options.agentMarkUnread.title')}
            description={t('settings.options.agentMarkUnread.description')}
            checked={settings.markUnread ?? true}
            onChange={(event) =>
              change({ markUnread: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={quoteSelectionId}
            label={t('settings.options.agentQuoteSelection.title')}
            description={t('settings.options.agentQuoteSelection.description')}
            checked={settings.quoteSelection ?? true}
            onChange={(event) =>
              change({ quoteSelection: event.currentTarget.checked })
            }
          />
        </SettingSubsection>
        <SettingSubsection
          title={t('settings.options.agentGroups.experimentalBackground')}
        >
          <ToggleField
            id={notificationChoiceId}
            label={t('settings.options.agentNotificationChoice.title')}
            description={t(
              'settings.options.agentNotificationChoice.description'
            )}
            checked={settings.notificationChoice ?? true}
            onChange={(event) =>
              change({ notificationChoice: event.currentTarget.checked })
            }
          >
            {(settings.notificationChoice ?? true) && (
              <SettingSubGroup
                label={t('settings.options.agentNotificationChoice.title')}
              >
                <ToggleField
                  id={notifyOnlyWhenNeededId}
                  label={t('settings.options.agentNotifyOnlyWhenNeeded.title')}
                  description={t(
                    'settings.options.agentNotifyOnlyWhenNeeded.description'
                  )}
                  checked={settings.notifyOnlyWhenNeeded ?? false}
                  onChange={(event) =>
                    change({
                      notifyOnlyWhenNeeded: event.currentTarget.checked,
                    })
                  }
                />
              </SettingSubGroup>
            )}
          </ToggleField>
          <ToggleField
            id={scheduledTasksId}
            label={t('settings.options.agentScheduledTasks.title')}
            description={t('settings.options.agentScheduledTasks.description')}
            checked={settings.scheduledTasks ?? true}
            onChange={(event) =>
              change({ scheduledTasks: event.currentTarget.checked })
            }
          >
            {(settings.scheduledTasks ?? true) && (
              <AgentScheduledTasks
                tasks={settings.scheduledTaskList ?? []}
                servers={settings.taskWorkspace ?? true ? servers : undefined}
                starters={settings.scheduledTaskStarters ?? true}
                onChange={(scheduledTaskList) => change({ scheduledTaskList })}
              />
            )}
          </ToggleField>
          <ToggleField
            id={taskWorkspaceId}
            label={t('settings.options.agentTaskWorkspace.title')}
            description={t('settings.options.agentTaskWorkspace.description')}
            checked={settings.taskWorkspace ?? true}
            onChange={(event) =>
              change({ taskWorkspace: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={scheduledTaskStartersId}
            label={t('settings.options.agentScheduledTaskStarters.title')}
            description={t(
              'settings.options.agentScheduledTaskStarters.description'
            )}
            checked={settings.scheduledTaskStarters ?? true}
            onChange={(event) =>
              change({ scheduledTaskStarters: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={watchesId}
            label={t('settings.options.agentWatches.title')}
            description={t('settings.options.agentWatches.description')}
            checked={settings.watches ?? true}
            onChange={(event) =>
              change({ watches: event.currentTarget.checked })
            }
          >
            {(settings.watches ?? true) && (
              <AgentWatches
                watches={settings.watchList ?? []}
                unreadable={unreadableWatches}
                onChange={(watchList) => change({ watchList })}
              />
            )}
          </ToggleField>
          <ToggleField
            id={unattendedLimitsId}
            label={t('settings.options.agentUnattendedLimits.title')}
            description={t(
              'settings.options.agentUnattendedLimits.description'
            )}
            checked={settings.unattendedLimits ?? true}
            onChange={(event) =>
              change({ unattendedLimits: event.currentTarget.checked })
            }
          >
            {(settings.unattendedLimits ?? true) && (
              <AgentUnattendedLimits
                pauseUnattended={settings.pauseUnattended}
                quietHours={settings.quietHours}
                onChange={change}
              />
            )}
          </ToggleField>
          <ToggleField
            id={keepAwakeId}
            label={t('settings.options.agentKeepAwake.title')}
            description={t('settings.options.agentKeepAwake.description')}
            checked={settings.keepAwake ?? true}
            onChange={(event) =>
              change({ keepAwake: event.currentTarget.checked })
            }
          />
        </SettingSubsection>
        <SettingSubsection
          title={t('settings.options.agentGroups.experimentalTools')}
        >
          <ToggleField
            id={followUpsId}
            label={t('settings.options.agentFollowUps.title')}
            description={t('settings.options.agentFollowUps.description')}
            checked={settings.followUps ?? true}
            onChange={(event) =>
              change({ followUps: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={savedNotesId}
            label={t('settings.options.agentSavedNotes.title')}
            description={t('settings.options.agentSavedNotes.description')}
            checked={settings.savedNotes ?? true}
            onChange={(event) =>
              change({ savedNotes: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={pastConversationsId}
            label={t('settings.options.agentPastConversations.title')}
            description={t(
              'settings.options.agentPastConversations.description'
            )}
            checked={settings.pastConversations ?? false}
            onChange={(event) =>
              change({ pastConversations: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={keepOutId}
            label={t('settings.options.agentKeepOut.title')}
            description={t('settings.options.agentKeepOut.description')}
            checked={settings.keepOut ?? true}
            onChange={(event) =>
              change({ keepOut: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={suggestedTodosId}
            label={t('settings.options.agentSuggestedTodos.title')}
            description={t('settings.options.agentSuggestedTodos.description')}
            checked={settings.suggestedTodos ?? true}
            onChange={(event) =>
              change({ suggestedTodos: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={askAboutThreadId}
            label={t('settings.options.agentAskAboutThread.title')}
            description={t('settings.options.agentAskAboutThread.description')}
            checked={settings.askAboutThread ?? true}
            onChange={(event) =>
              change({ askAboutThread: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={translateMessageId}
            label={t('settings.options.agentTranslate.title')}
            description={t('settings.options.agentTranslate.description')}
            checked={settings.translateMessage ?? true}
            onChange={(event) =>
              change({ translateMessage: event.currentTarget.checked })
            }
          />
          <ToggleField
            id={mcpServersId}
            label={t('settings.options.agentMcpServers.title')}
            description={t('settings.options.agentMcpServers.description')}
            checked={settings.extraMcpServers ?? true}
            onChange={(event) =>
              change({ extraMcpServers: event.currentTarget.checked })
            }
          >
            {(settings.extraMcpServers ?? true) && (
              <AgentMcpServers
                servers={settings.mcpServerList ?? []}
                onChange={(mcpServerList) => change({ mcpServerList })}
              />
            )}
          </ToggleField>
        </SettingSubsection>
      </Box>
    </Box>
  );
};
