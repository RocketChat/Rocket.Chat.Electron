import {
  Box,
  Button,
  ButtonGroup,
  Dropdown,
  Icon,
  IconButton,
  Option,
  TextInput,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent, ReactElement } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type {
  AgentConfigOption,
  AgentProvider,
  AgentProviderStatus,
  AgentRuntimeMode,
} from '../../../agent/common';
import {
  AGENT_PROVIDERS,
  AGENT_PROVIDER_NAMES,
  AGENT_SETTINGS_CHANGED,
} from '../../../agent/common';
import type { RootAction } from '../../../store/actions';
import type { RootState } from '../../../store/rootReducer';
import { AgentLogo } from './AgentLogo';
import { Backdrop, PanelLayer, RuntimeModeMenu } from './RuntimeModeMenu';

/**
 * The agent offers every model the account can use, older versions too. The list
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

const byCategory = (options: AgentConfigOption[], category: string) =>
  options.find((option) => option.category === category);

const isMac = navigator.userAgent.includes('Mac');
const MAX_SHORTCUTS = 9;

type Tab = AgentProvider | 'favorites';

type Row = {
  provider: AgentProvider;
  value: string;
  name: string;
  description?: string | null;
};

type ConfigMenuProps = {
  provider: AgentProvider;
  /** An agent with a status other than ready cannot start a conversation. */
  providerStatuses: AgentProviderStatus[];
  /** A started conversation stays with its agent. */
  isProviderLocked: boolean;
  onProviderChange: (provider: AgentProvider) => void;
  /** The model, effort and speed of each agent; undefined while the agent is asked. */
  configs: Record<AgentProvider, AgentConfigOption[] | undefined>;
  onChange: (provider: AgentProvider, configId: string, value: string) => void;
  runtimeMode: AgentRuntimeMode;
  onRuntimeModeChange: (mode: AgentRuntimeMode) => void;
  disabled: boolean;
};

