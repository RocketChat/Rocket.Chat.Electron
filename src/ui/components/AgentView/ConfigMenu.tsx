import styled from '@emotion/styled';
import {
  Box,
  Button,
  Dropdown,
  Icon,
  Option,
  OptionDescriptionBlock,
  TextInput,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
  AgentConfigOption,
  AgentProvider,
  AgentProviderStatus,
} from '../../../agent/common';
import { AGENT_PROVIDERS, AGENT_PROVIDER_NAMES } from '../../../agent/common';

/**
 * The agent offers every model the account can use, older versions too. The menu
 * keeps the newest of each family ("Opus 5.5", not "Opus 4.6"), and the current one.
 */
export const newestModels = (option: AgentConfigOption) => {
  const families = new Set<string>();
  return option.options.filter(({ value, name }) => {
    // shortcut: the agent lists each family newest first, as claude-agent-acp 0.113 does; compare versions if another agent does not.
    const family = name.replace(/\s+[\d.]+$/, '');
    const isNew = !families.has(family);
    families.add(family);
    return isNew || value === option.currentValue;
  });
};

// The default entry names the model it stands for in its description.
const currentName = (option: AgentConfigOption) => {
  const item = option.options.find(
    ({ value }) => value === option.currentValue
  );
  if (!item) return option.currentValue;
  return (item.value === 'default' && item.description) || item.name;
};

export const Backdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 10;
`;

export const PanelLayer = styled.div`
  position: fixed;
  z-index: 11;
