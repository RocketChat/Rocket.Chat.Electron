import styled from '@emotion/styled';
import {
  Badge,
  Box,
  IconButton,
  Dropdown,
  Icon,
  Option,
  OptionDescriptionBlock,
  OptionDivider,
  OptionTitle,
} from '@rocket.chat/fuselage';
import type { ComponentProps } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentMessageTools,
  AgentProvider,
  AgentRuntimeMode,
} from '../../../agent/common';
import {
  AGENT_ACTION_GROUPS,
  ASKS_BEFORE_TOOLS,
  PROVIDER_RUNTIME_MODES,
} from '../../../agent/common';
import { MessageComposerAction } from '../../../vendor/rocketchat/ui-composer/MessageComposer';
import { scrollbarStyles } from '../../windowChrome/styles';
import { MessageToolSwitch } from './MessageToolSwitch';

// A click outside a menu closes it; the layer keeps the menu above the panel.
export const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 10;
`;

export const PanelLayer = styled.div`
  position: fixed;
  z-index: 11;
  ${scrollbarStyles('&')}
`;

// Each mode has its own icon, and its colour rises with how much the agent does without asking.
const MODE_ICONS: Record<
  AgentRuntimeMode,
  Pick<ComponentProps<typeof Icon>, 'name' | 'color'>
> = {
  'approval-required': { name: 'hand' },
  'auto-accept-edits': { name: 'code', color: 'status-font-on-info' },
  'auto': { name: 'lightning', color: 'status-font-on-warning' },
  'full-access': { name: 'warning', color: 'status-font-on-danger' },
};

const modeIcon = (mode: AgentRuntimeMode) => (
  <Icon {...MODE_ICONS[mode]} size='x20' aria-hidden />
);

/** The mode when the agent supports it, else the strictest one, which always exists. */
export const supportedRuntimeMode = (
  provider: AgentProvider,
  mode: AgentRuntimeMode
): AgentRuntimeMode =>
  PROVIDER_RUNTIME_MODES[provider].includes(mode) ? mode : 'approval-required';

type RuntimeModeMenuProps = {
  provider: AgentProvider;
  mode: AgentRuntimeMode;
  disabled: boolean;
  onChange: (mode: AgentRuntimeMode) => void;
  messageTools: AgentMessageTools;
  onMessageToolsChange: (tools: AgentMessageTools) => void;
};

/**
 * How much the agent of this conversation may do before it asks, with the modes its agent
 * supports, and whether it can save or send a message by itself.
 */
export const RuntimeModeMenu = ({
  provider,
  mode,
  disabled,
  onChange,
  messageTools,
  onMessageToolsChange,
}: RuntimeModeMenuProps) => {
  const { t } = useTranslation();
  const canSend = ASKS_BEFORE_TOOLS.includes(provider);
  const [isOpen, setIsOpen] = useState(false);
  // The modes come first; the workspace switches have a page of their own.
  const [page, setPage] = useState<'modes' | 'workspace'>('modes');
  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);

  const open = () => {
    setPage('modes');
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    reference.current?.focus();
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (page === 'workspace') setPage('modes');
      else close();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  });

  // The most the agent can do in rooms by itself: send counts above drafts.
  const toolLevel =
    (canSend && messageTools.send && 'send') ||
    (messageTools.draft && 'draft') ||
    undefined;
  const name = [
    t(`agent.runtimeMode.${mode}.label`),
    toolLevel && t(`agent.runtimeMode.messages.${toolLevel}.label`),
  ]
    .filter(Boolean)
    .join(', ');

  // What the agent may do in the workspace by itself, named on the modes page.
  const workspaceAllowed = [
    messageTools.draft && t('agent.runtimeMode.messages.draft.label'),
    canSend && messageTools.send && t('agent.runtimeMode.messages.send.label'),
    ...AGENT_ACTION_GROUPS.filter((group) =>
      messageTools.actions.includes(group)
    ).map((group) => t(`agent.runtimeMode.actions.${group}.label`)),
  ].filter(Boolean);

  const pick = (next: AgentRuntimeMode) => {
    close();
    if (next !== mode) onChange(next);
  };

  return (
    <>
      <MessageComposerAction
        ref={reference}
        icon={modeIcon(mode)}
        badge={
          toolLevel && (
            <Badge
              small
              variant={toolLevel === 'send' ? 'danger' : 'primary'}
            />
          )
        }
        disabled={disabled}
        aria-haspopup='listbox'
        aria-expanded={isOpen}
        aria-label={name}
        title={`${name} · ${t(`agent.runtimeMode.${mode}.description`)}`}
        onClick={() => (isOpen ? close() : open())}
      />
      {isOpen && (
        <>
          <Backdrop onMouseDown={close} />
          <PanelLayer>
            <Dropdown reference={reference} ref={target} placement='top-start'>
              {/* A menu taller than the window fits no placement, so it scrolls inside instead. */}
              <Box style={{ maxHeight: '80vh', overflowY: 'auto' }}>
                {page === 'modes' ? (
                  <>
                    <Box
                      is='ul'
                      role='listbox'
                      aria-label={t('agent.runtimeMode.title')}
                      padding={0}
                      style={{ listStyle: 'none', width: 'min(320px, 90vw)' }}
                    >
                      {PROVIDER_RUNTIME_MODES[provider].map((item) => (
                        <Option
                          key={item}
                          role='option'
                          tabIndex={0}
                          selected={item === mode}
                          avatar={modeIcon(item)}
                          label={
                            <>
                              {t(`agent.runtimeMode.${item}.label`)}
                              <OptionDescriptionBlock>
                                {t(`agent.runtimeMode.${item}.description`)}
                              </OptionDescriptionBlock>
                            </>
                          }
                          onClick={() => pick(item)}
                          onKeyDown={(event) => {
                            if (event.key !== 'Enter' && event.key !== ' ')
                              return;
                            event.preventDefault();
                            pick(item);
                          }}
                        >
                          {item === mode && <Icon name='check' size='x16' />}
                        </Option>
                      ))}
                    </Box>
                    <OptionDivider />
                    <Option
                      role='button'
                      tabIndex={0}
                      avatar={<Icon name='shield' size='x20' aria-hidden />}
                      label={
                        <>
                          {t('agent.runtimeMode.workspace.title')}
                          <OptionDescriptionBlock>
                            {workspaceAllowed.length > 0
                              ? workspaceAllowed.join(', ')
                              : t('agent.runtimeMode.workspace.none')}
                          </OptionDescriptionBlock>
                        </>
                      }
                      onClick={() => setPage('workspace')}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        setPage('workspace');
                      }}
                    >
                      <Icon name='chevron-right' size='x16' />
                    </Option>
                  </>
                ) : (
                  <>
                    <Box
                      display='flex'
                      alignItems='center'
                      gap={4}
                      paddingInline={8}
                      paddingBlock={4}
                      style={{ width: 'min(320px, 90vw)' }}
                    >
                      <IconButton
                        size='small'
                        icon='arrow-back'
                        title={t('agent.runtimeMode.workspace.back')}
                        aria-label={t('agent.runtimeMode.workspace.back')}
                        onClick={() => setPage('modes')}
                      />
                      <Box fontScale='h5'>
                        {t('agent.runtimeMode.workspace.title')}
                      </Box>
                    </Box>
                    <OptionDivider />
                    <Box
                      role='group'
                      aria-label={t('agent.runtimeMode.messages.title')}
                      style={{ width: 'min(320px, 90vw)' }}
                    >
                      <OptionTitle>
                        {t('agent.runtimeMode.messages.title')}
                      </OptionTitle>
                      <MessageToolSwitch
                        label={t('agent.runtimeMode.messages.draft.label')}
                        description={t(
                          'agent.runtimeMode.messages.draft.description'
                        )}
                        checked={messageTools.draft}
                        onToggle={() =>
                          onMessageToolsChange({
                            ...messageTools,
                            draft: !messageTools.draft,
                          })
                        }
                      />
                      <MessageToolSwitch
                        label={t('agent.runtimeMode.messages.send.label')}
                        description={t(
                          canSend
                            ? 'agent.runtimeMode.messages.send.description'
                            : 'agent.runtimeMode.messages.send.unavailable'
                        )}
                        checked={canSend && messageTools.send}
                        disabled={!canSend}
                        onToggle={() =>
                          onMessageToolsChange({
                            ...messageTools,
                            send: !messageTools.send,
                          })
                        }
                      />
                    </Box>
                    <OptionDivider />
                    <Box
                      role='group'
                      aria-label={t('agent.runtimeMode.actions.title')}
                      style={{ width: 'min(320px, 90vw)' }}
                    >
                      <OptionTitle>
                        {t('agent.runtimeMode.actions.title')}
                      </OptionTitle>
                      {AGENT_ACTION_GROUPS.map((group) => (
                        <MessageToolSwitch
                          key={group}
                          label={t(`agent.runtimeMode.actions.${group}.label`)}
                          description={t(
                            `agent.runtimeMode.actions.${group}.description`
                          )}
                          checked={messageTools.actions.includes(group)}
                          onToggle={() =>
                            onMessageToolsChange({
                              ...messageTools,
                              actions: messageTools.actions.includes(group)
                                ? messageTools.actions.filter(
                                    (item) => item !== group
                                  )
                                : [...messageTools.actions, group],
                            })
                          }
                        />
                      ))}
                    </Box>
                  </>
                )}
              </Box>
            </Dropdown>
          </PanelLayer>
        </>
      )}
    </>
  );
};