/** The agent, its model, effort and speed, and its access, in one panel above the composer. */
export const ConfigMenu = ({
  provider,
  providerStatuses,
  isProviderLocked,
  onProviderChange,
  configs,
  onChange,
  runtimeMode,
  onRuntimeModeChange,
  disabled,
}: ConfigMenuProps) => {
  const { t } = useTranslation();
  const favorites = useSelector(
    ({ agentSettings }: RootState) => agentSettings.favoriteModels ?? []
  );
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(provider);
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [active, setActive] = useState(0);
  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const config = configs[provider] ?? [];
  const model = byCategory(config, 'model');
  const effort = byCategory(config, 'thought_level');
  const speed = byCategory(config, 'speed');

  const isFavorite = (row: Row) =>
    favorites.some(
      (favorite) =>
        favorite.provider === row.provider && favorite.model === row.value
    );
  const toggleFavorite = (row: Row) =>
    dispatch({
      type: AGENT_SETTINGS_CHANGED,
      payload: {
        favoriteModels: isFavorite(row)
          ? favorites.filter(
              (favorite) =>
                favorite.provider !== row.provider ||
                favorite.model !== row.value
            )
          : [...favorites, { provider: row.provider, model: row.value }],
      },
    });

  const providerChoice = (item: AgentProvider) => {
    const status = providerStatuses.find((entry) => entry.provider === item);
    const isNotReady = !!status && status.state !== 'ready';
    if (item === provider) {
      return {
        isDisabled: false,
        hint: isNotReady ? status.message : null,
      };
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

  const rowsOf = (item: AgentProvider, all: boolean): Row[] => {
    const option = byCategory(configs[item] ?? [], 'model');
    if (!option) return [];
    return (all ? option.options : newestModels(option)).map((entry) => ({
      ...entry,
      provider: item,
    }));
  };
  // An agent turned off in Settings stays out of the picker, unless the conversation uses it.
  const shownProviders = AGENT_PROVIDERS.filter(
    (item) =>
      item === provider ||
      providerStatuses.find((entry) => entry.provider === item)?.state !==
        'disabled'
  );

  const favoriteRows = (): Row[] =>
    favorites.flatMap(({ provider: item, model: value }) =>
      shownProviders.includes(item)
        ? rowsOf(item, true).filter((row) => row.value === value)
        : []
    );

  const term = search.trim().toLowerCase();
  const tabRows = tab === 'favorites' ? favoriteRows() : rowsOf(tab, true);
  const shortRows = tab === 'favorites' ? tabRows : rowsOf(tab, false);
  // The search reaches every version the agent offers; the plain list keeps the newest.
  const rows = term
    ? tabRows.filter(({ name, description }) =>
        `${name} ${description ?? ''}`.toLowerCase().includes(term)
      )
    : (showAll ? tabRows : shortRows).filter(
        (row) => !providerChoice(row.provider).isDisabled
      );
  const hiddenCount = term || showAll ? 0 : tabRows.length - shortRows.length;

  const open = () => {
    const hasFavorite = favoriteRows().some(
      (row) => !providerChoice(row.provider).isDisabled
    );
    setTab(hasFavorite ? 'favorites' : provider);
    setIsOpen(true);
  };

  const close = () => {
    setIsOpen(false);
    setSearch('');
    setShowAll(false);
    setActive(0);
    reference.current?.focus();
  };

  const pickModel = (row: Row) => {
    if (providerChoice(row.provider).isDisabled) return;
    const option = byCategory(configs[row.provider] ?? [], 'model');
    if (row.provider !== provider) onProviderChange(row.provider);
    if (option && row.value !== option.currentValue) {
      onChange(row.provider, option.id, row.value);
    }
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    // Capture, so the picker's shortcuts win over the composer and the app's own.
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        return;
      }
      const isShortcut = isMac ? event.metaKey : event.ctrlKey;
      const index = Number(event.key) - 1;
      if (!isShortcut || !(index >= 0 && index < MAX_SHORTCUTS)) return;
      if (!rows[index]) return;
      event.preventDefault();
      event.stopPropagation();
      pickModel(rows[index]);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  });

  const label =
    [
      model && currentName(model),
      effort && effort.currentValue !== 'default' && currentName(effort),
    ]
      .filter(Boolean)
      .join(' ') || AGENT_PROVIDER_NAMES[provider];

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = rows.length
        ? (active + step + rows.length) % rows.length
        : 0;
      setActive(next);
      const row = rows[next];
      document
        .getElementById(`${listId}-${row?.provider}-${row?.value}`)
        ?.scrollIntoView?.({ block: 'nearest' });
    }
    if (event.key === 'Enter' && rows[active]) {
      event.preventDefault();
      pickModel(rows[active]);
    }
  };

  // Effort rows are not text fields, so they answer Enter and Space themselves.
  const choiceKeys = (pick: () => void) => (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    pick();
  };

  const changeTab = (next: Tab) => {
    setTab(next);
    setShowAll(false);
    setActive(0);
    searchRef.current?.focus();
  };

  const tabButton = (
    item: Tab,
    title: string,
    icon: ReactElement,
    isDisabled = false
  ) => (
    <Box key={item} position='relative' display='flex' justifyContent='center'>
      {tab === item && (
        <Box
          position='absolute'
          borderInlineStartWidth={3}
          borderColor='highlight'
          borderRadius='full'
          aria-hidden='true'
          style={{ insetInlineEnd: -6, top: 8, bottom: 8 }}
        />
      )}
      <IconButton
        small
        icon={icon}
        title={title}
        aria-label={title}
        aria-pressed={tab === item}
        pressed={tab === item}
        disabled={isDisabled}
        onClick={() => changeTab(item)}
      />
    </Box>
  );

  const shortcutLabel = (index: number) =>
    isMac ? `⌘${index + 1}` : `Ctrl+${index + 1}`;

  const tabTitle =
    tab === 'favorites'
      ? t('agent.model.favorites')
      : AGENT_PROVIDER_NAMES[tab];

  const emptyText = (() => {
    if (term) return t('agent.model.none');
    if (tab === 'favorites') return t('agent.model.noFavorites');
    const { hint } = providerChoice(tab);
    if (hint) return hint;
    return configs[tab]
      ? t('agent.model.unavailable', { agent: tabTitle })
      : t('agent.model.loading');
  })();

  // The agent lists its speeds from the slowest to the fastest.
  const speedLabels = [t('agent.speed.standard'), t('agent.speed.fast')];

  return (
    <>
      <Button
        ref={reference}
        small
        secondary
        disabled={disabled}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        title={`${AGENT_PROVIDER_NAMES[provider]} · ${t('agent.model.title')}`}
        onClick={() => (isOpen ? close() : open())}
      >
        <Box is='span' display='flex' alignItems='center' gap={6}>
          <AgentLogo provider={provider} />
          {label}
        </Box>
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
                style={{
                  width: 'min(560px, 94vw)',
                  height: 'min(320px, 70vh)',
                }}
              >
                <Box display='flex' flexGrow={1} style={{ minHeight: 0 }}>
                  <Box
                    role='toolbar'
                    aria-orientation='vertical'
                    aria-label={t('agent.provider.title')}
                    display='flex'
                    flexDirection='column'
                    gap={4}
                    padding={6}
                    borderInlineEndWidth={1}
                    borderColor='extra-light'
                    style={{ overflowY: 'auto' }}
                  >
                    {tabButton(
                      'favorites',
                      t('agent.model.favorites'),
                      <Icon name='star-filled' size='x20' />
                    )}
                    <Box
                      borderBlockEndWidth={1}
                      borderColor='extra-light'
                      marginBlock={2}
                    />
                    {shownProviders.map((item) => {
                      const { isDisabled, hint } = providerChoice(item);
                      const name = AGENT_PROVIDER_NAMES[item];
                      return tabButton(
                        item,
                        hint ? `${name}: ${hint}` : name,
                        <AgentLogo provider={item} size={20} />,
                        isDisabled
                      );
                    })}
                  </Box>
                  <Box
                    display='flex'
                    flexDirection='column'
                    flexGrow={1}
                    minWidth={0}
                    padding={8}
                    style={{ minHeight: 0 }}
                  >
                    <TextInput
                      ref={searchRef}
                      small
                      autoFocus
                      value={search}
                      placeholder={t('agent.model.search')}
                      aria-label={t('agent.model.search')}
                      aria-controls={listId}
                      aria-activedescendant={
                        rows[active]
                          ? `${listId}-${rows[active].provider}-${rows[active].value}`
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
                      marginBlockStart={8}
                      flexGrow={1}
                      style={{ minHeight: 0, overflowY: 'auto' }}
                    >
                      <Box
                        is='ul'
                        id={listId}
                        role='listbox'
                        aria-label={tabTitle}
                        padding={0}
                        style={{ listStyle: 'none' }}
                      >
                        {rows.map((row, index) => {
                          const isCurrent =
                            row.provider === provider &&
                            row.value === model?.currentValue;
                          const starred = isFavorite(row);
                          return (
                            <Option
                              key={`${row.provider}-${row.value}`}
                              id={`${listId}-${row.provider}-${row.value}`}
                              role='option'
                              selected={isCurrent}
                              title={row.description ?? undefined}
                              focus={index === active}
                              onMouseEnter={() => setActive(index)}
                              onClick={() => pickModel(row)}
                              label={
                                <Box
                                  is='span'
                                  display='flex'
                                  alignItems='center'
                                  gap={8}
                                >
                                  <AgentLogo provider={row.provider} />
                                  <Box is='span' withTruncatedText>
                                    {row.name}
                                  </Box>
                                  {isCurrent && (
                                    <Icon name='check' size='x16' />
                                  )}
                                </Box>
                              }
                            >
                              <Box
                                display='flex'
                                alignItems='center'
                                gap={4}
                                flexShrink={0}
                              >
                                {(starred || index === active) && (
                                  <IconButton
                                    tiny
                                    icon={starred ? 'star-filled' : 'star'}
                                    title={t(
                                      starred
                                        ? 'agent.model.removeFavorite'
                                        : 'agent.model.addFavorite',
                                      { model: row.name }
                                    )}
                                    aria-label={t(
                                      starred
                                        ? 'agent.model.removeFavorite'
                                        : 'agent.model.addFavorite',
                                      { model: row.name }
                                    )}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      toggleFavorite(row);
                                    }}
                                  />
                                )}
                                {index < MAX_SHORTCUTS && (
                                  <Box
                                    is='kbd'
                                    fontScale='c1'
                                    color='hint'
                                    backgroundColor='tint'
                                    borderRadius={4}
                                    paddingInline={4}
                                  >
                                    {shortcutLabel(index)}
                                  </Box>
                                )}
                              </Box>
                            </Option>
                          );
                        })}
                        {rows.length === 0 && (
                          <Box is='li' fontScale='c1' color='hint' padding={8}>
                            {emptyText}
                          </Box>
                        )}
                      </Box>
                      {hiddenCount > 0 && (
                        <Box marginBlockStart={4}>
                          <Button
                            small
                            secondary
                            onClick={() => setShowAll(true)}
                          >
                            {t('agent.model.showMore')}
                          </Button>
                        </Box>
                      )}
                    </Box>
                  </Box>
                  {effort && (
                    <Box
                      display='flex'
                      flexDirection='column'
                      flexShrink={0}
                      padding={8}
                      borderInlineStartWidth={1}
                      borderColor='extra-light'
                      style={{ width: 168, overflowY: 'auto' }}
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
                            !isCurrent &&
                            onChange(provider, effort.id, item.value);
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
                <Box
                  display='flex'
                  alignItems='center'
                  justifyContent='space-between'
                  gap={8}
                  flexShrink={0}
                  padding={8}
                  borderBlockStartWidth={1}
                  borderColor='extra-light'
                >
                  {speed && speed.options.length === 2 ? (
                    <ButtonGroup
                      role='radiogroup'
                      aria-label={speed.name}
                      title={speed.description ?? undefined}
                    >
                      {speed.options.map((item, index) => {
                        const isCurrent = item.value === speed.currentValue;
                        return (
                          <Button
                            key={item.value}
                            small
                            primary={isCurrent}
                            secondary={!isCurrent}
                            role='radio'
                            aria-checked={isCurrent}
                            onClick={() =>
                              !isCurrent &&
                              onChange(provider, speed.id, item.value)
                            }
                          >
                            {speedLabels[index]}
                          </Button>
                        );
                      })}
                    </ButtonGroup>
                  ) : (
                    <span />
                  )}
                  <RuntimeModeMenu
                    provider={provider}
                    mode={runtimeMode}
                    disabled={disabled}
                    onChange={onRuntimeModeChange}
                  />
                </Box>
              </Box>
            </Dropdown>
          </PanelLayer>
        </>
      )}
    </>
  );
};
