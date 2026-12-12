import {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Icon,
  IconButton,
  Option,
  ProgressBar,
  TextInput,
  Tile,
} from '@rocket.chat/fuselage';
import type { KeyboardEvent, ReactElement } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import type { Dispatch } from 'redux';

import type {
  AgentConfigOption,
  AgentMessageTools,
  AgentProvider,
  AgentProviderDetails,
  AgentProviderStatus,
  AgentRuntimeMode,
  AgentSettings,
} from '../../../agent/common';
import {
  AGENT_PROVIDERS,
  AGENT_PROVIDER_NAMES,
  AGENT_SETTINGS_CHANGED,
} from '../../../agent/common';
import { invoke } from '../../../ipc/renderer';
import {
  resetsIn,
  resetsOn,
  windowLabel,
} from '../../../settingsWindow/sections/AgentProviderDetails';
import type { RootAction } from '../../../store/actions';
import type { RootState } from '../../../store/rootReducer';
import { AgentLogo } from './AgentLogo';
import { MessageToolsIndicator } from './MessageToolsIndicator';
import { Backdrop, PanelLayer, RuntimeModeMenu } from './RuntimeModeMenu';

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
/** The gap between the picker, its button and the window edges, in pixels. */
const PANEL_MARGIN = 8;
/** Each usage check starts the agent, so the picker shows the last answer and asks again at most once a minute. */
const USAGE_MAX_AGE = 60_000;
const usageAskedAt = new Map<AgentProvider, number>();
/** At this share left or less, a limit turns red and its agent gets a dot in the rail. */
const LOW_LEFT = 10;
// One empty list for every render, so the selector result stays equal with no favorites.
const NO_FAVORITES: NonNullable<AgentSettings['favoriteModels']> = [];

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
  /** The tools this conversation's agent can use by itself to save or send a message. */
  messageTools: AgentMessageTools;
  onMessageToolsChange: (tools: AgentMessageTools) => void;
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
  messageTools,
  onMessageToolsChange,
  disabled,
}: ConfigMenuProps) => {
  const { t, i18n } = useTranslation();
  const favorites = useSelector(
    ({ agentSettings }: RootState) =>
      agentSettings.favoriteModels ?? NO_FAVORITES
  );
  const providerSettings = useSelector(
    ({ agentSettings }: RootState) => agentSettings.providers
  );
  const dispatch = useDispatch<Dispatch<RootAction>>();
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(provider);
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  const reference = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [usageByProvider, setUsageByProvider] = useState<
    Partial<Record<AgentProvider, AgentProviderDetails>>
  >({});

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

  const statusOf = (item: AgentProvider) =>
    providerStatuses.find((entry) => entry.provider === item);
  // An installed agent that is turned off: its tab asks the user to turn it on.
  const isOff = (item: Tab) =>
    item !== 'favorites' && statusOf(item)?.state === 'disabled';

  const turnOn = (item: AgentProvider) =>
    dispatch({
      type: AGENT_SETTINGS_CHANGED,
      payload: {
        providers: {
          ...providerSettings,
          [item]: { ...providerSettings[item], enabled: true },
        },
      },
    });

  const providerChoice = (item: AgentProvider) => {
    const status = statusOf(item);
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

  const rowsOf = (item: AgentProvider): Row[] =>
    (byCategory(configs[item] ?? [], 'model')?.options ?? []).map((entry) => ({
      ...entry,
      provider: item,
    }));
  // An agent turned off in Settings shows only when it is installed, or when the conversation uses it.
  const shownProviders = AGENT_PROVIDERS.filter((item) => {
    const status = statusOf(item);
    return (
      item === provider || status?.state !== 'disabled' || !!status.installed
    );
  });

  const favoriteRows = (): Row[] =>
    favorites.flatMap(({ provider: item, model: value }) =>
      shownProviders.includes(item) && !isOff(item)
        ? rowsOf(item).filter((row) => row.value === value)
        : []
    );

  const term = search.trim().toLowerCase();
  const tabRows = tab === 'favorites' ? favoriteRows() : rowsOf(tab);
  const rows = term
    ? tabRows.filter(({ name, description }) =>
        `${name} ${description ?? ''}`.toLowerCase().includes(term)
      )
    : tabRows.filter((row) => !providerChoice(row.provider).isDisabled);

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
        // A menu open inside the panel, such as the access menu, closes first and alone.
        if (target.current?.querySelector('[aria-expanded="true"]')) return;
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

  // The usage of the agent whose models the list shows; Favorites mixes agents, so it has none.
  const usageProvider = isOpen && tab !== 'favorites' ? tab : null;

  const remember = (answer: AgentProviderDetails | null) => {
    if (answer) {
      setUsageByProvider((current) => ({
        ...current,
        [answer.provider]: answer,
      }));
    }
  };

  // Saved answers cost nothing, so they are read before the picker opens, and again on each open and close.
  useEffect(() => {
    for (const item of AGENT_PROVIDERS) {
      invoke('agent/last-provider-details', item)
        .then(remember)
        .catch(() => undefined);
    }
  }, [isOpen]);

  // Every agent that can start is asked on open, so another tab has fresh usage before the user selects it.
  useEffect(() => {
    if (!isOpen) return;
    for (const { provider: item, state } of providerStatuses) {
      if (state !== 'ready') continue;
      if (Date.now() - (usageAskedAt.get(item) ?? 0) <= USAGE_MAX_AGE) continue;
      usageAskedAt.set(item, Date.now());
      invoke('agent/provider-details', item)
        .then(remember)
        .catch(() => undefined);
    }
  }, [isOpen, providerStatuses]);

  const tabWindows = usageProvider && usageByProvider[usageProvider]?.usage;
  const usage =
    usageProvider && tabWindows?.length
      ? { provider: usageProvider, windows: tabWindows }
      : null;

  /** The smallest share left of the agent's shared limits, when it is low; a limit of one model does not count. */
  const lowLeft = (item: AgentProvider) => {
    const shared = (usageByProvider[item]?.usage ?? []).filter(
      (window) => !window.model
    );
    if (!shared.length) return null;
    const left = Math.round(
      Math.min(...shared.map((window) => 100 - window.usedPercent))
    );
    return left <= LOW_LEFT ? left : null;
  };

  // Above the button and inside the window, placed before the first paint so it never jumps.
  useLayoutEffect(() => {
    const panel = target.current;
    const button = reference.current;
    if (!isOpen || !panel || !button) return undefined;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const width = panel.offsetWidth;
      // Starts at the button's left edge, or ends at its right edge when the window is too narrow.
      const left =
        anchor.left + width + PANEL_MARGIN <= window.innerWidth
          ? anchor.left
          : anchor.right - width;
      panel.style.top = `${Math.max(PANEL_MARGIN, anchor.top - panel.offsetHeight - PANEL_MARGIN)}px`;
      panel.style.left = `${Math.max(PANEL_MARGIN, left)}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [isOpen]);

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
    setActive(0);
    searchRef.current?.focus();
  };

  const tabButton = (
    item: Tab,
    title: string,
    icon: ReactElement,
    isDisabled = false,
    isLow = false
  ) => (
    <Box key={item} position='relative' display='flex' justifyContent='center'>
      {isLow && (
        <Box
          position='absolute'
          display='flex'
          aria-hidden='true'
          style={{
            top: 2,
            insetInlineEnd: 2,
            zIndex: 1,
            pointerEvents: 'none',
          }}
        >
          <Badge variant='danger' small />
        </Box>
      )}
      {tab === item && (
        <Box
          position='absolute'
          borderInlineStartWidth='medium'
          borderColor='highlight'
          borderRadius='full'
          aria-hidden='true'
          style={{ insetInlineEnd: -6, top: 8, bottom: 8 }}
        />
      )}
      <IconButton
        size='small'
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
        variant='secondary'
        size='small'
        disabled={disabled}
        aria-haspopup='dialog'
        aria-expanded={isOpen}
        title={`${AGENT_PROVIDER_NAMES[provider]} · ${t('agent.model.title')}`}
        onClick={() => (isOpen ? close() : open())}
      >
        <Box is='span' display='flex' alignItems='center' gap={6}>
          <AgentLogo provider={provider} />
          {label}
          <MessageToolsIndicator
            provider={provider}
            messageTools={messageTools}
          />
        </Box>
      </Button>
      {/* Outside the composer box, whose style changes when it holds a small input. */}
      {isOpen &&
        createPortal(
          <>
            <Backdrop onMouseDown={close} />
            <PanelLayer>
              <Box ref={target} position='fixed'>
                <Tile elevation='2' flush>
                  <Box flexShrink={1} paddingBlock={12}>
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
                          borderInlineEndWidth='default'
                          borderColor='extra-light'
                          style={{ overflowY: 'auto' }}
                        >
                          {tabButton(
                            'favorites',
                            t('agent.model.favorites'),
                            <Icon name='star-filled' size='x20' />
                          )}
                          <Box
                            borderBlockEndWidth='default'
                            borderColor='extra-light'
                            marginBlock={2}
                          />
                          {shownProviders.map((item) => {
                            const { isDisabled, hint } = providerChoice(item);
                            const name = AGENT_PROVIDER_NAMES[item];
                            const low = lowLeft(item);
                            const lowText =
                              low !== null &&
                              t('settings.options.agentProvider.usage.left', {
                                left: low,
                              });
                            const offHint =
                              isOff(item) &&
                              t('agent.provider.off', { agent: name });
                            return tabButton(
                              item,
                              offHint || hint || lowText
                                ? `${name}: ${offHint || hint || lowText}`
                                : name,
                              <AgentLogo provider={item} size={20} />,
                              isDisabled && !(isOff(item) && !isProviderLocked),
                              low !== null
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
                            endAddon={<Icon name='magnifier' size='x16' />}
                            onChange={(event) => {
                              setSearch(
                                (event.target as HTMLInputElement).value
                              );
                              setActive(0);
                            }}
                            onKeyDown={handleSearchKeyDown}
                          />
                          <Box
                            marginBlockStart={8}
                            flexGrow={1}
                            style={{ minHeight: 0, overflowY: 'auto' }}
                          >
                            {tab !== 'favorites' && isOff(tab) ? (
                              <Box
                                display='flex'
                                flexDirection='column'
                                alignItems='flex-start'
                                gap={8}
                                padding={8}
                              >
                                <Box fontScale='p2'>
                                  {t('agent.provider.turnOnQuestion', {
                                    agent: tabTitle,
                                  })}
                                </Box>
                                {tab === 'grok' && (
                                  <Box fontScale='c1' color='danger'>
                                    {t(
                                      process.platform === 'win32'
                                        ? 'agent.provider.grokWarning'
                                        : 'agent.provider.grokSandboxed'
                                    )}
                                  </Box>
                                )}
                                <Button
                                  variant='primary'
                                  size='small'
                                  onClick={() => turnOn(tab)}
                                >
                                  {t('agent.provider.turnOn', {
                                    agent: tabTitle,
                                  })}
                                </Button>
                              </Box>
                            ) : (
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
                                        {/* Every row keeps the star's room, so hovering does not change its height. */}
                                        <IconButton
                                          size='tiny'
                                          style={{
                                            visibility:
                                              starred || index === active
                                                ? 'visible'
                                                : 'hidden',
                                          }}
                                          icon={
                                            starred ? 'star-filled' : 'star'
                                          }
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
                                        {index < MAX_SHORTCUTS && (
                                          <Box
                                            is='kbd'
                                            fontScale='c1'
                                            color='hint'
                                            backgroundColor='tint'
                                            borderRadius='medium'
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
                                  <Box
                                    is='li'
                                    fontScale='c1'
                                    color='hint'
                                    padding={8}
                                  >
                                    {emptyText}
                                  </Box>
                                )}
                              </Box>
                            )}
                          </Box>
                          {usage && (
                            <Box
                              display='flex'
                              gap={12}
                              flexShrink={0}
                              marginBlockStart={8}
                              paddingInline={8}
                            >
                              {usage.windows.map((window) => {
                                const left = Math.round(
                                  100 - window.usedPercent
                                );
                                const label = windowLabel(window, t);
                                const summary = [
                                  `${AGENT_PROVIDER_NAMES[usage.provider]} · ${label}`,
                                  t(
                                    'settings.options.agentProvider.usage.left',
                                    {
                                      left,
                                    }
                                  ),
                                  window.resetsAt !== null &&
                                    t(
                                      'settings.options.agentProvider.usage.resets',
                                      {
                                        resets: `${resetsIn(
                                          window.resetsAt,
                                          Date.now(),
                                          i18n.language
                                        )} (${resetsOn(
                                          window.resetsAt,
                                          Date.now(),
                                          i18n.language
                                        )})`,
                                      }
                                    ),
                                ]
                                  .filter(Boolean)
                                  .join(' · ');
                                return (
                                  <Box
                                    key={`${window.kind}-${window.model ?? ''}`}
                                    title={summary}
                                    display='flex'
                                    flexDirection='column'
                                    gap={2}
                                    flexGrow={1}
                                    flexBasis='0'
                                    minWidth={0}
                                  >
                                    <Box
                                      display='flex'
                                      justifyContent='space-between'
                                      gap={4}
                                      fontScale='c2'
                                      color='hint'
                                    >
                                      {/* A limit of one model has no room for "Weekly · Fable"; the title says it in full. */}
                                      <Box is='span' withTruncatedText>
                                        {window.model ?? label}
                                      </Box>
                                      <Box is='span' flexShrink={0}>
                                        {new Intl.NumberFormat(i18n.language, {
                                          style: 'percent',
                                        }).format(left / 100)}
                                      </Box>
                                    </Box>
                                    <ProgressBar
                                      percentage={left}
                                      variant={
                                        left <= LOW_LEFT ? 'danger' : 'info'
                                      }
                                      aria-label={summary}
                                    />
                                  </Box>
                                );
                              })}
                            </Box>
                          )}
                        </Box>
                        {effort && (
                          <Box
                            display='flex'
                            flexDirection='column'
                            flexShrink={0}
                            padding={8}
                            borderInlineStartWidth='default'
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
                                const isCurrent =
                                  item.value === effort.currentValue;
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
                                    {isCurrent && (
                                      <Icon name='check' size='x16' />
                                    )}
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
                        borderBlockStartWidth='default'
                        borderColor='extra-light'
                      >
                        {speed && speed.options.length === 2 ? (
                          <ButtonGroup
                            role='radiogroup'
                            aria-label={speed.name}
                            title={speed.description ?? undefined}
                          >
                            {speed.options.map((item, index) => {
                              const isCurrent =
                                item.value === speed.currentValue;
                              return (
                                <Button
                                  key={item.value}
                                  size='small'
                                  variant={isCurrent ? 'primary' : 'secondary'}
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
                          messageTools={messageTools}
                          onMessageToolsChange={onMessageToolsChange}
                        />
                      </Box>
                    </Box>
                  </Box>
                </Tile>
              </Box>
            </PanelLayer>
          </>,
          document.body
        )}
    </>
  );
};
