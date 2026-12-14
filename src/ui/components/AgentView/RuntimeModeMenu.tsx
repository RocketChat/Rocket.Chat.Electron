import styled from '@emotion/styled';
import {
  Box,
  Button,
  Dropdown,
  Icon,
  Option,
  OptionDescriptionBlock,
  OptionDivider,
  OptionTitle,
} from '@rocket.chat/fuselage';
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

const modeIcon = (mode: AgentRuntimeMode) =>
  mode === 'approval-required' ? 'lock' : 'warning';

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
  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);

  const close = () => {
    setIsOpen(false);
    reference.current?.focus();
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  });

  const pick = (next: AgentRuntimeMode) => {
    close();
    if (next !== mode) onChange(next);
  };

  return (
    <>
      <Button
        ref={reference}
        variant='secondary'
        size='tiny'
        icon={modeIcon(mode)}
        disabled={disabled}
        aria-haspopup='listbox'
        aria-expanded={isOpen}
        title={t(`agent.runtimeMode.${mode}.description`)}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      >
        {t(`agent.runtimeMode.${mode}.label`)}
      </Button>
      {isOpen && (
        <>
          <Backdrop onMouseDown={close} />
          <PanelLayer>
            <Dropdown reference={reference} ref={target} placement='top-start'>
              {/* A menu taller than the window fits no placement, so it scrolls inside instead. */}
              <Box style={{ maxHeight: '80vh', overflowY: 'auto' }}>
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
                      icon={modeIcon(item)}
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
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        pick(item);
                      }}
                    >
                      {item === mode && <Icon name='check' size='x16' />}
                    </Option>
                  ))}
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
              </Box>
            </Dropdown>
          </PanelLayer>
        </>
      )}
    </>
  );
};