`;

type ConfigMenuProps = {
  provider: AgentProvider;
  /** An agent with a status other than ready cannot start a conversation. */
  providerStatuses: AgentProviderStatus[];
  /** A started conversation stays with its agent. */
  isProviderLocked: boolean;
  onProviderChange: (provider: AgentProvider) => void;
  /** The model and effort of the shown agent; empty before that agent ever started. */
  options: AgentConfigOption[];
  disabled: boolean;
  onChange: (configId: string, value: string) => void;
};

/** The agent, its model and its effort, in one panel above the composer. */
export const ConfigMenu = ({
  provider,
  providerStatuses,
  isProviderLocked,
  onProviderChange,
  options,
  disabled,
  onChange,
}: ConfigMenuProps) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const listId = useId();

  const model = options.find(({ category }) => category === 'model');
  const effort = options.find(({ category }) => category === 'thought_level');

  const close = () => {
    setIsOpen(false);
    setSearch('');
    reference.current?.focus();
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  });

  const providerChoice = (item: AgentProvider) => {
    const status = providerStatuses.find((entry) => entry.provider === item);
    const isNotReady = !!status && status.state !== 'ready';
    if (item === provider) {
      return { isDisabled: false, hint: isNotReady ? status.message : null };
    }
    if (isProviderLocked) {
      return {
        isDisabled: true,
        hint: t('agent.provider.locked', {
          agent: AGENT_PROVIDER_NAMES[provider],
        }),
      };
    }
    return {
      isDisabled: isNotReady,
      hint: isNotReady
        ? status.message ?? t('agent.provider.unavailable')
        : null,
    };
  };

  const term = search.trim().toLowerCase();
  // The search reaches every version the agent offers; the plain list keeps the newest.
  const models = !model
    ? []
    : (term ? model.options : newestModels(model)).filter(
        ({ name, description }) =>
          !term || `${name} ${description ?? ''}`.toLowerCase().includes(term)
      );
  const label =
    [
      model && currentName(model),
      effort && effort.currentValue !== 'default' && currentName(effort),
    ]
      .filter(Boolean)
      .join(' · ') || AGENT_PROVIDER_NAMES[provider];

  const pickModel = (value: string) => {
    if (model && value !== model.currentValue) onChange(model.id, value);
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) =>
        models.length ? (current + step + models.length) % models.length : 0
      );
    }
    if (event.key === 'Enter' && models[active]) {
      event.preventDefault();
      pickModel(models[active].value);
    }
  };

  // Effort rows are not text fields, so they answer Enter and Space themselves.
  const choiceKeys = (pick: () => void) => (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    pick();
  };

  return (
    <>
      <Button
        ref={reference}
        small
        secondary
        icon='stars'
        disabled={disabled}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        title={`${AGENT_PROVIDER_NAMES[provider]} · ${t('agent.model.title')}`}
        onClick={() => (isOpen ? close() : setIsOpen(true))}
      >
        {label}
      </Button>
      {isOpen && (
        <>
          <Backdrop onMouseDown={close} />
          <PanelLayer>
            <Dropdown reference={reference} ref={target} placement='top-start'>
              <Box
                role='dialog'
                aria-label={t('agent.model.title')}
                display='flex'
                flexDirection='column'
                style={{ width: 'min(480px, 90vw)' }}
              >
                <Box
                  is='ul'
                  role='listbox'
                  aria-label={t('agent.provider.title')}
                  padding={8}
                  margin={0}
                  borderBlockEndWidth={model || effort ? 1 : 0}
                  borderColor='extra-light'
                  style={{ listStyle: 'none' }}
                >
                  {AGENT_PROVIDERS.map((item) => {
                    const isCurrent = item === provider;
                    const { isDisabled, hint } = providerChoice(item);
                    const pick = () =>
                      !isCurrent && !isDisabled && onProviderChange(item);
                    return (
                      <Option
                        key={item}
                        role='option'
                        tabIndex={isDisabled ? -1 : 0}
                        selected={isCurrent}
                        disabled={isDisabled}
                        aria-disabled={isDisabled}
                        label={
                          <>
                            {AGENT_PROVIDER_NAMES[item]}
                            {hint && (
                              <OptionDescriptionBlock>
                                {hint}
                              </OptionDescriptionBlock>
                            )}
                          </>
                        }
                        onClick={pick}
                        onKeyDown={choiceKeys(pick)}
                      >
                        {isCurrent && <Icon name='check' size='x16' />}
                      </Option>
                    );
                  })}
                </Box>
                <Box display='flex' style={{ minHeight: 0 }}>
                  {model && (
                    <Box
                      display='flex'
                      flexDirection='column'
                      flexGrow={1}
                      minWidth={0}
                      padding={8}
                    >
                      <TextInput
                        small
                        autoFocus
                        value={search}
                        placeholder={t('agent.model.search')}
                        aria-label={t('agent.model.search')}
                        aria-controls={listId}
                        aria-activedescendant={
                          models[active]
                            ? `${listId}-${models[active].value}`
                            : undefined
                        }
                        addon={<Icon name='magnifier' size='x16' />}
                        onChange={(event) => {
                          setSearch((event.target as HTMLInputElement).value);
                          setActive(0);
                        }}
                        onKeyDown={handleSearchKeyDown}
                      />
                      <Box
                        is='ul'
                        id={listId}
                        role='listbox'
                        aria-label={model.name}
                        marginBlockStart={8}
                        padding={0}
                        style={{
                          listStyle: 'none',
                          maxHeight: 280,
                          overflowY: 'auto',
                        }}
                      >
                        {models.map((item, index) => {
                          const isCurrent = item.value === model.currentValue;
                          return (
                            <Option
                              key={item.value}
                              id={`${listId}-${item.value}`}
                              role='option'
                              selected={isCurrent}
                              label={item.name}
                              title={item.description ?? undefined}
                              focus={index === active}
                              onMouseEnter={() => setActive(index)}
                              onClick={() => pickModel(item.value)}
                            >
                              {isCurrent && <Icon name='check' size='x16' />}
                            </Option>
                          );
                        })}
                        {models.length === 0 && (
                          <Box is='li' fontScale='c1' color='hint' padding={8}>
                            {t('agent.model.none')}
                          </Box>
                        )}
                      </Box>
                    </Box>
                  )}
                  {effort && (
                    <Box
                      display='flex'
                      flexDirection='column'
                      flexShrink={0}
                      padding={8}
                      borderInlineStartWidth={model ? 1 : 0}
                      borderColor='extra-light'
                      style={{ width: 168 }}
                    >
                      <Box
                        display='flex'
                        justifyContent='space-between'
                        gap={8}
                        paddingInline={8}
                        paddingBlock={6}
                        fontScale='c2'
                        color='hint'
                      >
                        <span>{effort.name}</span>
                        {model && (
                          <Box is='span' withTruncatedText>
                            {currentName(model)}
                          </Box>
                        )}
                      </Box>
                      <Box
                        is='ul'
                        role='listbox'
                        aria-label={effort.name}
                        padding={0}
                        style={{ listStyle: 'none' }}
                      >
                        {effort.options.map((item) => {
                          const isCurrent = item.value === effort.currentValue;
                          const pick = () =>
                            !isCurrent && onChange(effort.id, item.value);
                          return (
                            <Option
                              key={item.value}
                              role='option'
                              selected={isCurrent}
                              tabIndex={0}
                              label={item.name}
                              onClick={pick}
                              onKeyDown={choiceKeys(pick)}
                            >
                              {isCurrent && <Icon name='check' size='x16' />}
                            </Option>
                          );
                        })}
                      </Box>
                    </Box>
                  )}
                </Box>
              </Box>
            </Dropdown>
          </PanelLayer>
        </>
      )}
    </>
  );
};
